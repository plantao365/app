import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AuthOptions } from '../auth/index.js';
import { createLogger } from '../logger.js';
import {
  createRequest,
  decideRequest,
  isAllowedRedirectUri,
  matchesRedirectUri,
} from '../oauth/service.js';
import { encodePackage } from '../plugins/package.js';
import { PluginRegistry } from '../plugins/index.js';
import { MANAGER_ROLE_ID } from '../permissions/index.js';
import { pluginManifestSchema } from '../plugins/types.js';
import { createScheduleImpactNotifier } from '../schedule-impact/index.js';
import { csrfHeaders, DEFAULT_TEAM_ID, loginAs, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { redact } from './router.js';

const BASE = 'http://localhost:5173';
const REDIRECT = 'http://localhost:4000/callback';
const VERIFIER = 'v'.repeat(64);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

const authOptions: AuthOptions = {
  appBaseUrl: BASE,
  cookieSecure: false,
  sessionTtlSeconds: 3600,
  oidc: {},
};

describe('redirect e redação', () => {
  it('aceita https e loopback; recusa o resto', () => {
    expect(isAllowedRedirectUri('https://chatgpt.com/connector/oauth/x')).toBe(true);
    expect(isAllowedRedirectUri(REDIRECT)).toBe(true);
    expect(isAllowedRedirectUri('http://example.com/cb')).toBe(false);
    expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
  });

  it('porta livre só em loopback', () => {
    expect(matchesRedirectUri([REDIRECT], 'http://localhost:5999/callback')).toBe(true);
    expect(matchesRedirectUri([REDIRECT], 'http://localhost:4000/outro')).toBe(false);
    expect(matchesRedirectUri(['https://a.test/cb'], 'https://a.test:8443/cb')).toBe(false);
  });

  it('remove dados pessoais em qualquer nível', () => {
    expect(redact([{ name: 'A', email: 'a@b.c', user: { phone: '1', id: 'x' } }])).toEqual([
      { name: 'A', user: { id: 'x' } },
    ]);
  });
});

describe('mcpTools no manifesto', () => {
  const tool = {
    name: 'list_contacts',
    description: 'Contatos.',
    path: '/contacts',
    permission: { resource: 'contact', action: 'view' },
  };
  const manifest = {
    id: 'emergency-contacts',
    name: 'Contatos',
    version: '1.0.0',
    kernelApi: '^2.9.0',
    permissions: [{ resource: 'contact', action: 'view', label: 'Ver', description: 'Ver.' }],
    mcpTools: [tool],
  };

  it('aceita ferramenta com permissão declarada', () => {
    expect(pluginManifestSchema.safeParse(manifest).success).toBe(true);
  });

  it('recusa permissão não declarada, nome repetido e caminho com `..`', () => {
    const bad = [
      [{ ...tool, permission: { resource: 'contact', action: 'delete' } }],
      [tool, tool],
      [{ ...tool, path: '/../users' }],
    ];
    for (const mcpTools of bad) {
      expect(pluginManifestSchema.safeParse({ ...manifest, mcpTools }).success).toBe(false);
    }
  });

  it('ferramenta de alteração: recusa método, nome e argumento inválidos', () => {
    const write = {
      ...tool,
      name: 'edit_contact',
      method: 'PUT',
      path: '/contacts/:id',
      input: [{ name: 'phone', type: 'string', required: true, description: 'Telefone' }],
    };
    const accepts = (...mcpWriteTools: object[]) =>
      pluginManifestSchema.safeParse({ ...manifest, mcpWriteTools }).success;
    const arg = (name: string) => ({ name, type: 'string', description: 'x' });

    expect(accepts(write)).toBe(true);
    expect(accepts({ ...write, method: 'GET' })).toBe(false);
    expect(accepts({ ...write, method: undefined })).toBe(false);
    // O nome é único entre consultas e alterações: as duas saem na mesma lista.
    expect(accepts({ ...write, name: tool.name })).toBe(false);
    expect(accepts({ ...write, permission: { resource: 'contact', action: 'edit' } })).toBe(false);
    expect(accepts({ ...write, path: '/contacts/:teamId' })).toBe(false);
    for (const name of ['confirm', 'confirmImpact', 'teamId', 'id', 'a-b', '__proto__']) {
      expect(accepts({ ...write, input: [arg(name)] }), name).toBe(false);
    }
    expect(accepts({ ...write, input: [arg('a'), arg('a')] })).toBe(false);
  });

  it('mantém e-mail e telefone só quando a ferramenta declara; matrícula nunca', () => {
    const row = { phone: '1', badgeNumber: '2' };
    expect(redact(row, true)).toEqual({ phone: '1' });
    expect(redact(row)).toEqual({});
  });

  it('omite texto livre (note/reason) que pode ter dado sensível, preservando null', () => {
    expect(redact({ note: 'crise de enxaqueca', reason: 'consulta' })).toEqual({
      note: '[texto omitido]',
      reason: '[texto omitido]',
    });
    // null (sem nota) continua distinguível de nota omitida; aninhado também é tratado.
    expect(
      redact({
        items: [
          { id: 'x', note: null },
          { id: 'y', note: 'HIV' },
        ],
      }),
    ).toEqual({
      items: [
        { id: 'x', note: null },
        { id: 'y', note: '[texto omitido]' },
      ],
    });
  });
});

describe.skipIf(!TEST_DATABASE_URL)('OAuth e MCP', () => {
  let t: TestDb;
  let app: Hono;
  let plugins: PluginRegistry;
  let pluginsDir: string;
  let member: TestUser;
  let clientId: string;

  beforeAll(async () => {
    t = await createTestDb();
    pluginsDir = await mkdtemp(path.join(os.tmpdir(), 'plugins-mcp-write-'));
    plugins = new PluginRegistry({
      sql: t.sql,
      logger: createLogger({ level: 'silent' }),
      pluginsDir,
      scheduleImpactNotifier: createScheduleImpactNotifier(),
    });
    app = createApp({
      logger: createLogger({ level: 'silent' }),
      db: t.sql,
      authOptions,
      plugins,
      mcp: { publicUrl: BASE },
    });
    await setMcp(true);
    await setWrite(true);
    member = await loginAs(t.sql, { email: 'membro@example.com' });
    const res = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Teste', redirect_uris: [REDIRECT] }),
    });
    expect(res.status).toBe(201);
    clientId = ((await res.json()) as { client_id: string }).client_id;
  });
  afterAll(async () => {
    await plugins.stopAll();
    await t.drop();
    await rm(pluginsDir, { recursive: true, force: true });
  });

  const setMcp = (on: boolean) => t.sql`update system_parameters set mcp_enabled = ${on}`;
  const setWrite = (on: boolean) => t.sql`update system_parameters set mcp_write_enabled = ${on}`;

  const token = (body: Record<string, string>) =>
    app.request('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
    });

  /** `scope` é o que o cliente pede; `allowWrite`, o que a pessoa marca no consentimento. */
  interface Consent {
    scope?: string;
    allowWrite?: boolean;
    /** Quem autoriza; padrão, o membro. */
    as?: TestUser;
  }

  async function authorize({ scope, allowWrite, as = member }: Consent = {}): Promise<string> {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      resource: `${BASE}/mcp`,
      state: 'abc',
      ...(scope && { scope }),
    });
    const start = await app.request(`/oauth/authorize?${query}`);
    expect(start.status).toBe(302);
    const id = new URL(start.headers.get('location')!).searchParams.get('request')!;
    const decision = await app.request(`/api/oauth/requests/${id}`, {
      method: 'POST',
      headers: { ...csrfHeaders, cookie: as.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ approve: true, allowWrite }),
    });
    const { redirectTo } = (await decision.json()) as { redirectTo: string };
    const url = new URL(redirectTo);
    expect(url.searchParams.get('state')).toBe('abc');
    expect(url.searchParams.get('iss')).toBe(BASE);
    return url.searchParams.get('code')!;
  }

  const exchange = (code: string, verifier = VERIFIER) =>
    token({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });

  async function connect(consent?: Consent) {
    const res = await exchange(await authorize(consent));
    expect(res.status).toBe(200);
    return (await res.json()) as { access_token: string; refresh_token: string; scope: string };
  }

  const rpc = (accessToken: string | null, method: string, params: object = {}, target = app) =>
    target.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(accessToken && { authorization: `Bearer ${accessToken}` }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });

  /** Lê a resposta JSON-RPC, venha como JSON ou como um evento SSE. */
  const result = async <T>(res: Response): Promise<T> => {
    const text = await res.text();
    const data = text.startsWith('{') ? text : /^data: (.*)$/m.exec(text)![1]!;
    return (JSON.parse(data) as { result: T }).result;
  };

  it('publica os metadados e desafia quem chega sem token', async () => {
    const meta = await app.request('/.well-known/oauth-protected-resource/mcp');
    expect(await meta.json()).toMatchObject({ resource: `${BASE}/mcp` });
    const res = await rpc(null, 'tools/list');
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('resource_metadata=');
  });

  it('recusa Origin desconhecida', async () => {
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: { origin: 'https://malicioso.example' },
    });
    expect(res.status).toBe(403);
  });

  it('não redireciona para redirect_uri não registrado', async () => {
    const res = await app.request(
      `/oauth/authorize?client_id=${clientId}&redirect_uri=https://malicioso.example/cb`,
    );
    expect(res.status).toBe(400);
  });

  it('o código exige o verificador certo e vale uma vez', async () => {
    const code = await authorize();
    expect((await exchange(code, 'x'.repeat(64))).status).toBe(400);
    expect((await exchange(code)).status).toBe(400);
  });

  it('lista só as ferramentas permitidas e lê como o usuário, sem dados pessoais', async () => {
    const { access_token } = await connect();
    const list = await result<{ tools: { name: string }[] }>(await rpc(access_token, 'tools/list'));
    const names = list.tools.map((tool) => tool.name);
    expect(names).toContain('my_shifts');
    expect(names).not.toContain('team_balance');

    const called = await result<{ content: { text: string }[]; isError?: boolean }>(
      await rpc(access_token, 'tools/call', { name: 'list_teams', arguments: {} }),
    );
    expect(called.isError).toBeFalsy();
    expect(called.content[0]!.text).not.toContain('@example.com');
  });

  it('o token do MCP não vale nas rotas /api', async () => {
    const { access_token } = await connect();
    const res = await app.request('/api/me', {
      headers: { authorization: `Bearer ${access_token}` },
    });
    expect(res.status).toBe(401);
  });

  it('reuso de refresh revoga a concessão', async () => {
    const first = await connect();
    const refresh = (value: string) =>
      token({ grant_type: 'refresh_token', refresh_token: value, client_id: clientId });
    const second = (await (await refresh(first.refresh_token)).json()) as { access_token: string };
    expect((await rpc(second.access_token, 'tools/list')).status).toBe(200);
    expect((await refresh(first.refresh_token)).status).toBe(400);
    expect((await rpc(second.access_token, 'tools/list')).status).toBe(401);
  });

  it('conta de serviço não aprova consentimento', async () => {
    const service = await loginAs(t.sql, { email: 'servico@example.com', role: 'manager' });
    await t.sql`update users set is_master = true, is_service = true where id = ${service.id}`;
    const id = await createRequest(t.sql, {
      clientId,
      redirectUri: REDIRECT,
      state: null,
      codeChallenge: CHALLENGE,
      resource: `${BASE}/mcp`,
      scopes: ['plantao:read'],
    });
    const decision = { id, userId: service.id, approve: true, allowWrite: false, issuer: BASE };
    expect(await decideRequest(t.sql, decision)).toBeNull();
  });

  it('a pessoa revoga a própria conexão', async () => {
    const { access_token } = await connect();
    const headers = { ...csrfHeaders, cookie: member.cookie };
    const list = (await (await app.request('/api/me/connections', { headers })).json()) as {
      id: string;
    }[];
    for (const c of list) {
      await app.request(`/api/me/connections/${c.id}`, { method: 'DELETE', headers });
    }
    expect((await rpc(access_token, 'tools/list')).status).toBe(401);
  });

  it('o parâmetro desliga e religa o MCP sem reiniciar', async () => {
    const { access_token } = await connect();
    const paths = [
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server',
      '/api/me/connections',
    ];
    const headers = { cookie: member.cookie };

    await setMcp(false);
    expect((await rpc(access_token, 'tools/list')).status).toBe(404);
    for (const path of paths) expect((await app.request(path, { headers })).status).toBe(404);

    await setMcp(true);
    expect((await rpc(access_token, 'tools/list')).status).toBe(200);
    for (const path of paths) expect((await app.request(path, { headers })).status).toBe(200);
  });

  describe('ferramentas de alteração', () => {
    const WRITE = { scope: 'plantao:read plantao:write', allowWrite: true };
    const SHIFT_DATE = '2099-03-03';
    const vacation = { kind: 'vacation', startDate: '2099-03-02', endDate: '2099-03-06' };

    interface Tool {
      name: string;
      annotations: object;
      inputSchema: { properties: object };
    }
    const toolsOf = async (accessToken: string, target = app) =>
      (await result<{ tools: Tool[] }>(await rpc(accessToken, 'tools/list', {}, target))).tools;
    const names = async (accessToken: string, target = app) =>
      (await toolsOf(accessToken, target)).map((tool) => tool.name);

    const callTool = async (accessToken: string, name: string, args: object, target = app) => {
      const called = await result<{ content: { text: string }[]; isError?: boolean }>(
        await rpc(accessToken, 'tools/call', { name, arguments: args }, target),
      );
      return { failed: called.isError === true, text: called.content[0]!.text };
    };
    const create = (accessToken: string, args: object, target = app) =>
      callTool(accessToken, 'create_unavailability', args, target);

    /** Escala publicada de março de 2099 com um plantão por par data/pessoa; devolve os ids. */
    const publish = async (...shifts: [date: string, user: TestUser][]) => {
      const [schedule] = await t.sql<{ id: string }[]>`
        insert into schedules (start_date, end_date, status, created_by, team_id)
        values ('2099-03-01', '2099-03-31', 'published', ${member.id}, ${DEFAULT_TEAM_ID})
        returning id`;
      const ids: string[] = [];
      for (const [date, user] of shifts) {
        const [shift] = await t.sql<{ id: string }[]>`
          insert into shifts (schedule_id, date, day_type, hours, user_id)
          values (${schedule!.id}, ${date}, 'weekday', 24, ${user.id}) returning id`;
        ids.push(shift!.id);
      }
      return ids;
    };
    const saved = () => t.sql<{ user_id: string; note: string | null }[]>`
      select user_id, note from unavailabilities`;
    const audited = () => t.sql<{ actor_id: string; entity_id: string; after: object }[]>`
      select actor_id, entity_id, after from audit_log
      where action = 'mcp.tool_call' and id > ${lastAudit} order by id`;

    // `audit_log` não aceita truncate: cada teste olha só o que veio depois.
    let lastAudit = '0';
    beforeEach(async () => {
      await t.sql`truncate unavailabilities, schedules cascade`;
      const [last] = await t.sql<{ id: string }[]>`
        select coalesce(max(id), 0)::text as id from audit_log`;
      lastAudit = last!.id;
    });

    it('só libera a escrita que o cliente pediu e a pessoa marcou', async () => {
      const cases: [Consent, string][] = [
        [{}, 'plantao:read'],
        [{ scope: 'plantao:write' }, 'plantao:read'],
        [{ allowWrite: true }, 'plantao:read'],
        [{ scope: 'plantao:write outro', allowWrite: true }, 'plantao:read plantao:write'],
      ];
      for (const [consent, scope] of cases) {
        const tokens = await connect(consent);
        expect(tokens.scope).toBe(scope);
        expect((await names(tokens.access_token)).includes('create_unavailability')).toBe(
          scope.includes('plantao:write'),
        );
      }
    });

    it('o refresh mantém o escopo concedido', async () => {
      const first = await connect(WRITE);
      const res = await token({
        grant_type: 'refresh_token',
        refresh_token: first.refresh_token,
        client_id: clientId,
      });
      expect(await res.json()).toMatchObject({ scope: WRITE.scope });
    });

    it('com a escrita desligada, nem o token com escopo altera', async () => {
      const { access_token } = await connect(WRITE);
      await setWrite(false);
      expect(await names(access_token)).not.toContain('create_unavailability');
      await create(access_token, { ...vacation, confirm: true }).catch(() => null);
      expect(await saved()).toHaveLength(0);
      const meta = await app.request('/.well-known/oauth-protected-resource/mcp');
      expect(await meta.json()).toMatchObject({ scopes_supported: ['plantao:read'] });
      await setWrite(true);
    });

    it('anuncia que altera e pede confirmação nos argumentos', async () => {
      const { access_token } = await connect(WRITE);
      const tools = await toolsOf(access_token);
      const write = tools.find((tool) => tool.name === 'create_unavailability')!;
      expect(write.annotations).toEqual({ readOnlyHint: false, destructiveHint: false });
      expect(Object.keys(write.inputSchema.properties)).toEqual(
        expect.arrayContaining(['confirm', 'confirmImpact']),
      );
      const read = tools.find((tool) => tool.name === 'my_shifts')!;
      expect(Object.keys(read.inputSchema.properties)).not.toContain('confirm');
    });

    it('sem confirm nada é gravado, nem com confirmImpact', async () => {
      const { access_token } = await connect(WRITE);
      for (const extra of [{}, { confirm: false }, { confirmImpact: true }]) {
        const called = await create(access_token, { ...vacation, ...extra });
        expect(called.failed).toBe(true);
        expect(called.text).toContain('confirm: true');
      }
      expect(await saved()).toHaveLength(0);
      expect(await audited()).toHaveLength(0);
    });

    it('com confirm grava como a pessoa e marca o assistente na auditoria', async () => {
      const { access_token } = await connect(WRITE);
      const called = await create(access_token, { ...vacation, note: '..', confirm: true });
      expect(called.failed).toBe(false);
      expect(await saved()).toEqual([{ user_id: member.id, note: '..' }]);
      expect(await audited()).toEqual([
        {
          actor_id: member.id,
          entity_id: 'create_unavailability',
          after: { client: 'Teste', ok: true },
        },
      ]);
    });

    it('escala publicada: avisa o impacto e só grava com confirmImpact', async () => {
      await publish([SHIFT_DATE, member]);
      const { access_token } = await connect(WRITE);

      const warned = await create(access_token, { ...vacation, confirm: true });
      expect(warned.failed).toBe(true);
      expect(warned.text).toContain('Nada foi alterado. 1 plantão publicado');
      expect(warned.text).toContain(SHIFT_DATE);
      expect(warned.text).toContain('confirmImpact: true');
      expect(await saved()).toHaveLength(0);

      const args = { ...vacation, confirm: true, confirmImpact: true };
      expect((await create(access_token, args)).failed).toBe(false);
      expect(await saved()).toHaveLength(1);
    });

    it('a rota continua decidindo: membro não cadastra para colega', async () => {
      const colleague = await loginAs(t.sql, { email: 'colega@example.com' });
      const { access_token } = await connect(WRITE);
      const args = { ...vacation, userId: colleague.id, confirm: true };
      const called = await create(access_token, args);
      expect(called.failed).toBe(true);
      expect(called.text).toContain('forbidden');
      expect(await saved()).toHaveLength(0);
    });

    it('altera e exclui a própria exceção, com aviso de impacto', async () => {
      await publish([SHIFT_DATE, member]);
      const [row] = await t.sql<{ id: string }[]>`
        insert into unavailabilities (kind, user_id, start_date, end_date, note, created_by)
        values ('time_off', ${member.id}, '2099-03-10', '2099-03-11', 'antiga', ${member.id})
        returning id`;
      const unavailabilityId = row!.id;
      const { access_token } = await connect(WRITE);
      const current = () => t.sql`
        select kind, start_date::text as start, note from unavailabilities`;

      const move = { unavailabilityId, startDate: '2099-03-02', note: null, confirm: true };
      const warned = await callTool(access_token, 'update_unavailability', move);
      expect(warned.failed).toBe(true);
      expect(warned.text).toContain(SHIFT_DATE);
      expect(await current()).toEqual([{ kind: 'time_off', start: '2099-03-10', note: 'antiga' }]);

      const moved = { ...move, confirmImpact: true };
      expect((await callTool(access_token, 'update_unavailability', moved)).failed).toBe(false);
      expect(await current()).toEqual([{ kind: 'time_off', start: '2099-03-02', note: null }]);

      const asked = await callTool(access_token, 'delete_unavailability', { unavailabilityId });
      expect(asked.failed).toBe(true);
      expect(await saved()).toHaveLength(1);
      const removal = { unavailabilityId, confirm: true, confirmImpact: true };
      expect(await callTool(access_token, 'delete_unavailability', removal)).toEqual({
        failed: false,
        text: 'Alteração aplicada.',
      });
      expect(await saved()).toHaveLength(0);
    });

    describe('com colega e gestor', () => {
      let manager: TestUser;
      let peer: TestUser;
      const tokens = { member: '', peer: '', manager: '' };
      const owners = async () =>
        (await t.sql<{ user_id: string }[]>`select user_id from shifts order by date`).map(
          (shift) => shift.user_id,
        );

      beforeAll(async () => {
        manager = await loginAs(t.sql, { email: 'gestor@example.com', role: 'manager' });
        peer = await loginAs(t.sql, { email: 'par@example.com', name: 'Par' });
        tokens.member = (await connect(WRITE)).access_token;
        tokens.peer = (await connect({ ...WRITE, as: peer })).access_token;
        tokens.manager = (await connect({ ...WRITE, as: manager })).access_token;
      });

      /** Pede a permuta entre os dois plantões e devolve o id da troca. */
      const requestSwap = async () => {
        const [shiftId, counterpartShiftId] = await publish(
          [SHIFT_DATE, member],
          ['2099-03-04', peer],
        );
        const args = { kind: 'swap', shiftId, counterpartId: peer.id, counterpartShiftId };
        expect((await callTool(tokens.member, 'request_swap', args)).failed).toBe(true);
        expect(await t.sql`select 1 from swaps`).toHaveLength(0);
        const done = await callTool(tokens.member, 'request_swap', { ...args, confirm: true });
        expect(done.failed).toBe(false);
        return (JSON.parse(done.text) as { swap: { id: string } }).swap.id;
      };
      const statusOf = async () =>
        (await t.sql<{ status: string }[]>`select status from swaps`)[0]!.status;

      it('só o gestor vê as ferramentas de decisão e de escala, e só exclusão é destrutiva', async () => {
        const decisions = [
          'approve_swap',
          'reject_swap',
          'generate_schedule',
          'update_shift',
          'publish_schedule',
          'list_assignable',
        ];
        const forMember = await names(tokens.member);
        for (const name of decisions) expect(forMember).not.toContain(name);
        expect(forMember).toEqual(
          expect.arrayContaining(['request_swap', 'accept_swap', 'decline_swap', 'cancel_swap']),
        );
        const forManager = await toolsOf(tokens.manager);
        expect(forManager.map((tool) => tool.name)).toEqual(expect.arrayContaining(decisions));
        const destructive = forManager.filter(
          (tool) => (tool.annotations as { destructiveHint?: boolean }).destructiveHint,
        );
        expect(destructive.map((tool) => tool.name)).toEqual(['delete_unavailability']);
      });

      it('lista os colegas com id e nome, sem o próprio usuário', async () => {
        const { text } = await callTool(tokens.member, 'list_colleagues', {});
        const colleagues = JSON.parse(text) as { id: string; name: string }[];
        expect(colleagues).toContainEqual({ id: peer.id, name: 'Par' });
        expect(colleagues.map((c) => c.id)).not.toContain(member.id);
      });

      it('permuta: pedido, aceite do colega e aprovação do gestor mudam a escala', async () => {
        const swapId = await requestSwap();
        await callTool(tokens.peer, 'accept_swap', { swapId });
        expect(await statusOf()).toBe('pending');
        await callTool(tokens.peer, 'accept_swap', { swapId, confirm: true });
        expect(await statusOf()).toBe('awaiting_approval');
        expect(await owners()).toEqual([member.id, peer.id]);

        const approved = await callTool(tokens.manager, 'approve_swap', { swapId, confirm: true });
        expect(approved.failed).toBe(false);
        expect(await owners()).toEqual([peer.id, member.id]);
      });

      it.each([
        ['cancel_swap', 'member', false, 'cancelled'],
        ['decline_swap', 'peer', false, 'declined'],
        ['reject_swap', 'manager', true, 'rejected'],
      ] as const)('%s encerra a troca com o motivo', async (name, who, accepted, status) => {
        const swapId = await requestSwap();
        if (accepted) await callTool(tokens.peer, 'accept_swap', { swapId, confirm: true });
        const args = { swapId, reason: 'viagem', confirm: true };
        expect((await callTool(tokens[who], name, args)).failed).toBe(false);
        expect(await t.sql`select status, decision_reason from swaps`).toEqual([
          { status, decision_reason: 'viagem' },
        ]);
        expect(await owners()).toEqual([member.id, peer.id]);
      });

      it('a rota recusa quem não é parte da troca', async () => {
        const swapId = await requestSwap();
        const args = { swapId, confirm: true };
        const called = await callTool(tokens.member, 'accept_swap', args);
        expect(called.failed).toBe(true);
        expect(called.text).toContain('forbidden');
        expect(await statusOf()).toBe('pending');
      });

      it('gestor gera o rascunho, ajusta os plantões e publica', async () => {
        const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
        const act = (name: string, args: object) => callTool(tokens.manager, name, args);
        const statuses = async () =>
          (await t.sql<{ status: string }[]>`select status from schedules`).map((s) => s.status);

        const period = { from: inDays(10), to: inDays(12) };
        expect((await act('generate_schedule', period)).failed).toBe(true);
        expect(await statuses()).toEqual([]);
        const generated = await act('generate_schedule', { ...period, confirm: true });
        expect(generated.failed).toBe(false);
        const draft = JSON.parse(generated.text) as {
          schedule: { id: string };
          shifts: { id: string; date: string }[];
        };
        expect(draft.shifts).toHaveLength(3);
        const scheduleId = draft.schedule.id;
        const { id: shiftId, date } = draft.shifts[0]!;
        const shift = async () =>
          (
            await t.sql<{ user_id: string | null; hours: number }[]>`
              select user_id, hours from shifts where id = ${shiftId}`
          )[0]!;

        // Dia sem responsável barra a publicação, mesmo que a IA tente o parâmetro da rota.
        await act('update_shift', { scheduleId, shiftId, userId: null, confirm: true });
        expect((await shift()).user_id).toBeNull();
        const forced = { scheduleId, confirm: true, confirmUnassigned: true };
        const blocked = await act('publish_schedule', forced);
        expect(blocked.failed).toBe(true);
        expect(blocked.text).toContain(date);
        expect(await statuses()).toEqual(['draft']);

        const { text } = await act('list_assignable', {});
        const userId = (JSON.parse(text) as { id: string; name: string }[]).find(
          (u) => u.name === 'Par',
        )!.id;
        await act('update_shift', { scheduleId, shiftId, userId, confirm: true });
        expect((await act('publish_schedule', { scheduleId })).failed).toBe(true);
        expect(await statuses()).toEqual(['draft']);
        const published = await act('publish_schedule', { scheduleId, confirm: true });
        expect(published.failed).toBe(false);
        expect(await statuses()).toEqual(['published']);

        // Depois de publicada, a rota exige o motivo; mudar só o horário mantém o responsável.
        const retime = { scheduleId, shiftId, startHour: 8, endHour: 12, confirm: true };
        const unexplained = await act('update_shift', retime);
        expect(unexplained.failed).toBe(true);
        expect(unexplained.text).toContain('reason_required');
        expect((await act('update_shift', { ...retime, reason: 'ajuste' })).failed).toBe(false);
        expect(await shift()).toEqual({ user_id: peer.id, hours: 4 });
      });

      it('ferramenta de plugin nasce desligada e, ligada, segue as mesmas travas', async () => {
        const permission = { resource: 'note', action: 'edit' };
        const manifest = pluginManifestSchema.parse({
          id: 'demo',
          name: 'Demo',
          version: '1.0.0',
          kernelApi: '^2.0.0',
          server: { entry: 'server/index.js' },
          permissions: [{ ...permission, label: 'Editar', description: 'Editar.' }],
          mcpWriteTools: [
            {
              name: 'edit_note',
              description: 'Altera uma nota.',
              method: 'PATCH',
              path: '/notes/:id',
              permission,
              input: [
                { name: 'day', type: 'date', required: true, description: 'Dia' },
                // Começo igual ao de `:id`: não pode ser trocado no caminho.
                { name: 'i', type: 'integer', description: 'Ordem' },
              ],
            },
          ],
        });
        const server = `export default {
          setup(ctx) {
            ctx.router.patch('/notes/:id', ctx.auth.requirePermission('demo.note:edit'), async (c) => {
              const body = await c.req.json();
              await ctx.withSchema((tx) => ctx.scheduleImpact.run(
                tx,
                { actorId: c.get('user').id, teamId: c.get('teamId'), dates: [body.day] },
                { confirmed: c.req.query('confirmImpact') === 'true' },
              ));
              return c.json({ id: c.req.param('id'), type: c.req.header('content-type'), body, phone: '1' });
            });
          },
        };`;
        const TOOL = 'demo_edit_note';
        await plugins.install(encodePackage(manifest, { 'server/index.js': server }), manager.id);
        await plugins.enable('demo', manager.id);
        await t.sql`
          insert into role_permissions (role_id, permission_key)
          values (${MANAGER_ROLE_ID}, 'demo.note:edit')`;
        expect(await names(tokens.manager)).not.toContain(TOOL);

        await plugins.setMcp('demo', { enabled: true, writeTools: [TOOL] }, manager.id);
        const tool = (await toolsOf(tokens.manager)).find((item) => item.name === TOOL)!;
        expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
        expect(tool.inputSchema).toMatchObject({ required: ['id', 'day'] });
        expect(await names(tokens.member)).not.toContain(TOOL);
        await setWrite(false);
        expect(await names(tokens.manager)).not.toContain(TOOL);
        await setWrite(true);
        const reader = await connect({ as: manager });
        expect(await names(reader.access_token)).not.toContain(TOOL);

        await publish([SHIFT_DATE, member]);
        const args = { id: 'a/b', day: SHIFT_DATE, i: 3 };
        const call = (extra: object) => callTool(tokens.manager, TOOL, { ...args, ...extra });
        expect(await call({ confirmImpact: true })).toMatchObject({ failed: true });
        expect(await audited()).toHaveLength(0);
        const impact = await call({ confirm: true });
        expect(impact.failed).toBe(true);
        expect(impact.text).toContain(SHIFT_DATE);
        const done = await call({ confirm: true, confirmImpact: true });
        expect(done.failed).toBe(false);
        expect(JSON.parse(done.text)).toEqual({
          id: 'a/b',
          type: 'application/json',
          body: { day: SHIFT_DATE, i: 3 },
        });
        expect((await audited()).map((row) => [row.entity_id, row.after])).toEqual([
          [TOOL, { client: 'Teste', ok: false }],
          [TOOL, { client: 'Teste', ok: true }],
        ]);
      });

      it('férias coletivas não são alteradas nem excluídas, nem pelo gestor', async () => {
        const [row] = await t.sql<{ id: string }[]>`
          insert into unavailabilities (kind, team_id, start_date, end_date, created_by)
          values ('collective_vacation', ${DEFAULT_TEAM_ID}, '2099-03-20', '2099-03-25',
            ${manager.id}) returning id`;
        const target = { unavailabilityId: row!.id, confirm: true, confirmImpact: true };
        const calls: [string, object][] = [
          ['update_unavailability', { ...target, endDate: '2099-03-22' }],
          ['delete_unavailability', target],
        ];
        for (const [name, args] of calls) {
          const called = await callTool(tokens.manager, name, args);
          expect(called.failed).toBe(true);
          expect(called.text).toContain('forbidden');
        }
        expect(await t.sql`select end_date::text as end from unavailabilities`).toEqual([
          { end: '2099-03-25' },
        ]);
      });
    });
  });
});

