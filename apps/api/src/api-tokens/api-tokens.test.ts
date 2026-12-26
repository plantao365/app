import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createLogger } from '../logger.js';
import { ADMIN_ROLE_ID, MANAGER_ROLE_ID } from '../permissions/index.js';
import { csrfHeaders, loginAs, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';

describe.skipIf(!TEST_DATABASE_URL)('tokens de API', () => {
  let t: TestDb;
  let app: ReturnType<typeof createApp>;
  let admin: TestUser;
  let manager: TestUser;

  beforeAll(async () => {
    t = await createTestDb();
    app = createApp({
      logger: createLogger({ level: 'silent' }),
      db: t.sql,
      authOptions: {
        appBaseUrl: 'http://localhost:5173',
        cookieSecure: false,
        sessionTtlSeconds: 3600,
        oidc: {},
      },
    });
    admin = await loginAs(t.sql, { email: 'admin@x.com' });
    await t.sql`update users set role_id = ${ADMIN_ROLE_ID} where id = ${admin.id}`;
    manager = await loginAs(t.sql, { email: 'gestor@x.com', role: 'manager' });
  });
  afterAll(async () => {
    await t.drop();
  });

  const call = (method: string, path: string, auth: Record<string, string>, body?: unknown) =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json', ...csrfHeaders, ...auth },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  const create = async (roleId: string) => {
    const res = await call(
      'POST',
      '/api/api-tokens',
      { cookie: admin.cookie },
      {
        name: 'terraform',
        roleId,
      },
    );
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string; token: string };
  };
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  it('autentica com as permissões do papel, fora das listas de pessoas, até ser revogado', async () => {
    const { id, token } = await create(MANAGER_ROLE_ID);

    const users = await call('GET', '/api/users', bearer(token));
    expect(users.status).toBe(200);
    expect(JSON.stringify(await users.json())).not.toContain('terraform');
    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(403);

    expect((await call('DELETE', `/api/api-tokens/${id}`, { cookie: admin.cookie })).status).toBe(
      204,
    );
    expect((await call('GET', '/api/users', bearer(token))).status).toBe(401);
  });

  it('só quem tem a permissão cria token', async () => {
    const res = await call(
      'POST',
      '/api/api-tokens',
      { cookie: manager.cookie },
      {
        name: 'x',
        roleId: MANAGER_ROLE_ID,
      },
    );
    expect(res.status).toBe(403);
  });

  it('recusa token inválido mesmo com cookie de sessão válido', async () => {
    const res = await call('GET', '/api/users', { ...bearer('p365_nada'), cookie: admin.cookie });
    expect(res.status).toBe(401);
  });
});
