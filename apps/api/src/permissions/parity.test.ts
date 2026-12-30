import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { SESSION_COOKIE, type AuthOptions } from '../auth/index.js';
import { createSession } from '../auth/sessions.js';
import { createLogger } from '../logger.js';
import { PluginRegistry } from '../plugins/index.js';
import { csrfHeaders, DEFAULT_TEAM_ID, loginAs } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { CORE_PERMISSIONS, type CorePermissionKey, type DefaultRole } from './index.js';

const ROLES = ['manager', 'member', 'guest'] as const;
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

/**
 * Uma rota por permissão: quem não é barrado nela precisa ser quem recebe a permissão por
 * padrão. `404` marca as rotas que escondem registro alheio em vez de responder 403.
 */
type Probe = [method: string, path: string, deniedWith?: number, body?: unknown];

describe.skipIf(!TEST_DATABASE_URL)('paridade da matriz com as rotas', () => {
  let t: TestDb;
  let app: Hono;
  const cookies = {} as Record<DefaultRole, string>;
  const ids = { colleague: '', unavailability: '', vacation: '', swap: '' };

  beforeAll(async () => {
    t = await createTestDb();
    const logger = createLogger({ level: 'silent' });
    const authOptions: AuthOptions = {
      appBaseUrl: 'http://localhost:5173',
      cookieSecure: false,
      sessionTtlSeconds: 3600,
      oidc: {},
    };
    const plugins = new PluginRegistry({
      sql: t.sql,
      logger,
      pluginsDir: path.join(tmpdir(), 'p365-parity-plugins'),
    });
    app = createApp({ logger, db: t.sql, authOptions, plugins });

    for (const role of ['manager', 'member'] as const) {
      cookies[role] = (await loginAs(t.sql, { email: `${role}@x.com`, role })).cookie;
    }
    const [guest] = await t.sql<{ id: string }[]>`
      insert into users (email, name) values ('guest@x.com', 'Visita') returning id`;
    const { token } = await createSession(t.sql, guest!.id, 3600);
    cookies.guest = `${SESSION_COOKIE}=${token}`;

    ids.colleague = (await loginAs(t.sql, { email: 'colega@x.com' })).id;
    const [row] = await t.sql<{ id: string }[]>`
      insert into unavailabilities (user_id, kind, start_date, end_date, created_by)
      values (${ids.colleague}, 'time_off', '2030-01-01', '2030-01-01', ${ids.colleague})
      returning id`;
    ids.unavailability = row!.id;
    const [vacation] = await t.sql<{ id: string }[]>`
      insert into unavailabilities (kind, start_date, end_date, created_by, team_id)
      values ('collective_vacation', '2030-02-01', '2030-02-02', ${ids.colleague},
        ${DEFAULT_TEAM_ID})
      returning id`;
    ids.vacation = vacation!.id;
    await t.sql`insert into teams (name) values ('Outra')`;

    // Troca entre outras duas pessoas, aguardando aprovação.
    const other = (await loginAs(t.sql, { email: 'outro@x.com' })).id;
    const [schedule] = await t.sql<{ id: string }[]>`
      insert into schedules (start_date, end_date, status, created_by)
      values ('2030-04-01', '2030-04-30', 'published', ${ids.colleague}) returning id`;
    const [shift] = await t.sql<{ id: string }[]>`
      insert into shifts (schedule_id, date, day_type, hours, user_id)
      values (${schedule!.id}, '2030-04-01', 'weekday', 14, ${ids.colleague}) returning id`;
    const [swap] = await t.sql<{ id: string }[]>`
      insert into swaps (kind, status, requester_id, counterpart_id, requester_shift_id)
      values ('cession', 'awaiting_approval', ${ids.colleague}, ${other}, ${shift!.id})
      returning id`;
    ids.swap = swap!.id;
  });
  afterAll(async () => {
    await t.drop();
  });

  const request = (role: DefaultRole, method: string, url: string, body?: unknown) =>
    app.request(url, {
      method,
      headers: { cookie: cookies[role], 'content-type': 'application/json', ...csrfHeaders },
      ...(method !== 'GET' && { body: JSON.stringify(body ?? {}) }),
    });

  const range = 'from=2030-01-01&to=2030-01-31';
  // A edição de exceção valida o corpo antes da permissão.
  const patch = { note: 'x' };
  const team = `/api/teams/${DEFAULT_TEAM_ID}`;
  const probes = (): Partial<Record<CorePermissionKey, Probe>> => ({
    'schedule:view': ['GET', '/api/schedules'],
    'schedule:view-own': ['GET', `/api/shifts/mine?${range}`],
    'schedule:view-draft': ['GET', `/api/shifts?${range}&status=draft`],
    'schedule:create': ['POST', '/api/schedules/generate'],
    'schedule:edit': ['PATCH', `/api/schedules/${UNKNOWN}/shifts/${UNKNOWN}`],
    'schedule:publish': ['POST', `/api/schedules/${UNKNOWN}/publish`],
    'schedule:delete': ['DELETE', `/api/schedules/${UNKNOWN}`],
    'work-hours:view': ['GET', '/api/work-hours'],
    'work-hours:view-weekday-times': ['GET', '/api/shift-weekday-times'],
    'work-hours:edit': ['PUT', '/api/work-hours'],
    'shift-exception:view': ['GET', '/api/shift-exceptions'],
    'shift-exception:edit': ['PUT', '/api/shift-exceptions/2030-01-01'],
    'shift-exception:delete': ['DELETE', '/api/shift-exceptions/2030-01-01'],
    'swap:view-own': ['GET', '/api/swaps'],
    'swap:create': ['POST', '/api/swaps'],
    'swap:respond': ['POST', `/api/swaps/${UNKNOWN}/accept`],
    'swap:cancel': ['POST', `/api/swaps/${UNKNOWN}/cancel`],
    'balance:view-own': ['GET', '/api/me/balance'],
    'balance:view-team': ['GET', '/api/balance'],
    'balance-adjustment:create': ['POST', '/api/balance/adjustments'],
    'balance-adjustment:delete': ['DELETE', `/api/balance/adjustments/${UNKNOWN}`],
    'team:view': ['GET', '/api/teams'],
    'team:create': ['POST', '/api/teams'],
    'team:edit': ['PATCH', team],
    'team:delete': ['DELETE', team],
    'team-member:view': ['GET', `${team}/members`],
    'team-member:edit': ['PUT', `${team}/members/${UNKNOWN}`],
    'team-member:delete': ['DELETE', `${team}/members/${UNKNOWN}`],
    'member:view': ['GET', '/api/users'],
    'member:create': ['POST', '/api/users'],
    'member:edit': ['PATCH', `/api/users/${UNKNOWN}`],
    'member:view-colleagues': ['GET', '/api/users/colleagues'],
    'member:view-contact': ['GET', `/api/users/${ids.colleague}/contact`],
    'profile:edit': ['PATCH', '/api/me'],
    'holiday:view': ['GET', '/api/holidays'],
    'holiday:create': ['POST', '/api/holidays'],
    'holiday:edit': ['PATCH', `/api/holidays/${UNKNOWN}`],
    'holiday:delete': ['DELETE', `/api/holidays/${UNKNOWN}`],
    'holiday:recalculate': ['POST', '/api/holidays/recalculate'],
    'unavailability:view-own': ['GET', '/api/unavailabilities'],
    'unavailability:view-team': ['GET', `/api/unavailabilities?userId=${ids.colleague}`],
    'unavailability:create-own': ['POST', '/api/unavailabilities'],
    'unavailability:edit-own': ['PATCH', `/api/unavailabilities/${UNKNOWN}`, 403, patch],
    'unavailability:edit-team': [
      'PATCH',
      `/api/unavailabilities/${ids.unavailability}`,
      404,
      patch,
    ],
    'unavailability:delete-own': ['DELETE', `/api/unavailabilities/${UNKNOWN}`, 403],
    'collective-vacation:edit': ['PATCH', `/api/unavailabilities/${ids.vacation}`, 403, patch],
    'preference:view-own': ['GET', '/api/me/preferences'],
    'preference:edit-own': ['PUT', '/api/me/preferences'],
    'preference:view-team': ['GET', `/api/users/${UNKNOWN}/preferences`],
    'audit:view': ['GET', '/api/audit'],
    'audit:manage': ['PUT', '/api/parameters/audit-retention', 403, { days: 30 }],
    'parameter:view': ['GET', '/api/parameters'],
    'parameter:edit': ['PUT', '/api/parameters', 403, { allowConsecutiveShifts: true }],
    'mcp:edit': ['PUT', '/api/parameters/mcp', 403, { enabled: false }],
    'plugin:use': ['GET', '/api/plugins/manifest'],
    'plugin:view': ['GET', '/api/plugins'],
    'plugin:install': ['POST', '/api/plugins'],
    'plugin:enable': ['POST', '/api/plugins/demo/enable'],
    'plugin:edit': ['PUT', '/api/plugins/demo/settings'],
    'plugin:delete': ['DELETE', '/api/plugins/demo'],
    'system-warning:view': ['GET', '/api/system/warnings'],
    'system-version:view': ['GET', '/api/system/version'],
  });

  it('quem é barrado em cada rota é quem não recebe a permissão', async () => {
    const defaults = new Map(CORE_PERMISSIONS.map((p) => [p.key, p.defaultRoles]));
    const actual: Record<string, string[]> = {};
    const expected: Record<string, string[]> = {};
    for (const [key, [method, url, deniedWith, body]] of Object.entries(probes()) as [
      CorePermissionKey,
      Probe,
    ][]) {
      actual[key] = [];
      expected[key] = ROLES.filter((r) => (defaults.get(key) as readonly string[]).includes(r));
      for (const role of ROLES) {
        const { status } = await request(role, method, url, body);
        expect(status, `${role} ${method} ${url}`).toBeLessThan(500);
        if (status !== 403 && status !== deniedWith) actual[key]!.push(role);
      }
    }
    expect(actual).toEqual(expected);
  });

  it('só o gestor vê e decide trocas dos outros (swap:view-team e swap:approve)', async () => {
    const url = `/api/swaps/${ids.swap}`;
    expect((await request('member', 'GET', url)).status).toBe(404);
    expect((await request('guest', 'GET', url)).status).toBe(403);
    expect((await request('manager', 'GET', url)).status).toBe(200);
    expect((await request('member', 'POST', `${url}/reject`)).status).toBe(403);
    expect((await request('guest', 'POST', `${url}/reject`)).status).toBe(403);
    expect((await request('manager', 'POST', `${url}/reject`)).status).toBe(200);
  });

  it('toda permissão do core é verificada aqui ou ainda não tem rota', () => {
    const elsewhere: CorePermissionKey[] = [
      // Testes próprios abaixo.
      'swap:view-team',
      'swap:approve',
      'unavailability:create-team',
      'unavailability:delete-team',
      'collective-vacation:create',
      'collective-vacation:delete',
      // Sem rota até o cadastro de papéis.
      'role:view',
      'role:create',
      'role:edit',
      'role:delete',
      // Cobertas em api-tokens.test.ts.
      'api-token:view',
      'api-token:create',
      'api-token:edit',
      'api-token:delete',
    ];
    expect([...Object.keys(probes()), ...elsewhere].sort()).toEqual(
      CORE_PERMISSIONS.map((p) => p.key).sort(),
    );
  });

  it('o seletor de equipe é livre: todos os papéis enxergam todas as equipes', async () => {
    const count = async (role: DefaultRole) =>
      ((await (await request(role, 'GET', '/api/teams')).json()) as unknown[]).length;
    expect(await count('guest')).toBe(2);
    expect(await count('member')).toBe(2);
    expect(await count('manager')).toBe(2);
  });

  it('só o gestor cadastra exceção para outros e férias coletivas', async () => {
    const day = { startDate: '2030-03-01', endDate: '2030-03-01' };
    const forOther = { ...day, kind: 'time_off', userId: ids.colleague };
    const collective = { ...day, kind: 'collective_vacation' };
    for (const body of [forOther, collective]) {
      expect((await request('member', 'POST', '/api/unavailabilities', body)).status).toBe(403);
      expect((await request('guest', 'POST', '/api/unavailabilities', body)).status).toBe(403);
      expect((await request('manager', 'POST', '/api/unavailabilities', body)).status).toBe(201);
    }
  });

  it('só o gestor exclui exceção alheia e férias coletivas', async () => {
    const other = `/api/unavailabilities/${ids.unavailability}`;
    const collective = `/api/unavailabilities/${ids.vacation}`;
    expect((await request('member', 'DELETE', other)).status).toBe(404);
    expect((await request('member', 'DELETE', collective)).status).toBe(403);
    expect((await request('guest', 'DELETE', collective)).status).toBe(403);
    expect((await request('manager', 'DELETE', other)).status).toBe(204);
    expect((await request('manager', 'DELETE', collective)).status).toBe(204);
  });
});
