import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashToken } from '../auth/index.js';
import { createLogger } from '../logger.js';
import { ADMIN_ROLE_ID, MEMBER_ROLE_ID } from '../permissions/index.js';
import { csrfHeaders, loginAs, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';

const TEAM_A = '00000000-0000-0000-0000-000000000001';

describe.skipIf(!TEST_DATABASE_URL)('tokens de API', () => {
  let t: TestDb;
  let app: ReturnType<typeof createApp>;
  let admin: TestUser;
  let member: TestUser;
  let teamB: string;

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
    member = await loginAs(t.sql, { email: 'membro@x.com' });
    const [team] = await t.sql<{ id: string }[]>`
      insert into teams (name) values ('Zeta') returning id`;
    teamB = team!.id;
    await t.sql`insert into role_permissions (role_id, permission_key)
      values (${MEMBER_ROLE_ID}, 'api-token:view'), (${MEMBER_ROLE_ID}, 'api-token:create'),
        (${MEMBER_ROLE_ID}, 'api-token:edit') on conflict do nothing`;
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
  const input = (permissions: string[], teamIds = [TEAM_A]) => ({
    name: 'ci',
    teamIds,
    permissions,
    expiresInDays: 30,
  });
  const create = async (user: TestUser, permissions: string[]) => {
    const res = await call('POST', '/api/api-tokens', { cookie: user.cookie }, input(permissions));
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string; token: string };
  };
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const remove = (user: TestUser, id: string) =>
    call('DELETE', `/api/api-tokens/${id}`, { cookie: user.cookie });

  it('age como o dono, só com as permissões e equipes escolhidas, até ser revogado', async () => {
    const { id, token } = await create(admin, ['member:view']);

    expect((await call('GET', '/api/users', bearer(token))).status).toBe(200);
    // O dono é Admin, mas o token não pede `role:view`.
    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(403);
    const other = { ...bearer(token), 'x-team-id': teamB };
    expect((await call('GET', '/api/users', other)).status).toBe(403);

    expect((await remove(admin, id)).status).toBe(204);
    expect((await call('GET', '/api/users', bearer(token))).status).toBe(401);
    // Revogar token pessoal não mexe no dono.
    expect((await call('GET', '/api/roles', { cookie: admin.cookie })).status).toBe(200);
  });

  it('não concede o que o criador não tem, nem permissões de token', async () => {
    const post = (permissions: string[]) =>
      call('POST', '/api/api-tokens', { cookie: member.cookie }, input(permissions));
    expect((await post(['member:create'])).status).toBe(403);
    expect((await post(['api-token:create'])).status).toBe(403);
    expect((await post(['schedule:view'])).status).toBe(201);
  });

  it('perde o acesso que o dono perder', async () => {
    const { token } = await create(admin, ['role:view']);
    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(200);
    await t.sql`update users set role_id = ${MEMBER_ROLE_ID} where id = ${admin.id}`;
    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(403);
    await t.sql`update users set role_id = ${ADMIN_ROLE_ID} where id = ${admin.id}`;
  });

  it('só o dono edita; quem não revoga alheios vê só os próprios', async () => {
    const { id } = await create(admin, ['member:view']);
    const patch = (user: TestUser) =>
      call('PATCH', `/api/api-tokens/${id}`, { cookie: user.cookie }, input(['schedule:view']));
    expect((await patch(member)).status).toBe(404);
    expect((await patch(admin)).status).toBe(200);
    expect((await remove(member, id)).status).toBe(404);
    const list = await call('GET', '/api/api-tokens', { cookie: member.cookie });
    const mine = (await list.json()) as { ownerId: string }[];
    expect(mine.every((x) => x.ownerId === member.id)).toBe(true);
  });

  it('token não cria token', async () => {
    const { token } = await create(admin, ['member:view']);
    const res = await call('POST', '/api/api-tokens', bearer(token), input(['member:view']));
    expect(res.status).toBe(403);
  });

  it('token antigo, por papel, segue válido e não é editável', async () => {
    const [user] = await t.sql<{ id: string }[]>`
      insert into users (email, name, role_id, active, participates_in_rotation,
        reminders_enabled, is_master, is_service)
      values ('token-x@plantao365.invalid', 'antigo', ${ADMIN_ROLE_ID}, true, false, false,
        true, true)
      returning id`;
    const token = 'p365_antigo';
    const [row] = await t.sql<{ id: string }[]>`
      insert into api_tokens (user_id, name, token_hash, created_by)
      values (${user!.id}, 'antigo', ${hashToken(token)}, ${admin.id}) returning id`;

    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(200);
    const patch = await call(
      'PATCH',
      `/api/api-tokens/${row!.id}`,
      { cookie: admin.cookie },
      input(['member:view']),
    );
    expect(patch.status).toBe(409);
    await remove(admin, row!.id);
    expect((await call('GET', '/api/roles', bearer(token))).status).toBe(401);
  });

  it('recusa token inválido mesmo com cookie de sessão válido', async () => {
    const res = await call('GET', '/api/users', { ...bearer('p365_nada'), cookie: admin.cookie });
    expect(res.status).toBe(401);
  });
});