describe.skipIf(!TEST_DATABASE_URL)('MCP de plugin', () => {
  let t: TestDb;
  let dir: string;
  let registry: PluginRegistry;

  beforeAll(async () => {
    t = await createTestDb();
    dir = await mkdtemp(path.join(os.tmpdir(), 'mcp-plugin-'));
    registry = new PluginRegistry({
      sql: t.sql,
      logger: createLogger({ level: 'silent' }),
      pluginsDir: dir,
    });
  });
  afterAll(async () => {
    await registry.stopAll();
    await t.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it('o administrador liga e desliga sem desabilitar o plugin', async () => {
    const admin = await loginAs(t.sql, { email: 'admin@example.com', role: 'manager' });
    const manifest = {
      id: 'demo',
      name: 'Demo',
      version: '1.0.0',
      kernelApi: '^2.0.0',
      permissions: [{ resource: 'note', action: 'view', label: 'Ver', description: 'Ver.' }],
      mcpTools: [
        {
          name: 'list',
          description: 'Notas.',
          path: '/notes/:id',
          permission: { resource: 'note', action: 'view' },
        },
      ],
    };
    await registry.install(encodePackage(manifest, {}), admin.id);
    await registry.enable('demo', admin.id);
    expect(await registry.mcpTools()).toMatchObject([
      {
        name: 'demo_list',
        path: '/api/extensions/demo/notes/:id',
        permission: 'demo.note:view',
      },
    ]);

    await registry.setMcp('demo', { enabled: false }, admin.id);
    expect(await registry.mcpTools()).toEqual([]);
    expect(await registry.get('demo')).toMatchObject({ status: 'enabled', mcpEnabled: false });
    await registry.setMcp('demo', { enabled: true }, admin.id);
    expect(await registry.mcpTools()).toHaveLength(1);

    const [tool] = await registry.mcpTools();
    await registry.setMcp('demo', { enabled: true, disabledTools: [tool!.name] }, admin.id);
    expect(await registry.mcpTools()).toEqual([]);
    expect(await registry.get('demo')).toMatchObject({ mcpTools: [{ enabled: false }] });
    await expect(
      registry.setMcp('demo', { enabled: true, disabledTools: ['outro_x'] }, admin.id),
    ).rejects.toMatchObject({ code: 'invalid_mcp_tools' });
    await registry.setMcp('demo', { enabled: true, disabledTools: [] }, admin.id);
    expect(await registry.mcpTools()).toHaveLength(1);
  });
});
