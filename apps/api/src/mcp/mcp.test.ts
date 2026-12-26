import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { pluginManifestSchema } from '../plugins/types.js';
import { csrfHeaders, loginAs, type TestUser } from '../test-app.js';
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

  it('mantém e-mail e telefone só quando a ferramenta declara; matrícula nunca', () => {
    const row = { phone: '1', badgeNumber: '2' };
    expect(redact(row, true)).toEqual({ phone: '1' });
    expect(redact(row)).toEqual({});
  });
});

describe.skipIf(!TEST_DATABASE_URL)('OAuth e MCP', () => {
  let t: TestDb;
  let app: Hono;
  let member: TestUser;
  let clientId: string;

  beforeAll(async () => {
    t = await createTestDb();
    app = createApp({
      logger: createLogger({ level: 'silent' }),
      db: t.sql,
      authOptions,
      mcp: { publicUrl: BASE },
    });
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
    await t.drop();
  });

  const token = (body: Record<string, string>) =>
    app.request('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
    });

  async function authorize(): Promise<string> {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      resource: `${BASE}/mcp`,
      state: 'abc',
    });
    const start = await app.request(`/oauth/authorize?${query}`);
    expect(start.status).toBe(302);
    const id = new URL(start.headers.get('location')!).searchParams.get('request')!;
    const decision = await app.request(`/api/oauth/requests/${id}`, {
      method: 'POST',
      headers: { ...csrfHeaders, cookie: member.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ approve: true }),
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

  async function connect() {
    const res = await exchange(await authorize());
    expect(res.status).toBe(200);
    return (await res.json()) as { access_token: string; refresh_token: string };
  }

  const rpc = (accessToken: string | null, method: string, params: object = {}) =>
    app.request('/mcp', {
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
    });
    const decision = { id, userId: service.id, approve: true, issuer: BASE };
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
