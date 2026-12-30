import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import { createLogger } from '../logger.js';
import { ADMIN_ROLE_ID } from '../permissions/index.js';
import { buildTestApp, csrfHeaders, loginAs, TEST_ORIGIN, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { encodePackage } from './package.js';
import { PluginRegistry } from './registry.js';
import { createPluginsRouter } from './router.js';
import type { PluginManifest } from './types.js';

const server = `
export default {
  async setup(ctx) {
    ctx.router.get('/core', ctx.auth.requireAuth(), (c) =>
      c.json({ granted: ctx.core.granted, schedule: !!ctx.core.schedule, members: !!ctx.core.members }));
  },
};`;

const pkg = (extra: Partial<PluginManifest> = {}, version = '1.0.0') =>
  encodePackage(
    {
      id: 'acesso',
      name: 'Plugin de acesso',
      version,
      kernelApi: '^2.0.0',
      server: { entry: 'server/index.js' },
      requires: [
        { scope: 'schedule:read', reason: 'Mostrar quem está de plantão.' },
        { scope: 'members:read', reason: 'Listar a equipe.' },
      ],
      ...extra,
    },
    { 'server/index.js': server },
  ).toString('base64');

describe.skipIf(!TEST_DATABASE_URL)(
  'instalação: revisão, compatibilidade e acessos ao core',
  () => {
    let t: TestDb;
    let sql: Sql;
    let dir: string;
    let registry: PluginRegistry;
    let app: Hono<AuthEnv>;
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
    const install = (archive: string, grants?: string[]) =>
      call('POST', '/plugins', manager, {
        archive,
        acceptRisk: true,
        ...(grants && { grants }),
      });
    const core = async () => (await call('GET', '/extensions/acesso/core', manager)).json();

    beforeAll(async () => {
      t = await createTestDb();
      sql = t.sql;
      dir = await mkdtemp(path.join(os.tmpdir(), 'plugins-review-'));
      registry = new PluginRegistry({
        sql,
        logger: createLogger({ level: 'silent' }),
        pluginsDir: dir,
        appVersion: '1.33.0-rc.2',
      });
      app = buildTestApp(sql, (a) => a.route('/', createPluginsRouter({ registry })));
      // Instalar/revisar/configurar/autorizar plugin é exclusivo de Admin; o instalador age como Admin.
      manager = await loginAs(sql, { email: 'gestor@example.com', role: 'manager' });
      await sql`update users set role_id = ${ADMIN_ROLE_ID} where id = ${manager.id}`;
      member = await loginAs(sql, { email: 'membro@example.com', role: 'member' });
    });

    afterAll(async () => {
      await registry.stopAll();
      await t.drop();
      await rm(dir, { recursive: true, force: true });
    });

    it('a revisão não instala nada e só quem instala pode pedi-la', async () => {
      expect((await call('POST', '/plugins/inspect', member, { archive: pkg() })).status).toBe(403);
      const res = await call('POST', '/plugins/inspect', manager, {
        archive: pkg({ plantao365: '>=1.33.0 <2.0.0' }),
      });
      expect(res.status).toBe(200);
      const { review } = (await res.json()) as { review: Record<string, unknown> };
      expect(review).toMatchObject({
        plugin: { id: 'acesso', version: '1.0.0' },
        installedVersion: null,
        app: { required: '>=1.33.0 <2.0.0', current: '1.33.0-rc.2', compatible: true },
        compatible: true,
        requires: [
          { scope: 'schedule:read', label: 'Consultar a escala', granted: false },
          { scope: 'members:read', granted: false },
        ],
      });
      expect(await sql`select id from plugins`).toHaveLength(0);
    });

    it('a revisão aponta a incompatibilidade e o install a recusa (422)', async () => {
      const archive = pkg({ plantao365: '>=2.0.0' });
      const res = await call('POST', '/plugins/inspect', manager, { archive });
      expect(await res.json()).toMatchObject({
        review: { app: { compatible: false }, compatible: false },
      });
      const refused = await install(archive, ['schedule:read']);
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ error: 'incompatible_app' });
      expect(await sql`select id from plugins`).toHaveLength(0);
    });

    it('grava a escolha do MCP feita na revisão e a devolve na próxima', async () => {
      const review = async () =>
        (await call('POST', '/plugins/inspect', manager, { archive: pkg() })).json();
      expect(await review()).toMatchObject({ review: { mcpEnabled: true }, mcpServer: false });
      const res = await call('POST', '/plugins', manager, {
        archive: pkg(),
        acceptRisk: true,
        mcpEnabled: false,
      });
      expect(res.status).toBe(201);
      expect(await review()).toMatchObject({ review: { mcpEnabled: false } });
      expect((await install(pkg())).status).toBe(201);
      expect(await review()).toMatchObject({ review: { mcpEnabled: false } });
      await call('DELETE', '/plugins/acesso', manager);
    });

    it('grava as ferramentas desmarcadas e aponta na revisão as novas da atualização', async () => {
      const permission = { resource: 'item', action: 'view' };
      const withTools = (version: string, names: string[]) =>
        pkg(
          {
            permissions: [{ ...permission, label: 'Ver', description: 'Ver.' }],
            mcpTools: names.map((name) => ({
              name,
              description: 'Consulta.',
              path: `/${name}`,
              permission,
            })),
          },
          version,
        );
      const send = (mcpDisabledTools: string[]) =>
        call('POST', '/plugins', manager, {
          archive: withTools('1.0.0', ['a']),
          acceptRisk: true,
          mcpDisabledTools,
        });

      expect((await send(['outro_a'])).status).toBe(400);
      expect((await send(['acesso_a'])).status).toBe(201);
      const res = await call('POST', '/plugins/inspect', manager, {
        archive: withTools('1.1.0', ['a', 'b']),
      });
      expect(await res.json()).toMatchObject({
        review: {
          mcpTools: [
            { name: 'acesso_a', enabled: false, isNew: false },
            { name: 'acesso_b', enabled: true, isNew: true },
          ],
        },
      });
      await call('DELETE', '/plugins/acesso', manager);
    });

    it('ferramenta de alteração nasce desligada e só fica ligada enquanto o plugin a declara', async () => {
      const permission = { resource: 'item', action: 'edit' };
      const withTools = (version: string, names: string[]) =>
        pkg(
          {
            permissions: [{ ...permission, label: 'Editar', description: 'Editar.' }],
            mcpWriteTools: names.map((name) => ({
              name,
              description: 'Alteração.',
              method: 'POST',
              path: `/${name}`,
              permission,
            })),
          },
          version,
        );
      const send = (version: string, names: string[], mcpWriteTools?: string[]) =>
        call('POST', '/plugins', manager, {
          archive: withTools(version, names),
          acceptRisk: true,
          ...(mcpWriteTools && { mcpWriteTools }),
        });
      const tools = async () => {
        const res = await call('GET', '/plugins/acesso', manager);
        const { plugin } = (await res.json()) as {
          plugin: { mcpWriteTools: { name: string; enabled: boolean }[] };
        };
        return plugin.mcpWriteTools.map((tool) => [tool.name, tool.enabled]);
      };

      expect((await send('1.0.0', ['a'])).status).toBe(201);
      expect(await tools()).toEqual([['acesso_a', false]]);
      expect((await send('1.0.0', ['a'], ['outro_a'])).status).toBe(400);
      const choose = (writeTools: string[]) =>
        call('PUT', '/plugins/acesso/mcp', manager, { enabled: true, writeTools });
      expect((await choose(['outro_a'])).status).toBe(400);
      expect((await choose(['acesso_a'])).status).toBe(200);

      const res = await call('POST', '/plugins/inspect', manager, {
        archive: withTools('1.1.0', ['a', 'b']),
      });
      expect(await res.json()).toMatchObject({
        mcpWrite: false,
        review: {
          mcpWriteTools: [
            { name: 'acesso_a', enabled: true, isNew: false },
            { name: 'acesso_b', enabled: false, isNew: true },
          ],
        },
      });
      // Atualização sem escolha (loja, CLI): mantém a ligada, e a nova fica desligada.
      expect((await send('1.1.0', ['a', 'b'])).status).toBe(201);
      expect(await tools()).toEqual([
        ['acesso_a', true],
        ['acesso_b', false],
      ]);
      await send('1.2.0', ['b']);
      await send('1.3.0', ['a', 'b']);
      expect(await tools()).toEqual([
        ['acesso_a', false],
        ['acesso_b', false],
      ]);
      await call('DELETE', '/plugins/acesso', manager);
    });

    it('recusa autorizar acesso que o plugin não pede', async () => {
      const res = await install(pkg({ requires: [] }), ['schedule:read']);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'invalid_grants' });
      expect((await install(pkg(), ['users:delete'])).status).toBe(400);
    });

    it('o plugin só recebe no ctx.core o que o administrador autorizou', async () => {
      expect((await install(pkg(), ['schedule:read'])).status).toBe(201);
      await call('POST', '/plugins/acesso/enable', manager);
      expect(await core()).toEqual({ granted: ['schedule:read'], schedule: true, members: false });

      const { plugin } = (await (await call('GET', '/plugins/acesso', manager)).json()) as {
        plugin: { requires: { scope: string; granted: boolean }[] };
      };
      expect(plugin.requires.map((r) => [r.scope, r.granted])).toEqual([
        ['schedule:read', true],
        ['members:read', false],
      ]);
    });

    it('lista os plugins por acesso ao core, para a tela de permissões', async () => {
      const res = await call('GET', '/plugins/core-access', manager);
      expect(res.status).toBe(200);
      const { access } = (await res.json()) as {
        access: { scope: string; plugins: { id: string; granted: boolean }[] }[];
      };
      expect(access.find((a) => a.scope === 'schedule:read')?.plugins).toEqual([
        expect.objectContaining({ id: 'acesso', granted: true }),
      ]);
      expect(access.find((a) => a.scope === 'members:read')?.plugins).toEqual([
        expect.objectContaining({ id: 'acesso', granted: false }),
      ]);
      expect((await call('GET', '/plugins/core-access', member)).status).toBe(403);
    });

    it('atualizar sem lista mantém o autorizado; com lista troca e reativa o plugin', async () => {
      expect((await install(pkg(undefined, '1.1.0'))).status).toBe(201);
      expect(await core()).toMatchObject({ granted: ['schedule:read'] });

      expect((await install(pkg(undefined, '1.1.0'), ['members:read'])).status).toBe(201);
      expect(await core()).toEqual({ granted: ['members:read'], schedule: false, members: true });
    });

    it('versão nova que deixa de pedir o acesso o revoga', async () => {
      const lean = pkg(
        { requires: [{ scope: 'members:read', reason: 'Listar a equipe.' }] },
        '1.2.0',
      );
      expect((await install(lean)).status).toBe(201);
      const rows = await sql`select scope from plugin_core_grants where plugin_id = 'acesso'`;
      expect(rows.map((r) => r.scope)).toEqual(['members:read']);
      expect((await install(pkg({ requires: [] }, '1.2.1'), [])).status).toBe(201);
      expect(
        await sql`select scope from plugin_core_grants where plugin_id = 'acesso'`,
      ).toHaveLength(0);
    });

    it('autoriza depois, só o pedido, e reativa o plugin habilitado ou com falha', async () => {
      await install(pkg(undefined, '1.2.2'), ['schedule:read']);
      await call('POST', '/plugins/acesso/enable', manager);
      const grant = (scopes: string[], user = manager) =>
        call('POST', '/plugins/acesso/grants', user, { scopes });

      expect((await grant(['members:read'], member)).status).toBe(403);
      expect(await (await grant(['users:delete'])).json()).toMatchObject({
        error: 'invalid_grants',
      });
      expect((await grant(['members:read'])).status).toBe(200);
      expect(await core()).toMatchObject({ schedule: true, members: true });

      await sql`update plugins set status = 'failed', error = 'sem acesso' where id = 'acesso'`;
      expect((await grant(['members:read'])).status).toBe(200);
      expect(await registry.get('acesso')).toMatchObject({ status: 'enabled', error: null });
    });

    it('desinstalar apaga as autorizações', async () => {
      await install(pkg(undefined, '1.3.0'), ['schedule:read']);
      expect((await call('DELETE', '/plugins/acesso', manager)).status).toBe(200);
      expect(await sql`select 1 from plugin_core_grants`).toHaveLength(0);
    });
  },
);
