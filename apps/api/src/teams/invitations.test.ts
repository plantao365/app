import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db.js';
import { createSession, SESSION_COOKIE } from '../auth/sessions.js';
import { createSchedulesRouter } from '../schedules/index.js';
import { buildTestApp, csrfHeaders, DEFAULT_TEAM_ID, loginAs, TEST_ORIGIN } from '../test-app.js';
import { createTestDb, type TestDb } from '../test-utils.js';
import { createUsersRouter } from '../users/index.js';
import { createTeamsRouter } from './router.js';

// 2027-06-07 é segunda-feira.
const FROM = '2027-06-07';
const TO = '2027-06-13';

describe.skipIf(!process.env['TEST_DATABASE_URL'])('convite para a equipe (PostgreSQL)', () => {
  let t: TestDb;
  let sql: Sql;
  let app: ReturnType<typeof buildTestApp>;

  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: {
        cookie,
        origin: TEST_ORIGIN,
        ...csrfHeaders,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  /** Pré-cadastra uma pessoa sem equipe e devolve o cookie dela. */
  const guest = async (email: string) => {
    const [u] = await sql<{ id: string }[]>`
      insert into users (name, email, role, participates_in_rotation)
      values (${email}, ${email}, 'guest', false) returning id`;
    const { token } = await createSession(sql, u!.id, 3600);
    return { id: u!.id, cookie: `${SESSION_COOKIE}=${token}` };
  };

  const statusOf = async (userId: string) => {
    const [row] = await sql<{ status: string }[]>`
      select status from team_members where team_id = ${DEFAULT_TEAM_ID} and user_id = ${userId}`;
    return row?.status;
  };

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
    app = buildTestApp(sql, (a) => {
      a.route('/', createTeamsRouter({ db: sql }));
      a.route('/', createUsersRouter({ db: sql }));
      a.route('/', createSchedulesRouter({ db: sql, now: () => new Date('2027-06-01T12:00:00Z') }));
    });
  });
  afterAll(async () => {
    await t.drop();
  });

  it('vínculo novo nasce pendente com data de ingresso; só vale depois de aceito', async () => {
    const gestor = await loginAs(sql, { email: 'g1@x.com', role: 'manager' });
    const pessoa = await guest('p1@x.com');

    const invited = await call(
      'PUT',
      `/teams/${DEFAULT_TEAM_ID}/members/${pessoa.id}`,
      gestor.cookie,
      { joinedAt: '2027-07-01' },
    );
    expect(invited.status).toBe(200);
    expect(await invited.json()).toMatchObject({ status: 'pending', joinedAt: '2027-07-01' });

    const list = (await (
      await call('GET', `/teams/${DEFAULT_TEAM_ID}/members`, gestor.cookie)
    ).json()) as { id: string; status: string }[];
    expect(list.find((m) => m.id === pessoa.id)?.status).toBe('pending');

    const mine = (await (await call('GET', '/me/invitations', pessoa.cookie)).json()) as {
      teamId: string;
      joinedAt: string;
    }[];
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ teamId: DEFAULT_TEAM_ID, joinedAt: '2027-07-01' });

    // pendente não vê a equipe como sua nem aparece entre os colegas
    const teams = (await (await call('GET', '/teams', pessoa.cookie)).json()) as { role: string }[];
    expect(teams.every((x) => x.role === 'guest')).toBe(true);
    const colleagues = (await (await call('GET', '/users/colleagues', gestor.cookie)).json()) as {
      id: string;
    }[];
    expect(colleagues.some((c) => c.id === pessoa.id)).toBe(false);

    const accepted = await call('POST', `/me/invitations/${DEFAULT_TEAM_ID}/accept`, pessoa.cookie);
    expect(accepted.status).toBe(200);
    expect(await statusOf(pessoa.id)).toBe('accepted');
    expect(
      ((await (await call('GET', '/me/invitations', pessoa.cookie)).json()) as unknown[]).length,
    ).toBe(0);
    const colleaguesAfter = (await (
      await call('GET', '/users/colleagues', gestor.cookie)
    ).json()) as { id: string }[];
    expect(colleaguesAfter.some((c) => c.id === pessoa.id)).toBe(true);
  });

  it('recusa não pode ser respondida de novo; gestor reenvia e volta a pendente', async () => {
    const gestor = await loginAs(sql, { email: 'g2@x.com', role: 'manager' });
    const pessoa = await guest('p2@x.com');
    await call('PUT', `/teams/${DEFAULT_TEAM_ID}/members/${pessoa.id}`, gestor.cookie, {});

    const resendEarly = await call(
      'POST',
      `/teams/${DEFAULT_TEAM_ID}/members/${pessoa.id}/resend-invitation`,
      gestor.cookie,
    );
    expect(resendEarly.status).toBe(200); // pendente também pode ser reenviado

    expect(
      (await call('POST', `/me/invitations/${DEFAULT_TEAM_ID}/decline`, pessoa.cookie)).status,
    ).toBe(200);
    expect(await statusOf(pessoa.id)).toBe('declined');
    const again = await call('POST', `/me/invitations/${DEFAULT_TEAM_ID}/accept`, pessoa.cookie);
    expect(again.status).toBe(409);

    const resend = await call(
      'POST',
      `/teams/${DEFAULT_TEAM_ID}/members/${pessoa.id}/resend-invitation`,
      gestor.cookie,
    );
    expect(resend.status).toBe(200);
    expect(await resend.json()).toMatchObject({ status: 'pending' });
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from domain_events where type = 'team.member_invited'
        and payload->>'userId' = ${pessoa.id}`;
    expect(n).toBe(3);

    // convite já aceito não é reenviado
    await call('POST', `/me/invitations/${DEFAULT_TEAM_ID}/accept`, pessoa.cookie);
    const afterAccept = await call(
      'POST',
      `/teams/${DEFAULT_TEAM_ID}/members/${pessoa.id}/resend-invitation`,
      gestor.cookie,
    );
    expect(afterAccept.status).toBe(409);
  });

  it('convite de outra equipe não pode ser respondido; sem convite responde 404', async () => {
    const pessoa = await guest('p3@x.com');
    expect(
      (await call('POST', `/me/invitations/${DEFAULT_TEAM_ID}/accept`, pessoa.cookie)).status,
    ).toBe(404);
    expect((await call('POST', '/me/invitations/xxx/accept', pessoa.cookie)).status).toBe(400);
  });

  it('geração de escala ignora pendente/recusado e respeita a data de ingresso', async () => {
    await sql`delete from team_members`;
    await sql`delete from users where email like '%@gen.com'`;
    const gestor = await loginAs(sql, { email: 'g4@gen.com', role: 'manager' });
    await sql`update team_members set participates_in_rotation = false where user_id = ${gestor.id}`;
    const ana = await loginAs(sql, { email: 'ana@gen.com', name: 'Ana' });
    const novo = await loginAs(sql, { email: 'novo@gen.com', name: 'Novo' });
    const pend = await loginAs(sql, { email: 'pend@gen.com', name: 'Pendente' });
    await sql`update team_members set status = 'pending' where user_id = ${pend.id}`;
    // Novo entra na quinta (2027-06-10): não pode receber plantão antes disso.
    await sql`update team_members set joined_at = '2027-06-10' where user_id = ${novo.id}`;

    const res = await app.request('/schedules/generate', {
      method: 'POST',
      headers: {
        ...csrfHeaders,
        'content-type': 'application/json',
        cookie: gestor.cookie,
      },
      body: JSON.stringify({ from: FROM, to: TO }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { shifts: { date: string; userId: string | null }[] };
    expect(body.shifts.some((s) => s.userId === pend.id)).toBe(false);
    const early = body.shifts.filter((s) => s.userId === novo.id && s.date < '2027-06-10');
    expect(early).toEqual([]);
    expect(body.shifts.some((s) => s.userId === ana.id)).toBe(true);
  });
});
