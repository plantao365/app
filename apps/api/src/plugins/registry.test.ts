import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import { processDomainEvents } from '../events/index.js';
import { createLogger } from '../logger.js';
import {
  ADMIN_ROLE_ID,
  MANAGER_ROLE_ID,
  permissionsOfRoles,
  permissionsOfUser,
} from '../permissions/index.js';
import { buildTestApp, csrfHeaders, loginAs, TEST_ORIGIN, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { processPluginDeliveries } from './deliveries.js';
import { encodePackage, sha256 } from './package.js';
import { PluginRegistry } from './registry.js';
import { createPluginsRouter } from './router.js';
import { createPluginStore } from './store.js';
import type { PluginManifest } from './types.js';

/** Plugin de teste: tabela própria, rotas, auditoria, evento próprio, assinatura e job. */
const demoServer = (label: string) => `
export default {
  async setup(ctx) {
    ctx.router.get('/notes', ctx.auth.requireAuth(), async (c) => {
      const rows = await ctx.withSchema((tx) => tx\`select body from notes order by id\`);
      return c.json({ label: '${label}', notes: rows.map((r) => r.body), user: c.get('user').email, settings: ctx.settings });
    });
    ctx.router.post('/notes', ctx.auth.requirePermission('demo.note:write'), async (c) => {
      const { body } = await c.req.json();
      await ctx.withSchema(async (tx) => {
        await tx\`insert into notes (body) values (\${body})\`;
        await ctx.audit(tx, { actorId: c.get('user').id, action: 'note.create', entityType: 'note' });
        await ctx.events.publish(tx, 'note.created', { body });
      });
      return c.json({ ok: true }, 201);
    });
    ctx.router.get('/whoami', ctx.auth.requireAuth(), (c) => c.json({ user: c.get('user') }));
    ctx.router.get('/boom', () => { throw new Error('kaboom'); });
    ctx.events.subscribe('demo.note.created', async (tx, event) => {
      await tx\`insert into notes (body) values (\${'echo:' + event.payload.body})\`;
    });
    ctx.jobs.register({ name: 'tick', intervalMs: 60000, run: async () => {} });
  },
};`;

const manifest = (id: string, version = '1.0.0'): PluginManifest => ({
  id,
  name: `Plugin ${id}`,
  version,
  kernelApi: '^2.0.0',
  server: { entry: 'server/index.js' },
});

const upload = (m: PluginManifest, files: Record<string, string>) => ({
  archive: encodePackage(m, files).toString('base64'),
  acceptRisk: true,
});

const demoPackage = (version = '1.0.0', label = 'v1') =>
  upload(
    {
      ...manifest('demo', version),
      permissions: [
        { resource: 'note', action: 'write', label: 'Escrever notas', description: 'Criar notas.' },
      ],
      settingsSchema: {
        type: 'object',
        properties: { color: { type: 'string', title: 'Cor', enum: ['azul', 'verde'] } },
      },
    },
    {
      'server/index.js': demoServer(label),
      'migrations/0001_notes.up.sql': 'create table notes (id serial primary key, body text);',
      'migrations/0001_notes.down.sql': 'drop table notes;',
    },
  );

describe.skipIf(!TEST_DATABASE_URL)('kernel de plugins', () => {
  let t: TestDb;
  let sql: Sql;
  let dir: string;
  let registry: PluginRegistry;
  let app: Hono<AuthEnv>;
  let master: TestUser;
  let manager: TestUser;
  let member: TestUser;

  const call = (method: string, url: string, user: TestUser, body?: unknown) =>
    app.request(url, {
      method,
      headers: {
        cookie: user.cookie,
        ...csrfHeaders,
        origin: TEST_ORIGIN,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
    dir = await mkdtemp(path.join(os.tmpdir(), 'plugins-'));
    registry = new PluginRegistry({
      sql,
      logger: createLogger({ level: 'silent' }),
      pluginsDir: dir,
    });
    app = buildTestApp(sql, (a) => a.route('/', createPluginsRouter({ registry })));
    master = await loginAs(sql, { email: 'master@example.com', role: 'manager' });
    // Instalar/ativar/configurar/remover plugin é exclusivo de Admin: o master age como Admin.
    await sql`update users set is_master = true, role_id = ${ADMIN_ROLE_ID} where id = ${master.id}`;
    manager = await loginAs(sql, { email: 'gestor@example.com', role: 'manager' });
    member = await loginAs(sql, { email: 'membro@example.com', role: 'member' });
  });

  afterAll(async () => {
    await registry.stopAll();
    await t.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it('só admin instala (gestor e membro não), e só com o aceite do risco', async () => {
    expect((await call('POST', '/plugins', member, demoPackage())).status).toBe(403);
    expect((await call('POST', '/plugins', manager, demoPackage())).status).toBe(403);
    const { archive } = demoPackage();
    for (const body of [{ archive }, { archive, acceptRisk: false }]) {
      const res = await call('POST', '/plugins', master, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'invalid_body' });
    }
    expect(await sql`select id from plugins`).toHaveLength(0);
  });

  it('a CLI instala com o token; token errado ou não configurado é 401', async () => {
    const token = 't'.repeat(40);
    const cli = buildTestApp(sql, (a) =>
      a.route('/', createPluginsRouter({ registry, installToken: token })),
    );
    const post = (target: Hono<AuthEnv>, bearer: string) =>
      target.request('/plugins', {
        method: 'POST',
        headers: {
          ...csrfHeaders,
          authorization: `Bearer ${bearer}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(upload(manifest('cli-demo'), { 'server/index.js': '' })),
      });
    expect((await post(cli, 'errado')).status).toBe(401);
    expect((await post(app, token)).status).toBe(401);
    expect((await post(cli, token)).status).toBe(201);
    const [audit] = await sql`
      select actor_id from audit_log where action = 'plugin.install' and entity_id = 'cli-demo'`;
    expect(audit).toMatchObject({ actor_id: null });
    await call('DELETE', '/plugins/cli-demo', master);
  });

  it('loja: lista com o estado local e instala só o plugin e a versão escolhidos', async () => {
    const archive = encodePackage(manifest('loja'), { 'server/index.js': '' });
    const signature = Buffer.from('assinatura');
    const entry = (id: string) => ({
      id,
      name: `Plugin ${id}`,
      versions: [
        {
          version: '1.0.0',
          kernelApi: '^2.0.0',
          url: 'loja.p365',
          sha256: sha256(archive),
          signature: signature.toString('base64'),
        },
      ],
    });
    const store = createPluginStore({
      catalogUrl: 'https://store.example.com/catalog.json',
      fetch: (url) =>
        Promise.resolve(
          String(url).endsWith('catalog.json')
            ? new Response(
                JSON.stringify({ format: 1, plugins: [entry('loja'), entry('trocado')] }),
              )
            : new Response(archive),
        ),
    });
    const withStore = buildTestApp(sql, (a) =>
      a.route('/', createPluginsRouter({ registry, store })),
    );
    const request = (method: string, url: string, user: TestUser, body?: unknown) =>
      withStore.request(url, {
        method,
        headers: {
          cookie: user.cookie,
          ...csrfHeaders,
          origin: TEST_ORIGIN,
          'content-type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    expect((await call('GET', '/plugins/catalog', manager)).status).toBe(503);
    expect((await request('GET', '/plugins/catalog', member)).status).toBe(403);
    const install = (id: string) =>
      request('POST', `/plugins/catalog/${id}/install`, master, { version: '1.0.0' });
    expect((await install('trocado')).status).toBe(400);
    expect((await install('loja')).status).toBe(201);
    const list = await (await request('GET', '/plugins/catalog', manager)).json();
    expect(list.plugins[0]).toMatchObject({
      id: 'loja',
      installedVersion: '1.0.0',
      latest: '1.0.0',
      updateAvailable: false,
    });
    await call('DELETE', '/plugins/loja', master);
  });

  it('recusa kernelApi incompatível', async () => {
    const pkg = upload({ ...manifest('future'), kernelApi: '^3.0.0' }, { 'server/index.js': '' });
    const res = await call('POST', '/plugins', master, pkg);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'incompatible_kernel' });
  });

  it('instala, habilita, migra no schema próprio e serve rotas com o usuário do core', async () => {
    expect((await call('POST', '/plugins', master, demoPackage())).status).toBe(201);
    expect((await call('GET', '/extensions/demo/notes', member)).status).toBe(404);

    expect((await call('POST', '/plugins/demo/enable', master)).status).toBe(200);
    await sql`
      insert into role_permissions (role_id, permission_key)
      values (${MANAGER_ROLE_ID}, 'demo.note:write')`;
    expect((await call('POST', '/extensions/demo/notes', member, { body: 'x' })).status).toBe(403);
    expect((await call('POST', '/extensions/demo/notes', manager, { body: 'oi' })).status).toBe(
      201,
    );

    const res = await call('GET', '/extensions/demo/notes', member);
    expect(await res.json()).toEqual({
      label: 'v1',
      notes: ['oi'],
      user: 'membro@example.com',
      settings: {},
    });
    const [audit] = await sql`select action from audit_log where action = 'demo.note.create'`;
    expect(audit).toBeDefined();

    const list = await (await call('GET', '/plugins', manager)).json();
    expect(list.plugins).toMatchObject([{ id: 'demo', status: 'enabled', active: true }]);
  });

  it('declarar permissão não concede acesso: o papel precisa recebê-la', async () => {
    const [perm] = await sql<{ key: string; source: string; active: boolean }[]>`
      select key, source, active from permissions where key = 'demo.note:write'`;
    expect(perm).toMatchObject({ source: 'demo', active: true });
    // Admin recebe por ser calculado; Gestor e Membro só com vínculo explícito.
    expect(await permissionsOfRoles(sql, [ADMIN_ROLE_ID])).toContain('demo.note:write');
    const who = await (await call('GET', '/extensions/demo/whoami', member)).json();
    expect(who.user.permissions).toContain('plugin:use');
    expect(who.user.permissions).not.toContain('demo.note:write');
    expect(who.user).not.toHaveProperty('role');
    const mine = await (await call('GET', '/extensions/demo/whoami', manager)).json();
    expect(mine.user.permissions).toContain('demo.note:write');
  });

  it('catálogo acompanha instalar, desabilitar, atualizar, desinstalar e purge', async () => {
    const item = (action: string) => ({
      resource: 'item',
      action,
      label: `Item ${action}`,
      description: `Permite ${action} em itens.`,
    });
    const version = (v: string, actions: string[]) =>
      upload(
        { ...manifest('perm', v), permissions: actions.map(item) },
        { 'server/index.js': 'export default { setup() {} };' },
      );
    const catalog = () => sql<{ key: string; active: boolean }[]>`
      select key, active from permissions where source = 'perm' order by key`;
    const grants = () => sql<{ key: string }[]>`
      select permission_key as key from role_permissions where permission_key like 'perm.%'`;

    const v1 = version('1.0.0', ['view', 'edit']);
    expect((await call('POST', '/plugins', master, v1)).status).toBe(201);
    expect(await catalog()).toMatchObject([
      { key: 'perm.item:edit', active: true },
      { key: 'perm.item:view', active: true },
    ]);
    await sql`
      insert into role_permissions (role_id, permission_key)
      values (${MANAGER_ROLE_ID}, 'perm.item:edit'), (${MANAGER_ROLE_ID}, 'perm.item:view')`;
    expect(await permissionsOfUser(sql, manager.id)).toContain('perm.item:edit');

    // Desabilitado: inativas (ninguém as recebe), vínculos mantidos.
    await call('POST', '/plugins/perm/enable', master);
    await call('POST', '/plugins/perm/disable', master);
    expect(await catalog()).toMatchObject([{ active: false }, { active: false }]);
    expect(await permissionsOfUser(sql, manager.id)).not.toContain('perm.item:edit');
    expect(await grants()).toHaveLength(2);
    await call('POST', '/plugins/perm/enable', master);
    expect(await permissionsOfUser(sql, manager.id)).toContain('perm.item:edit');

    // A versão nova remove `view`: sai do catálogo e dos papéis; `edit` fica com o vínculo.
    const v11 = version('1.1.0', ['edit']);
    expect((await call('POST', '/plugins', master, v11)).status).toBe(201);
    expect(await catalog()).toMatchObject([{ key: 'perm.item:edit', active: true }]);
    expect(await grants()).toMatchObject([{ key: 'perm.item:edit' }]);

    // Desinstalar sem purge: inativas, vínculos preservados para a reinstalação.
    await call('DELETE', '/plugins/perm', master);
    expect(await catalog()).toMatchObject([{ key: 'perm.item:edit', active: false }]);
    expect(await grants()).toHaveLength(1);
    expect((await call('POST', '/plugins', master, v11)).status).toBe(201);
    expect(await catalog()).toMatchObject([{ active: true }]);
    expect(await permissionsOfUser(sql, manager.id)).toContain('perm.item:edit');

    // --purge apaga o catálogo e os vínculos.
    expect((await call('DELETE', '/plugins/perm?purge=true', master)).status).toBe(200);
    expect(await catalog()).toHaveLength(0);
    expect(await grants()).toHaveLength(0);
  });

  it('valida permissions no install e o prefixo na rota', async () => {
    const withPerms = (permissions: unknown[]) =>
      upload({ ...manifest('badperm'), permissions } as PluginManifest, {
        'server/index.js': '',
      });
    const ok = { resource: 'item', action: 'view', label: 'Ver', description: 'Ver itens.' };
    const cases: [unknown[], RegExp][] = [
      [[ok, ok], /duplicada: item:view/],
      [[{ ...ok, resource: 'Item' }], /resource/],
      [[{ ...ok, action: 'ver:tudo' }], /action/],
    ];
    for (const [list, message] of cases) {
      const res = await call('POST', '/plugins', master, withPerms(list));
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('invalid_package');
      expect(body.message).toMatch(message);
    }
    expect(await sql`select 1 from plugins where id = 'badperm'`).toHaveLength(0);

    // Permissão que o plugin não declarou (ou de outro dono) não protege rota dele.
    const rogue = upload(manifest('rogue'), {
      'server/index.js': `export default { setup(ctx) {
        ctx.router.get('/x', ctx.auth.requirePermission('demo.note:write'), (c) => c.text('x'));
      } };`,
    });
    await call('POST', '/plugins', master, rogue);
    const res = await call('POST', '/plugins/rogue/enable', master);
    expect(res.status).toBe(422);
    expect((await res.json()).message).toContain('não declarada');
    await call('DELETE', '/plugins/rogue?purge=true', master);
  });

  it('recusa plugin do contrato antigo com mensagem clara', async () => {
    const old = upload({ ...manifest('old'), kernelApi: '^1.2.0' }, { 'server/index.js': '' });
    const res = await call('POST', '/plugins', master, old);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe('incompatible_kernel');
    expect(body.message).toContain('^1.2.0');
    expect(body.message).toContain('kernel atual');
  });

  it('erro na rota do plugin vira 500 sem derrubar o core', async () => {
    const res = await call('GET', '/extensions/demo/boom', member);
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: 'plugin_error' });
  });

  it('entrega eventos por plugin; falha de um assinante não afeta o outro', async () => {
    const other = upload(manifest('other'), {
      'server/index.js': `export default { setup(ctx) {
        ctx.events.subscribe('demo.note.created', async () => { throw new Error('falhou'); });
      } };`,
    });
    await call('POST', '/plugins', master, other);
    await call('POST', '/plugins/other/enable', master);
    await call('POST', '/extensions/demo/notes', manager, { body: 'evento' });

    await processDomainEvents(sql, {}, { fanOut: (type) => registry.subscribersOf(type) });
    const result = await processPluginDeliveries(sql, registry);
    // Os eventos das notas 'oi' e 'evento' vão para os dois assinantes: demo processa, other falha.
    expect(result).toMatchObject({ processed: 2, retried: 2 });

    const notes = await sql<{ body: string }[]>`select body from plugin_demo.notes order by id`;
    expect(notes.map((n) => n.body)).toEqual(['oi', 'evento', 'echo:oi', 'echo:evento']);
    const [failed] = await sql<{ status: string; last_error: string }[]>`
      select status, last_error from plugin_event_deliveries where plugin_id = 'other'`;
    expect(failed).toMatchObject({ status: 'pending', last_error: 'falhou' });
  });

  it('atualiza a versão sem restart e reaplica configuração', async () => {
    expect((await call('POST', '/plugins', master, demoPackage('1.1.0', 'v2'))).status).toBe(201);
    expect(await (await call('GET', '/extensions/demo/notes', member)).json()).toMatchObject({
      label: 'v2',
    });
    await call('PUT', '/plugins/demo/settings', master, { settings: { color: 'azul' } });
    expect(await (await call('GET', '/extensions/demo/notes', member)).json()).toMatchObject({
      settings: { color: 'azul' },
    });
    // Configuração validada contra o settingsSchema do manifesto.
    const invalid = await call('PUT', '/plugins/demo/settings', master, {
      settings: { color: 'roxo', size: 1 },
    });
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toEqual({
      error: 'invalid_settings',
      message: 'Campo desconhecido: size. Cor: valor fora das opções.',
    });
    const one = await (await call('GET', '/plugins/demo', manager)).json();
    expect(one.plugin).toMatchObject({
      id: 'demo',
      version: '1.1.0',
      settings: { color: 'azul' },
      settingsSchema: { properties: { color: { title: 'Cor' } } },
    });
    expect((await call('GET', '/plugins/nope', manager)).status).toBe(404);
    // Mesma versão com outro conteúdo é conflito.
    expect((await call('POST', '/plugins', master, demoPackage('1.1.0', 'outro'))).status).toBe(
      409,
    );
  });

  it('POST /plugins/:id/update só aceita o mesmo plugin em versão maior e mantém status e configuração', async () => {
    const update = (id: string, user: TestUser, body: unknown) =>
      call('POST', `/plugins/${id}/update`, user, body);
    expect((await update('demo', member, demoPackage('1.2.0', 'v3'))).status).toBe(403);
    expect((await update('demo', manager, demoPackage('1.2.0', 'v3'))).status).toBe(403);

    // Mesma versão, versão menor e pacote de outro plugin são recusados sem gravar nada.
    const same = await update('demo', master, demoPackage('1.1.0', 'v2'));
    expect(same.status).toBe(409);
    expect(await same.json()).toMatchObject({ error: 'not_newer' });
    expect((await update('demo', master, demoPackage('1.0.5', 'v0'))).status).toBe(409);
    const other = await update(
      'demo',
      master,
      upload(manifest('outro-id', '9.0.0'), { 'server/index.js': '' }),
    );
    expect(other.status).toBe(400);
    expect(await other.json()).toMatchObject({ error: 'invalid_package' });
    expect(
      (await update('nope', master, upload(manifest('nope', '1.0.0'), { 'server/index.js': '' })))
        .status,
    ).toBe(404);
    expect((await update('demo', master, { archive: 'x' })).status).toBe(400);

    const res = await update('demo', master, demoPackage('1.2.0', 'v3'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      message: 'Plugin Plugin demo atualizado para 1.2.0.',
    });
    const one = await (await call('GET', '/plugins/demo', manager)).json();
    expect(one.plugin).toMatchObject({
      version: '1.2.0',
      status: 'enabled',
      settings: { color: 'azul' },
    });
    expect(await (await call('GET', '/extensions/demo/notes', member)).json()).toMatchObject({
      label: 'v3',
    });
  });

  it('setup com erro deixa o plugin failed e o core segue', async () => {
    const broken = upload(manifest('broken'), {
      'server/index.js': `export default { setup() { throw new Error('quebrado'); } };`,
    });
    await call('POST', '/plugins', master, broken);
    const res = await call('POST', '/plugins/broken/enable', master);
    expect(res.status).toBe(422);
    const [row] = await sql`select status, error from plugins where id = 'broken'`;
    expect(row).toMatchObject({ status: 'failed', error: 'quebrado' });
    expect((await call('GET', '/extensions/demo/notes', member)).status).toBe(200);
  });

  it('outra réplica recarrega o plugin pelo aviso NOTIFY', async () => {
    const replicaDir = await mkdtemp(path.join(os.tmpdir(), 'plugins-replica-'));
    const replica = new PluginRegistry({
      sql,
      logger: createLogger({ level: 'silent' }),
      pluginsDir: replicaDir,
    });
    const sync = await replica.startSync();
    try {
      await replica.loadEnabled();
      expect(replica.activeIds()).toContain('demo');

      await call('POST', '/plugins/demo/disable', master);
      await vi.waitFor(() => expect(replica.activeIds()).not.toContain('demo'));

      await call('POST', '/plugins/demo/enable', master);
      await vi.waitFor(() => expect(replica.activeIds()).toContain('demo'));
    } finally {
      await sync.stop();
      await replica.stopAll();
      await rm(replicaDir, { recursive: true, force: true });
    }
  });

  it('desabilitar tira as rotas; reabilitar no boot reativa', async () => {
    await call('POST', '/plugins/demo/disable', master);
    expect((await call('GET', '/extensions/demo/notes', member)).status).toBe(404);
    await sql`update plugins set status = 'enabled' where id = 'demo'`;
    await registry.loadEnabled();
    expect((await call('GET', '/extensions/demo/notes', member)).status).toBe(200);
  });

  it('desinstalar mantém os dados; com purge remove o schema', async () => {
    await call('DELETE', '/plugins/other', master);
    const [kept] = await sql`select 1 from pg_namespace where nspname = 'plugin_demo'`;
    expect(kept).toBeDefined();
    expect((await call('DELETE', '/plugins/demo?purge=true', master)).status).toBe(200);
    const [gone] = await sql`select 1 from pg_namespace where nspname = 'plugin_demo'`;
    expect(gone).toBeUndefined();
    expect((await call('GET', '/plugins/manifest', member)).status).toBe(200);
    expect((await call('POST', '/plugins/demo/enable', master)).status).toBe(404);
  });
});
