import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import { createApp } from './app.js';
import type { AuthOptions } from './auth/index.js';
import { createLogger } from './logger.js';
import { ADMIN_ROLE_ID } from './permissions/index.js';
import { csrfHeaders, DEFAULT_TEAM_ID, loginAs, type TestUser } from './test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from './test-utils.js';

/** Gestor só da equipe A tenta alcançar registros da equipe B. */
describe.skipIf(!TEST_DATABASE_URL)('isolamento por equipe ativa', () => {
  let t: TestDb;
  let app: Hono;
  let manager: TestUser; // vínculo só na equipe A (padrão), sem papel global
  let outsider: TestUser; // vínculo só na equipe B
  let teamB: string;

  beforeEach(async () => {
    t = await createTestDb();
    const authOptions: AuthOptions = {
      appBaseUrl: 'http://localhost:5173',
      cookieSecure: false,
      sessionTtlSeconds: 3600,
      oidc: {},
    };
    app = createApp({ logger: createLogger({ level: 'silent' }), db: t.sql, authOptions });
    manager = await loginAs(t.sql, { email: 'gestor-a@x.com', role: 'manager' });
    outsider = await loginAs(t.sql, { email: 'membro-b@x.com' });
    const [team] = await t.sql<{ id: string }[]>`
      insert into teams (name) values ('Zulu') returning id`;
    teamB = team!.id;
    await t.sql`update team_members set team_id = ${teamB} where user_id = ${outsider.id}`;
  });
  afterEach(async () => {
    await t.drop();
  });

  const call = (method: string, url: string, body?: unknown, team = DEFAULT_TEAM_ID) =>
    app.request(url, {
      method,
      headers: {
        cookie: manager.cookie,
        'content-type': 'application/json',
        'x-team-id': team,
        ...csrfHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const count = async (table: string, id: string) =>
    (await t.sql`select 1 from ${t.sql(table)} where id = ${id}`).length;

  it('pré-condição: o gestor não alcança a equipe B', async () => {
    expect((await call('GET', '/api/balance', undefined, teamB)).status).toBe(403);
  });

  describe('ajustes de saldo', () => {
    let id: string;
    beforeEach(async () => {
      const [row] = await t.sql<{ id: string }[]>`
        insert into hour_adjustments (user_id, date, hours, reason, created_by)
        values (${outsider.id}, '2026-11-10', 4, 'segredo B', ${outsider.id}) returning id`;
      id = row!.id;
    });

    it('listagem não traz ajuste de outra equipe', async () => {
      const res = await call('GET', '/api/balance/adjustments?year=2026');
      expect((await res.json()).items).toEqual([]);
    });

    it('listagem por userId não traz ajuste de outra equipe', async () => {
      const res = await call('GET', `/api/balance/adjustments?year=2026&userId=${outsider.id}`);
      expect((await res.json()).items).toEqual([]);
    });

    it('leitura por id responde 404', async () => {
      expect((await call('GET', `/api/balance/adjustments/${id}`)).status).toBe(404);
    });

    it('exclusão por id responde 404 e mantém o registro', async () => {
      const res = await call('DELETE', `/api/balance/adjustments/${id}`);
      expect([res.status, await count('hour_adjustments', id)]).toEqual([404, 1]);
    });

    it('controle: criação para usuário de outra equipe responde 404', async () => {
      const res = await call('POST', '/api/balance/adjustments', {
        userId: outsider.id,
        date: '2026-11-11',
        hours: 1,
        reason: 'x',
      });
      expect(res.status).toBe(404);
    });
  });

  const period = { startDate: '2026-12-01', endDate: '2026-12-05' };

  describe.each([
    ['exceção de membro da equipe B', false],
    ['férias coletivas da equipe B', true],
  ])('%s', (_label, collective) => {
    let id: string;
    beforeEach(async () => {
      const [row] = await t.sql<{ id: string }[]>`
        insert into unavailabilities
          (user_id, kind, start_date, end_date, note, created_by, team_id)
        values (${collective ? null : outsider.id},
          ${collective ? 'collective_vacation' : 'vacation'},
          ${period.startDate}, ${period.endDate}, 'segredo B', ${outsider.id},
          ${collective ? teamB : null})
        returning id`;
      id = row!.id;
    });

    it('controle: listagem não traz o registro', async () => {
      const res = await call('GET', '/api/unavailabilities');
      expect((await res.json()).items).toEqual([]);
    });

    it('listagem por userId não traz o registro', async () => {
      const res = await call('GET', `/api/unavailabilities?userId=${outsider.id}`);
      expect((await res.json()).items).toEqual([]);
    });

    it('alteração responde 404 e não muda o registro', async () => {
      const res = await call('PATCH', `/api/unavailabilities/${id}`, { note: 'invadido' });
      const [row] = await t.sql`select note from unavailabilities where id = ${id}`;
      expect([res.status, row!['note']]).toEqual([404, 'segredo B']);
    });

    it('exclusão responde 404 e mantém o registro', async () => {
      const res = await call('DELETE', `/api/unavailabilities/${id}`);
      expect([res.status, await count('unavailabilities', id)]).toEqual([404, 1]);
    });
  });

  describe('criação de exceção para usuário de outra equipe', () => {
    afterEach(async () => {
      const rows = await t.sql`select 1 from unavailabilities`;
      expect(rows).toHaveLength(0);
    });

    it('exceção individual responde 404', async () => {
      const res = await call('POST', '/api/unavailabilities', {
        kind: 'vacation',
        userId: outsider.id,
        ...period,
      });
      expect(res.status).toBe(404);
    });

    it('coletiva com userIds responde 404', async () => {
      const res = await call('POST', '/api/unavailabilities', {
        kind: 'collective_vacation',
        userIds: [outsider.id],
        ...period,
      });
      expect(res.status).toBe(404);
    });
  });

  describe('exceções de horário', () => {
    const date = '2026-12-24';
    beforeEach(async () => {
      await t.sql`insert into shift_exceptions (team_id, date, start_hour, end_hour, note)
        values (${teamB}, ${date}, 8, 12, 'segredo B')`;
    });
    const ofB = async () =>
      (await t.sql`select note from shift_exceptions where team_id = ${teamB}`).map(
        (r) => r['note'],
      );

    it('listagem não traz a da equipe B', async () => {
      expect(await (await call('GET', '/api/shift-exceptions')).json()).toEqual([]);
      const range = `/api/shift-exceptions?from=${date}&to=${date}`;
      expect(await (await call('GET', range)).json()).toEqual([]);
    });

    it('exclusão responde 404 e mantém a da equipe B', async () => {
      const res = await call('DELETE', `/api/shift-exceptions/${date}`);
      expect([res.status, await ofB()]).toEqual([404, ['segredo B']]);
    });

    it('gravação na mesma data afeta só a equipe A', async () => {
      const res = await call('PUT', `/api/shift-exceptions/${date}`, {
        startHour: 9,
        endHour: 10,
        note: 'da A',
      });
      expect([res.status, await ofB()]).toEqual([200, ['segredo B']]);
    });
  });

  describe('continua ao alcance', () => {
    const insert = async (userId: string | null) => {
      const [row] = await t.sql<{ id: string }[]>`
        insert into unavailabilities (user_id, kind, start_date, end_date, created_by)
        values (${userId}, ${userId ? 'vacation' : 'collective_vacation'},
          ${period.startDate}, ${period.endDate}, ${manager.id})
        returning id`;
      return row!.id;
    };

    it('férias coletivas legadas, sem equipe', async () => {
      const id = await insert(null);
      expect((await call('DELETE', `/api/unavailabilities/${id}`)).status).toBe(204);
    });

    it('a própria exceção, mesmo sem vínculo com a equipe ativa', async () => {
      await t.sql`update users set role_id = ${ADMIN_ROLE_ID} where id = ${manager.id}`;
      await t.sql`delete from team_members where user_id = ${manager.id}`;
      const id = await insert(manager.id);
      const res = await call('PATCH', `/api/unavailabilities/${id}`, { note: 'ok' }, teamB);
      expect(res.status).toBe(200);
      const created = await call(
        'POST',
        '/api/unavailabilities',
        { kind: 'time_off', ...period },
        teamB,
      );
      expect(created.status).toBe(201);
    });
  });
});
