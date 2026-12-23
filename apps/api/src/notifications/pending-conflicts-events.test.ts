import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSession, loadSessionUser } from '../auth/sessions.js';
import type { Sql } from '../db.js';
import { memberRoleId } from '../permissions/index.js';
import { respondInvitation } from '../teams/service.js';
import { DEFAULT_TEAM_ID } from '../test-app.js';
import { createTestDb, drainEvents, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';

const BASE = 'https://plantao.example';

describe.skipIf(!TEST_DATABASE_URL)('conflitos pendentes no aceite do convite (PostgreSQL)', () => {
  let t: TestDb;
  let sql: Sql;

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
  });
  afterAll(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await sql`delete from email_outbox`;
    await sql`delete from domain_events`;
    await sql`delete from schedules`;
    await sql`delete from unavailabilities`;
    await sql`delete from users`;
  });

  async function user(name: string, role: 'manager' | 'member', status = 'accepted') {
    const [r] = await sql<{ id: string }[]>`
      insert into users (name, email)
      values (${name}, ${`${name.toLowerCase()}@example.com`}) returning id`;
    await sql`insert into team_members (team_id, user_id, role_id, status)
      values (${DEFAULT_TEAM_ID}, ${r!.id}, ${memberRoleId(role)}, ${status})`;
    return r!.id;
  }

  /** Escala com um plantão de dia útil 18h–08h (14h), igual à configuração padrão. */
  async function shiftOn(userId: string, status: 'draft' | 'published') {
    const date = '2099-12-01';
    const [schedule] = await sql<{ id: string }[]>`
      insert into schedules (start_date, end_date, status, created_by, team_id)
      values (${date}, ${date}, ${status}, ${userId}, ${DEFAULT_TEAM_ID}) returning id`;
    await sql`insert into shifts (schedule_id, date, day_type, hours, starts_at, ends_at, user_id)
      values (${schedule!.id}, ${date}, 'weekday', 14, ${`${date}T21:00:00Z`},
        '2099-12-02T11:00:00Z', ${userId})`;
    return date;
  }

  const exception = (userId: string, date: string) =>
    sql`insert into unavailabilities (user_id, kind, start_date, end_date, created_by)
      values (${userId}, 'time_off', ${date}, ${date}, ${userId})`;

  async function answer(userId: string, accept: boolean) {
    const session = await loadSessionUser(sql, (await createSession(sql, userId, 60)).token);
    await respondInvitation(sql, session!, DEFAULT_TEAM_ID, accept);
    await drainEvents(sql, { appBaseUrl: BASE });
    return sql<{ to_address: string; subject: string; text: string }[]>`
      select to_address, subject, text from email_outbox`;
  }

  it('gestor que aceita recebe as datas em conflito, sem o tipo da exceção', async () => {
    const ana = await user('Ana', 'member');
    const gui = await user('Gui', 'manager', 'pending');
    await exception(ana, await shiftOn(ana, 'published'));

    const mails = await answer(gui, true);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to_address).toBe('gui@example.com');
    expect(mails[0]!.subject).toContain('conflitos pendentes');
    expect(mails[0]!.text).toContain('1 de dezembro de 2099');
    expect(mails[0]!.text).toContain(`${BASE}/schedule-admin`);
    expect(mails[0]!.text).not.toContain('folga');
  });

  it.each([
    { caso: 'sem conflito', role: 'manager', status: 'published', conflict: false, accept: true },
    { caso: 'escala em rascunho', role: 'manager', status: 'draft', conflict: true, accept: true },
    { caso: 'membro comum', role: 'member', status: 'published', conflict: true, accept: true },
    {
      caso: 'convite recusado',
      role: 'manager',
      status: 'published',
      conflict: true,
      accept: false,
    },
  ] as const)('não envia: $caso', async ({ role, status, conflict, accept }) => {
    const ana = await user('Ana', 'member');
    const gui = await user('Gui', role, 'pending');
    const date = await shiftOn(ana, status);
    if (conflict) await exception(ana, date);

    expect(await answer(gui, accept)).toHaveLength(0);
  });
});
