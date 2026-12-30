import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { bootstrapManagers, SESSION_COOKIE, type AuthOptions } from '../auth/index.js';
import { createSession } from '../auth/sessions.js';
import { createLogger } from '../logger.js';
import { notifyScheduleImpact } from '../notifications/impact-events.js';
import { notifyUnavailabilityConflict } from '../notifications/unavailability-events.js';
import { PluginRegistry } from '../plugins/index.js';
import { csrfHeaders, DEFAULT_TEAM_ID, loginAs, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { ADMIN_ROLE_ID, GUEST_ROLE_ID, MANAGER_ROLE_ID, MEMBER_ROLE_ID } from './index.js';

const UNKNOWN = '99999999-9999-4999-8999-999999999999';

describe.skipIf(!TEST_DATABASE_URL)('autorização por permissão', () => {
  let t: TestDb;
  let app: Hono;

  beforeEach(async () => {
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
      pluginsDir: path.join(tmpdir(), 'p365-authorization-plugins'),
    });
    app = createApp({ logger, db: t.sql, authOptions, plugins });
  });
  afterEach(async () => {
    await t.drop();
  });

  const call = (user: TestUser, method: string, url: string, body?: unknown, team?: string) =>
    app.request(url, {
      method,
      headers: {
        cookie: user.cookie,
        'content-type': 'application/json',
        ...csrfHeaders,
        ...(team && { 'x-team-id': team }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const createRole = async (name: string, ...keys: string[]) => {
    const [role] = await t.sql<{ id: string }[]>`
      insert into roles (name) values (${name}) returning id`;
    await t.sql`
      insert into role_permissions (role_id, permission_key)
      select ${role!.id}, key from permissions where key = any(${keys}::text[])`;
    return role!.id;
  };

  const createTeam = async (name: string) => {
    const [team] = await t.sql<{ id: string }[]>`
      insert into teams (name) values (${name}) returning id`;
    return team!.id;
  };

  const setLinkRole = (userId: string, roleId: string) =>
    t.sql`update team_members set role_id = ${roleId} where user_id = ${userId}`;

  /** Usuário sem equipe, opcionalmente com papel global. */
  const loginWithoutTeam = async (email: string, roleId: string | null = null) => {
    const [row] = await t.sql<{ id: string }[]>`
      insert into users (email, name, role_id) values (${email}, ${email}, ${roleId}) returning id`;
    const { token } = await createSession(t.sql, row!.id, 3600);
    return { id: row!.id, cookie: `${SESSION_COOKIE}=${token}` };
  };

  const me = async (user: TestUser, team?: string) =>
    (await (await call(user, 'GET', '/auth/me', undefined, team)).json()) as {
      role: string;
      activeRole: { id: string; name: string };
      permissions: string[];
    };

  it('/auth/me traz o papel e as permissões da equipe ativa', async () => {
    const user = await loginAs(t.sql, { email: 'a@x.com', role: 'manager' });
    const other = await createTeam('Zulu');
    await t.sql`insert into team_members (team_id, user_id, role_id)
      values (${other}, ${user.id}, ${MEMBER_ROLE_ID})`;

    const first = await me(user);
    expect(first.activeRole).toEqual({ id: MANAGER_ROLE_ID, name: 'Gestor' });
    expect(first.permissions).toContain('schedule:publish');

    const second = await me(user, other);
    expect(second.activeRole.name).toBe('Membro');
    expect(second.permissions).not.toContain('schedule:publish');
    // O front atual lê o maior papel entre os do usuário, em qualquer equipe.
    expect(second.role).toBe('manager');
    expect(second).not.toHaveProperty('globalRoleId');
    // Equipe que sumiu não derruba o /auth/me: vale a padrão.
    expect((await me(user, UNKNOWN)).activeRole.name).toBe('Gestor');
  });

  it('quem não tem papel é Convidado: vê o feriado e não carrega plugins', async () => {
    const guest = await loginWithoutTeam('visita@x.com');
    const profile = await me(guest);
    expect(profile.activeRole).toEqual({ id: GUEST_ROLE_ID, name: 'Convidado' });
    expect(profile.role).toBe('guest');
    const [holiday] = await t.sql<{ id: string }[]>`
      insert into holidays (date, name, scope) values ('2030-01-01', 'Ano novo', 'national')
      returning id`;
    expect((await call(guest, 'GET', `/api/holidays/${holiday!.id}`)).status).toBe(200);
    expect((await call(guest, 'GET', '/api/plugins/manifest')).status).toBe(403);
  });

  it('mudança de papel ou de permissão vale na requisição seguinte, sem novo login', async () => {
    const user = await loginAs(t.sql, { email: 'a@x.com' });
    const roleId = await createRole('Auditor');
    await setLinkRole(user.id, roleId);
    expect((await call(user, 'GET', '/api/audit')).status).toBe(403);

    await t.sql`insert into role_permissions values (${roleId}, 'audit:view')`;
    expect((await call(user, 'GET', '/api/audit')).status).toBe(200);

    await setLinkRole(user.id, MEMBER_ROLE_ID);
    expect((await call(user, 'GET', '/api/audit')).status).toBe(403);
  });

  it('o papel global se soma ao do vínculo em todas as equipes', async () => {
    const user = await loginAs(t.sql, { email: 'a@x.com' });
    const auditor = await createRole('Auditor', 'audit:view');
    await t.sql`update users set role_id = ${auditor} where id = ${user.id}`;
    expect((await call(user, 'GET', '/api/audit')).status).toBe(200);
    expect((await call(user, 'GET', '/api/me/balance')).status).toBe(200);
  });

  it('o seletor é livre: o papel muda por equipe e, sem vínculo, vale o padrão', async () => {
    const user = await loginAs(t.sql, { email: 'a@x.com', role: 'manager' });
    const other = await createTeam('Zulu');
    const teams = (await (await call(user, 'GET', '/api/teams')).json()) as unknown[];
    expect(teams).toHaveLength(2);

    expect((await me(user)).activeRole.name).toBe('Gestor');
    const outside = await me(user, other);
    expect(outside.activeRole).toEqual({ id: GUEST_ROLE_ID, name: 'Convidado' });
    expect(outside.permissions).not.toContain('schedule:publish');

    // Trocar o padrão vale na equipe sem vínculo, mas não onde a pessoa já tem papel.
    const viewer = await createRole('Leitor', 'team:view', 'schedule:view', 'audit:view');
    await t.sql`update roles set is_default = false where is_default`;
    await t.sql`update roles set is_default = true where id = ${viewer}`;
    expect((await me(user, other)).activeRole.name).toBe('Leitor');
    expect((await call(user, 'GET', '/api/audit', undefined, other)).status).toBe(200);
    expect((await me(user)).activeRole.name).toBe('Gestor');
  });

  it('sem nenhum papel padrão marcado, vale o Convidado', async () => {
    await t.sql`update roles set is_default = false`;
    const visitor = await loginWithoutTeam('sem-padrao@x.com');
    expect((await me(visitor)).activeRole).toEqual({ id: GUEST_ROLE_ID, name: 'Convidado' });
  });

  it('o Admin global altera qualquer coisa em qualquer equipe, sem vínculo', async () => {
    const admin = await loginWithoutTeam('admin2@x.com', ADMIN_ROLE_ID);
    const other = await createTeam('Zulu');
    expect((await me(admin, other)).activeRole.name).toBe('Admin');
    const res = await call(admin, 'PATCH', `/api/teams/${other}`, { name: 'Zulu 2' }, other);
    expect(res.status).toBe(200);
  });

  it('Admin global administra qualquer equipe sem vínculo', async () => {
    const admin = await loginWithoutTeam('admin@x.com', ADMIN_ROLE_ID);
    const team = await createTeam('Outra');
    expect((await call(admin, 'GET', `/api/teams/${team}/members`)).status).toBe(200);
  });

  it('quem administra a equipe é quem tem team-member:edit, em qualquer papel', async () => {
    const lead = await loginAs(t.sql, { email: 'lider@x.com', name: 'Lia' });
    const other = await loginAs(t.sql, { email: 'outro@x.com', name: 'Otto' });
    const leaderRole = await createRole(
      'Líder',
      'team:view',
      'team-member:edit',
      'team-member:delete',
    );
    await setLinkRole(lead.id, leaderRole);
    const teams = (await (await call(lead, 'GET', '/api/teams')).json()) as {
      managers: string[];
      role: string;
    }[];
    expect(teams[0]).toMatchObject({ managers: ['Lia'], role: 'manager' });

    const link = (userId: string) => `/api/teams/${DEFAULT_TEAM_ID}/members/${userId}`;
    const removed = await call(lead, 'DELETE', link(lead.id));
    expect(removed.status).toBe(409);
    expect(await removed.json()).toMatchObject({ error: 'last_manager' });
    // Com outra pessoa administrando, pode sair.
    expect((await call(lead, 'PUT', link(other.id), { roleId: leaderRole })).status).toBe(200);
    expect((await call(lead, 'DELETE', link(lead.id))).status).toBe(204);
  });

  it('não desativa o último Admin ativo', async () => {
    // Desativar Admin é coisa de Admin (ver escopo em updateUser): o ator aqui é Admin.
    const first = await loginWithoutTeam('a1@x.com', ADMIN_ROLE_ID);
    const second = await loginWithoutTeam('a2@x.com', ADMIN_ROLE_ID);
    const deactivate = (actor: { cookie: string }, id: string) =>
      call(actor, 'PATCH', `/api/users/${id}`, { active: false });

    // Com dois Admins ativos, desativar um deixa o outro: ok.
    expect((await deactivate(first, second.id)).status).toBe(200);
    // Resta só um Admin ativo: não pode se desativar.
    const last = await deactivate(first, first.id);
    expect(last.status).toBe(409);
    expect(await last.json()).toMatchObject({ error: 'last_admin' });
  });

  it('e-mails de gestão vão para quem tem a permissão, não para um papel', async () => {
    const member = await loginAs(t.sql, { email: 'membro@x.com' });
    const manager = await loginAs(t.sql, { email: 'gestor@x.com', role: 'manager' });
    const planner = await loginAs(t.sql, { email: 'escala@x.com' });
    await setLinkRole(planner.id, await createRole('Escalador', 'schedule:edit'));
    await t.sql`delete from role_permissions
      where role_id = ${MANAGER_ROLE_ID} and permission_key = 'schedule:edit'`;

    await notifyUnavailabilityConflict(t.sql, {
      unavailabilityId: UNKNOWN,
      userId: member.id,
      startDate: '2030-01-01',
      endDate: '2030-01-01',
      dates: ['2030-01-01'],
      actorId: member.id,
    });
    await notifyScheduleImpact(
      t.sql,
      {
        source: 'holiday',
        actorId: manager.id,
        teams: [{ teamId: DEFAULT_TEAM_ID, dates: ['2030-01-01'], shifts: 1 }],
      } as unknown as Parameters<typeof notifyScheduleImpact>[1],
      { eventId: 'e1' },
    );
    const sent = await t.sql<{ to: string }[]>`select to_address as "to" from email_outbox`;
    expect(sent.map((e) => e.to)).toEqual(['escala@x.com', 'escala@x.com']);
  });

  it('MANAGER_EMAILS não reescreve quem já é Admin em um vínculo ou no global', async () => {
    await loginWithoutTeam('admin@x.com', ADMIN_ROLE_ID);
    expect(await bootstrapManagers(t.sql, ['admin@x.com'])).toEqual([]);
  });
});
