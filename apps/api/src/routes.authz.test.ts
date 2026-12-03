import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { declaredPermissions, type AuthOptions } from './auth/index.js';
import type { Sql } from './db.js';
import { createLogger } from './logger.js';
import type { CorePermissionKey } from './permissions/index.js';
import { PluginRegistry } from './plugins/index.js';
import { csrfHeaders, DEFAULT_TEAM_ID, loginAs, type TestUser } from './test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from './test-utils.js';

/** As únicas rotas de /api que exigem só sessão. Rota nova declara permissão. */
// Os convites são do próprio usuário: quem ainda não tem equipe aceita precisa responder.
const AUTHENTICATED_ONLY = [
  'GET /api/me',
  'GET /api/me/invitations',
  'GET /api/users/:id/photo',
  'POST /api/me/invitations/:teamId/accept',
  'POST /api/me/invitations/:teamId/decline',
];

/** Middlewares valendo para todo /api: equipe ativa e, do router de escalas, sessão e equipe. */
const BLANKET = 'ALL /api/*';
const BLANKET_COUNT = 3;

const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const buildApp = (sql: Sql) => {
  const logger = createLogger({ level: 'silent' });
  const authOptions: AuthOptions = {
    appBaseUrl: 'http://localhost:5173',
    cookieSecure: false,
    sessionTtlSeconds: 3600,
    oidc: {},
  };
  const plugins = new PluginRegistry({
    sql,
    logger,
    pluginsDir: path.join(tmpdir(), 'p365-routes-plugins'),
  });
  return createApp({ logger, db: sql, authOptions, plugins });
};

interface ApiRoute {
  name: string;
  method: string;
  path: string;
  /** Permissões que a rota aceita; [] = só autenticado; undefined = nada declarado. */
  permissions: CorePermissionKey[] | undefined;
}

/** Rotas de /api registradas no app, com o que cada uma declara. */
function apiRoutes(app: Hono): ApiRoute[] {
  const routes = new Map<string, ApiRoute>();
  for (const { method, path, handler } of app.routes) {
    const name = `${method} ${path}`;
    if (!path.startsWith('/api/') || name === BLANKET) continue;
    // O Hono embrulha o handler de sub-apps com `onError` próprio.
    let target = handler as { __COMPOSED_HANDLER?: unknown };
    while (target.__COMPOSED_HANDLER) target = target.__COMPOSED_HANDLER as typeof target;
    const route = routes.get(name) ?? { name, method, path, permissions: undefined };
    const declared = declaredPermissions(target);
    if (declared) route.permissions = [...(route.permissions ?? []), ...declared];
    routes.set(name, route);
  }
  return [...routes.values()];
}

describe('permissões declaradas pelas rotas de /api', () => {
  // Montar o app não consulta o banco.
  const app = buildApp({} as Sql);
  const routes = apiRoutes(app);

  it('toda rota declara a permissão ou é "só autenticado"', () => {
    expect(routes.length).toBeGreaterThan(50);
    expect(routes.filter((r) => !r.permissions).map((r) => r.name)).toEqual([]);
    expect(
      routes
        .filter((r) => r.permissions?.length === 0)
        .map((r) => r.name)
        .sort(),
    ).toEqual(AUTHENTICATED_ONLY);
  });

  it('não há outro middleware ou rota genérica em /api/* fora da conferência', () => {
    expect(app.routes.filter((r) => `${r.method} ${r.path}` === BLANKET)).toHaveLength(
      BLANKET_COUNT,
    );
  });
});

describe.skipIf(!TEST_DATABASE_URL)('403 por permissão ausente', () => {
  let t: TestDb;
  let app: Hono;
  let user: TestUser;
  let roleId: string;

  beforeAll(async () => {
    t = await createTestDb();
    app = buildApp(t.sql);
    user = await loginAs(t.sql, { email: 'sob-medida@x.com' });
    const [role] = await t.sql<{ id: string }[]>`
      insert into roles (name) values ('Sob medida') returning id`;
    roleId = role!.id;
    await t.sql`update team_members set role_id = ${roleId} where user_id = ${user.id}`;
  });
  afterAll(async () => {
    await t.drop();
  });

  /** O papel passa a ter exatamente as permissões que satisfazem o filtro. */
  const grant = async (keys: readonly string[], mode: 'only' | 'all-but') => {
    await t.sql`delete from role_permissions where role_id = ${roleId}`;
    await t.sql`
      insert into role_permissions (role_id, permission_key)
      select ${roleId}, key from permissions
      where (key = any(${[...keys]}::text[])) = ${mode === 'only'}`;
  };

  const request = (method: string, route: string) => {
    const url = route
      .replace('/teams/:id', `/teams/${DEFAULT_TEAM_ID}`)
      .replace(':pluginId', 'demo')
      .replace(':date', '2030-01-01')
      .replace(/:[A-Za-z]+/g, UNKNOWN)
      .replace('*', 'x');
    return app.request(url, {
      method,
      headers: { cookie: user.cookie, 'content-type': 'application/json', ...csrfHeaders },
      ...(method !== 'GET' && { body: '{}' }),
    });
  };

  /** Rota `ALL` (plugins) é exercitada com leitura e escrita. */
  const cases = () =>
    apiRoutes(app).flatMap((r) =>
      (r.method === 'ALL' ? ['GET', 'POST'] : [r.method]).map((method) => ({ ...r, method })),
    );

  it('com todas as outras permissões, cada rota responde 403', async () => {
    for (const { method, path: route, permissions } of cases()) {
      if (!permissions?.length) continue;
      await grant(permissions, 'all-but');
      const res = await request(method, route);
      expect(res.status, `${method} ${route} sem ${permissions.join(', ')}`).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'forbidden' });
    }
  });

  it('basta uma das permissões declaradas para passar', async () => {
    for (const { method, path: route, permissions } of cases()) {
      for (const key of permissions ?? []) {
        await grant([key], 'only');
        const { status } = await request(method, route);
        expect([401, 403], `${method} ${route} com ${key}`).not.toContain(status);
      }
    }
  });

  it('sem permissão nenhuma, só as rotas "só autenticado" respondem', async () => {
    await grant([], 'only');
    expect((await request('GET', '/api/me')).status).toBe(200);
    expect((await request('GET', '/api/users/:id/photo')).status).toBe(404);
  });
});
