import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db.js';
import { createSchedulesRouter } from '../schedules/router.js';
import {
  buildTestApp,
  csrfHeaders,
  loginAs,
  setGenerationWindow,
  type TestUser,
} from '../test-app.js';
import { ADMIN_ROLE_ID } from '../permissions/index.js';
import { createTestDb, type TestDb } from '../test-utils.js';
import { createParametersRouter } from './router.js';

describe.skipIf(!process.env['TEST_DATABASE_URL'])('parameters (PostgreSQL)', () => {
  let t: TestDb;
  let sql: Sql;
  let app: ReturnType<typeof buildTestApp>;
  let manager: TestUser;
  let member: TestUser;

  const call = (method: string, path: string, user: TestUser, body?: unknown) =>
    app.request(path, {
      method,
      headers: {
        cookie: user.cookie,
        ...(method === 'GET' ? {} : csrfHeaders),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
    app = buildTestApp(sql, (a) => {
      a.route('/', createParametersRouter({ db: sql }));
      a.route('/', createSchedulesRouter({ db: sql, now: () => new Date('2027-06-01T12:00:00Z') }));
    });
    manager = await loginAs(sql, { email: 'g@x.com', role: 'manager' });
    member = await loginAs(sql, { email: 'm@x.com' });
    await loginAs(sql, { email: 'o@x.com' });
  });

  afterAll(async () => {
    await t.drop();
  });

  it('começa permitindo dias seguidos (padrão); só quem tem parameter:view lê', async () => {
    expect((await call('GET', '/parameters', member)).status).toBe(403);
    const res = await call('GET', '/parameters', manager);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      allowConsecutiveShifts: true,
      includePendingMembers: false,
      generationWindowDays: 30,
    });
  });

  it('só gestor altera, valida e audita', async () => {
    const off = { allowConsecutiveShifts: false };
    expect((await call('PUT', '/parameters', member, off)).status).toBe(403);
    expect(
      (await call('PUT', '/parameters', manager, { allowConsecutiveShifts: 'x' })).status,
    ).toBe(400);
    expect((await call('PUT', '/parameters', manager, { ...off, extra: 1 })).status).toBe(400);
    expect((await call('PUT', '/parameters', manager, off)).status).toBe(200);
    expect(await (await call('GET', '/parameters', manager)).json()).toEqual({
      ...off,
      includePendingMembers: false,
      generationWindowDays: 30,
    });
    expect((await call('PUT', '/parameters', manager, {})).status).toBe(400);
    const audits = await sql<{ action: string; before: unknown; after: unknown }[]>`
      select action, before, after from audit_log where entity_type = 'parameters'`;
    expect(audits).toEqual([
      {
        action: 'parameters.update',
        before: {
          allowConsecutiveShifts: true,
          includePendingMembers: false,
          generationWindowDays: 30,
        },
        after: { ...off, includePendingMembers: false, generationWindowDays: 30 },
      },
    ]);
  });

  it('janela de geração: 1 a 365 dias inteiros, só gestor altera, audita', async () => {
    expect((await call('PUT', '/parameters', member, { generationWindowDays: 60 })).status).toBe(
      403,
    );
    for (const bad of [0, 366, 1.5, '30', null]) {
      expect(
        (await call('PUT', '/parameters', manager, { generationWindowDays: bad })).status,
      ).toBe(400);
    }
    for (const ok of [1, 365]) {
      const res = await call('PUT', '/parameters', manager, { generationWindowDays: ok });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { generationWindowDays: number }).generationWindowDays).toBe(
        ok,
      );
    }
    const [row] = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where action = 'parameters.update'`;
    expect(row!.n).toBeGreaterThanOrEqual(2);
    await call('PUT', '/parameters', manager, { generationWindowDays: 30 });
  });

  it('retenção da auditoria: padrão 90, só Admin gerencia (instância), 1 a 365, audita', async () => {
    const admin = await loginAs(sql, { email: 'adm9@x.com' });
    await sql`update users set role_id = ${ADMIN_ROLE_ID} where id = ${admin.id}`;

    // Instância: gestor e membro não leem nem alteram a retenção global da auditoria.
    expect((await call('GET', '/parameters/audit-retention', manager)).status).toBe(403);
    expect((await call('GET', '/parameters/audit-retention', member)).status).toBe(403);
    expect((await call('PUT', '/parameters/audit-retention', manager, { days: 30 })).status).toBe(
      403,
    );

    expect(await (await call('GET', '/parameters/audit-retention', admin)).json()).toEqual({
      days: 90,
    });
    for (const days of [0, 366, 1.5, '30', null]) {
      expect((await call('PUT', '/parameters/audit-retention', admin, { days })).status).toBe(400);
    }
    expect((await call('PUT', '/parameters/audit-retention', admin, { days: 1 })).status).toBe(200);
    expect((await call('PUT', '/parameters/audit-retention', admin, { days: 365 })).status).toBe(
      200,
    );
    expect((await call('PUT', '/parameters/audit-retention', admin, { days: 30 })).status).toBe(
      200,
    );
    expect(await (await call('GET', '/parameters/audit-retention', admin)).json()).toEqual({
      days: 30,
    });
    const [last] = await sql<{ before: unknown; after: unknown }[]>`
      select before, after from audit_log
      where action = 'parameters.audit_retention.update' order by id desc limit 1`;
    expect(last).toEqual({ before: { days: 365 }, after: { days: 30 } });
  });

  it('a geração respeita o parâmetro: sem repetir a mesma pessoa em dias seguidos', async () => {
    await call('PUT', '/parameters', manager, { allowConsecutiveShifts: false });
    const res = await call('POST', '/schedules/generate', manager, {
      from: '2027-06-07',
      to: '2027-06-20',
    });
    expect(res.status).toBe(201);
    const { shifts, preferenceViolations } = (await res.json()) as {
      shifts: Array<{ userId: string | null }>;
      preferenceViolations: unknown[];
    };
    expect(preferenceViolations).toEqual([]);
    for (let i = 1; i < shifts.length; i++) {
      expect(shifts[i]!.userId).not.toBe(shifts[i - 1]!.userId);
    }
  });

  it('MCP: só com mcp:edit; salva por campo e audita', async () => {
    expect((await call('GET', '/parameters/mcp', manager)).status).toBe(403);
    expect((await call('PUT', '/parameters/mcp', manager, { enabled: true })).status).toBe(403);

    const admin = await loginAs(sql, { email: 'admin@x.com' });
    await sql`update users set role_id = ${ADMIN_ROLE_ID} where id = ${admin.id}`;
    const current = await call('GET', '/parameters/mcp', admin);
    expect(await current.json()).toEqual({ enabled: false, writeEnabled: false });

    expect((await call('PUT', '/parameters/mcp', admin, {})).status).toBe(400);
    const saved = await call('PUT', '/parameters/mcp', admin, { enabled: true });
    expect(await saved.json()).toEqual({ enabled: true, writeEnabled: false });
    const [audit] = await sql`
      select after from audit_log where action = 'parameters.mcp.update'`;
    expect(audit!.after).toEqual({ enabled: true, writeEnabled: false });
  });
});

describe.skipIf(!process.env['TEST_DATABASE_URL'])('parameters na geração, único elegível', () => {
  let t: TestDb;
  let sql: Sql;
  let app: ReturnType<typeof buildTestApp>;
  let manager: TestUser;
  let solo: TestUser;

  const call = (method: string, path: string, body: unknown) =>
    app.request(path, {
      method,
      headers: { cookie: manager.cookie, ...csrfHeaders, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const generate = async (from: string, to: string) => {
    const res = await call('POST', '/schedules/generate', { from, to });
    expect(res.status).toBe(201);
    return (await res.json()) as {
      shifts: Array<{ userId: string | null }>;
      preferenceViolations: Array<{ userId: string; kind: string }>;
    };
  };

  beforeAll(async () => {
    t = await createTestDb();
    sql = t.sql;
    await setGenerationWindow(sql, 365);
    app = buildTestApp(sql, (a) => {
      a.route('/', createParametersRouter({ db: sql }));
      a.route('/', createSchedulesRouter({ db: sql, now: () => new Date('2027-06-01T12:00:00Z') }));
    });
    manager = await loginAs(sql, { email: 'g@x.com', role: 'manager' });
    solo = await loginAs(sql, { email: 'solo@x.com' });
    await sql`update team_members set participates_in_rotation = false where user_id = ${manager.id}`;
  });

  afterAll(async () => {
    await t.drop();
  });

  it('permitido (padrão): o único elegível assume dias seguidos sem violação', async () => {
    const { shifts, preferenceViolations } = await generate('2027-07-05', '2027-07-07');
    expect(shifts.map((s) => s.userId)).toEqual([solo.id, solo.id, solo.id]);
    expect(preferenceViolations).toEqual([]);
  });

  it('não permitido: sem alternativa atribui mesmo assim e reporta consecutive_day', async () => {
    await call('PUT', '/parameters', { allowConsecutiveShifts: false });
    const { shifts, preferenceViolations } = await generate('2027-08-02', '2027-08-04');
    expect(shifts.map((s) => s.userId)).toEqual([solo.id, solo.id, solo.id]);
    expect(preferenceViolations).toHaveLength(2);
    for (const v of preferenceViolations) {
      expect(v).toMatchObject({ userId: solo.id, kind: 'consecutive_day' });
    }
  });
});

describe.skipIf(!process.env['TEST_DATABASE_URL'])(
  'parameters: convites pendentes na geração',
  () => {
    let t: TestDb;
    let sql: Sql;
    let app: ReturnType<typeof buildTestApp>;
    let manager: TestUser;
    let accepted: TestUser;
    let pending: TestUser;

    const call = (method: string, path: string, body: unknown) =>
      app.request(path, {
        method,
        headers: { cookie: manager.cookie, ...csrfHeaders, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    const generate = async (from: string, to: string) => {
      const res = await call('POST', '/schedules/generate', { from, to });
      expect(res.status).toBe(201);
      const { shifts } = (await res.json()) as { shifts: Array<{ userId: string | null }> };
      return new Set(shifts.map((s) => s.userId));
    };

    beforeAll(async () => {
      t = await createTestDb();
      sql = t.sql;
      await setGenerationWindow(sql, 365);
      app = buildTestApp(sql, (a) => {
        a.route('/', createParametersRouter({ db: sql }));
        a.route(
          '/',
          createSchedulesRouter({ db: sql, now: () => new Date('2027-06-01T12:00:00Z') }),
        );
      });
      manager = await loginAs(sql, { email: 'g@x.com', role: 'manager' });
      accepted = await loginAs(sql, { email: 'a@x.com' });
      pending = await loginAs(sql, { email: 'p@x.com' });
      const declined = await loginAs(sql, { email: 'd@x.com' });
      await sql`update team_members set participates_in_rotation = false where user_id = ${manager.id}`;
      await sql`update team_members set status = 'pending' where user_id = ${pending.id}`;
      await sql`update team_members set status = 'declined' where user_id = ${declined.id}`;
    });

    afterAll(async () => {
      await t.drop();
    });

    it('não (padrão): só quem aceitou entra na escala', async () => {
      expect(await generate('2027-07-05', '2027-07-18')).toEqual(new Set([accepted.id]));
    });

    it('sim: convites pendentes entram; recusados continuam fora', async () => {
      expect((await call('PUT', '/parameters', { includePendingMembers: true })).status).toBe(200);
      expect(await generate('2027-08-02', '2027-08-15')).toEqual(
        new Set([accepted.id, pending.id]),
      );
    });
  },
);
