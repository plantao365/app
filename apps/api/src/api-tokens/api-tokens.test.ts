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

  it('edita nome, papel e prazo sem trocar o segredo', async () => {
    const { id, token } = await create(MANAGER_ROLE_ID);
    const patch = (body: unknown, cookie = admin.cookie) =>
      call('PATCH', `/api/api-tokens/${id}`, { cookie }, body);

    const res = await patch({ name: 'ci', roleId: ADMIN_ROLE_ID, expiresInDays: 30 });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as { name: string; roleId: string; expiresAt: string };
    expect(updated).toMatchObject({ name: 'ci', roleId: ADMIN_ROLE_ID });
    expect(updated.expiresAt).toBeTruthy();
    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(200);

    const kept = await patch({ name: 'ci', roleId: ADMIN_ROLE_ID });
    expect(((await kept.json()) as { expiresAt: string }).expiresAt).toBe(updated.expiresAt);
    const never = await patch({ name: 'ci', roleId: ADMIN_ROLE_ID, expiresInDays: null });
    expect(((await never.json()) as { expiresAt: string | null }).expiresAt).toBeNull();

    expect((await patch({ name: 'x', roleId: ADMIN_ROLE_ID }, manager.cookie)).status).toBe(403);
    await call('DELETE', `/api/api-tokens/${id}`, { cookie: admin.cookie });
    expect((await patch({ name: 'x', roleId: ADMIN_ROLE_ID })).status).toBe(404);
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

  it('lista os papéis para o token sem exigir role:view', async () => {
    const list = () => call('GET', '/api/api-tokens/roles', { cookie: manager.cookie });
    expect((await list()).status).toBe(403);

    await t.sql`insert into role_permissions (role_id, permission_key)
      values (${MANAGER_ROLE_ID}, 'api-token:create')`;
    const res = await list();
    expect(res.status).toBe(200);
    const roles = (await res.json()) as { id: string }[];
    expect(roles.find((r) => r.id === MANAGER_ROLE_ID)).toEqual({
      id: MANAGER_ROLE_ID,
      name: expect.any(String),
    });
    expect((await call('GET', '/api/roles', { cookie: manager.cookie })).status).toBe(403);
  });

  it('recusa token inválido mesmo com cookie de sessão válido', async () => {
    const res = await call('GET', '/api/users', { ...bearer('p365_nada'), cookie: admin.cookie });
    expect(res.status).toBe(401);
  });
});
