import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { SESSION_COOKIE, type AuthOptions } from '../auth/index.js';
import { createSession } from '../auth/sessions.js';
import { createLogger } from '../logger.js';
import {
  ADMIN_ROLE_ID,
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  MEMBER_ROLE_ID,
} from '../permissions/index.js';
import { PluginRegistry } from '../plugins/index.js';
import { csrfHeaders, DEFAULT_TEAM_ID, loginAs, type TestUser } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';

const UNKNOWN = '99999999-9999-4999-8999-999999999999';

/** O que o "RH" (papel sob medida) pode: administra papéis e vínculos, mas não tem `audit:view`. */
const RH_PERMISSIONS = [
  'role:view',
  'role:create',
  'role:edit',
  'role:delete',
  'member:view',
  'member:create',
  'member:edit',
  'team-member:view',
  'team-member:edit',
  'team:view',
  'schedule:view',
  'holiday:view',
];

describe.skipIf(!TEST_DATABASE_URL)('cadastro de papéis e permissões', () => {
  let t: TestDb;
  let app: Hono;
  let admin: TestUser;
  let rh: TestUser;
  let plain: TestUser;
  let basicRoleId: string;
  let auditorRoleId: string;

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
      pluginsDir: path.join(tmpdir(), 'p365-roles-plugins'),
    });
    app = createApp({ logger, db: t.sql, authOptions, plugins });

    admin = await loginWithoutTeam('admin@x.com', ADMIN_ROLE_ID);
    rh = await loginAs(t.sql, { email: 'rh@x.com', role: 'member' });
    const [role] = await t.sql<{ id: string }[]>`
      insert into roles (name) values ('RH') returning id`;
    await t.sql`
      insert into role_permissions (role_id, permission_key)
      select ${role!.id}, key from permissions where key = any(${RH_PERMISSIONS}::text[])`;
    await t.sql`update team_members set role_id = ${role!.id} where user_id = ${rh.id}`;
    plain = await loginAs(t.sql, { email: 'plain@x.com', role: 'member' });
    basicRoleId = (await create(admin, 'Básico', ['schedule:view'])).id;
    auditorRoleId = (await create(admin, 'Auditor', ['audit:view'])).id;
  });
  afterAll(async () => {
    await t.drop();
  });

  async function loginWithoutTeam(email: string, roleId: string | null): Promise<TestUser> {
    const [row] = await t.sql<{ id: string }[]>`
      insert into users (email, name, role_id) values (${email}, ${email}, ${roleId}) returning id`;
    const { token } = await createSession(t.sql, row!.id, 3600);
    return { id: row!.id, cookie: `${SESSION_COOKIE}=${token}` };
  }

  const call = (user: TestUser, method: string, url: string, body?: unknown) =>
    app.request(url, {
      method,
      headers: { cookie: user.cookie, 'content-type': 'application/json', ...csrfHeaders },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  async function create(user: TestUser, name: string, permissions: string[], description = '') {
    const res = await call(user, 'POST', '/api/roles', { name, description, permissions });
    expect(res.status, `criar ${name}`).toBe(201);
    return (await res.json()) as { id: string; permissions: string[]; usageCount: number };
  }

  const auditOf = (id: string) =>
    t.sql<{ action: string; actor_id: string; before: unknown; after: Record<string, unknown> }[]>`
      select action, actor_id, before, after from audit_log
      where entity_type = 'role' and entity_id = ${id} order by id`;

  const teamLinkRole = async (userId: string) => {
    const [r] = await t.sql<{ role_id: string }[]>`
      select role_id from team_members where user_id = ${userId} and team_id = ${DEFAULT_TEAM_ID}`;
    return r!.role_id;
  };

  describe('consulta', () => {
    it('exige role:view e sessão', async () => {
      expect((await app.request('/api/roles')).status).toBe(401);
      expect((await call(plain, 'GET', '/api/roles')).status).toBe(403);
      expect((await call(plain, 'GET', '/api/permissions')).status).toBe(403);
    });

    it('lista os papéis de sistema primeiro; o Admin devolve todas as permissões ativas', async () => {
      const res = await call(admin, 'GET', '/api/roles');
      expect(res.status).toBe(200);
      const roles = (await res.json()) as {
        id: string;
        systemKey: string | null;
        permissions: string[];
      }[];
      expect(roles.slice(0, 2).map((r) => r.systemKey)).toEqual(['admin', 'guest']);
      const [active] = await t.sql<{ n: number }[]>`
        select count(*)::int as n from permissions where active`;
      expect(roles[0]!.permissions).toHaveLength(active!.n);
      const guest = roles.find((r) => r.id === GUEST_ROLE_ID)!;
      expect(guest.permissions).toContain('schedule:view');
      expect(guest.permissions).not.toContain('swap:create');
    });

    it('devolve um papel por id e 404 para id inexistente ou malformado', async () => {
      const ok = await call(admin, 'GET', `/api/roles/${MEMBER_ROLE_ID}`);
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ id: MEMBER_ROLE_ID, name: 'Membro' });
      for (const id of [UNKNOWN, 'nao-e-uuid']) {
        const res = await call(admin, 'GET', `/api/roles/${id}`);
        expect(res.status).toBe(404);
        expect(await res.json()).toMatchObject({ error: 'role_not_found' });
      }
    });

    it('agrupa o catálogo por origem e recurso, com o core primeiro', async () => {
      await t.sql`insert into permissions (key, resource, action, label, description, source)
        values ('acme.report:view', 'acme.report', 'view', 'Ver relatório', 'Ver.', 'acme')`;
      const res = await call(rh, 'GET', '/api/permissions');
      expect(res.status).toBe(200);
      const groups = (await res.json()) as {
        source: string;
        resources: { resource: string; permissions: { key: string; action: string }[] }[];
      }[];
      expect(groups.map((g) => g.source)).toEqual(['core', 'acme']);
      const schedule = groups[0]!.resources.find((r) => r.resource === 'schedule')!;
      expect(schedule.permissions.map((p) => p.key)).toContain('schedule:publish');
      expect(schedule.permissions.every((p) => p.key.startsWith('schedule:'))).toBe(true);
      expect(groups[1]!.resources[0]).toMatchObject({
        resource: 'acme.report',
        permissions: [{ key: 'acme.report:view', action: 'view' }],
      });
    });
  });

  describe('cadastro', () => {
    it('cria o papel, devolve as permissões e audita', async () => {
      const role = await create(rh, 'Escalista', [
        'schedule:view',
        'holiday:view',
        'schedule:view',
      ]);
      expect(role.permissions).toEqual(['holiday:view', 'schedule:view']);
      expect(role.usageCount).toBe(0);
      const audit = await auditOf(role.id);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ action: 'create', actor_id: rh.id });
      expect(audit[0]!.after).toMatchObject({
        name: 'Escalista',
        permissions: ['holiday:view', 'schedule:view'],
      });
    });

    it('exige role:create', async () => {
      const res = await call(plain, 'POST', '/api/roles', { name: 'X', permissions: [] });
      expect(res.status).toBe(403);
    });

    it('recusa nome repetido, sem diferenciar caixa', async () => {
      await create(admin, 'Plantonista', []);
      const res = await call(admin, 'POST', '/api/roles', { name: 'plantonista', permissions: [] });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: 'role_name_in_use' });
      const guest = await call(admin, 'POST', '/api/roles', { name: 'CONVIDADO', permissions: [] });
      expect(guest.status).toBe(409);
    });

    it('recusa permissão fora do catálogo e corpo inválido', async () => {
      const unknown = await call(admin, 'POST', '/api/roles', {
        name: 'Fantasma',
        permissions: ['nada:fazer'],
      });
      expect(unknown.status).toBe(400);
      expect(await unknown.json()).toMatchObject({
        error: 'unknown_permission',
        unknown: ['nada:fazer'],
      });
      for (const body of [{}, { name: ' ', permissions: [] }, { name: 'A', permissions: 'x' }]) {
        const res = await call(admin, 'POST', '/api/roles', body);
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ error: 'invalid_request' });
      }
      const [n] = await t.sql<{ n: number }[]>`
        select count(*)::int as n from roles where name = 'Fantasma'`;
      expect(n!.n).toBe(0);
    });

    it('aceita permissão ativa de plugin; recusa a desativada', async () => {
      await t.sql`insert into permissions (key, resource, action, label, description, source, active)
        values ('acme.old:view', 'acme.old', 'view', 'Velha', 'Velha.', 'acme', false)`;
      const old = await call(admin, 'POST', '/api/roles', {
        name: 'Com velha',
        permissions: ['acme.old:view'],
      });
      expect(old.status).toBe(400);
      const ok = await create(admin, 'Com plugin', ['acme.report:view']);
      expect(ok.permissions).toEqual(['acme.report:view']);
    });
  });

  describe('edição', () => {
    it('altera nome, descrição e permissões, com um registro de auditoria de cada tipo', async () => {
      const role = await create(admin, 'Editável', ['schedule:view', 'holiday:view']);
      const res = await call(rh, 'PUT', `/api/roles/${role.id}`, {
        name: 'Editado',
        description: 'Novo texto',
        permissions: ['schedule:view', 'team:view'],
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        name: 'Editado',
        description: 'Novo texto',
        permissions: ['schedule:view', 'team:view'],
      });
      const audit = await auditOf(role.id);
      expect(audit.map((a) => a.action)).toEqual(['create', 'update', 'update_permissions']);
      expect(audit[2]!.after).toMatchObject({ added: ['team:view'], removed: ['holiday:view'] });
      expect(audit[2]!.before).toEqual({ permissions: ['holiday:view', 'schedule:view'] });
    });

    it('sem mudança, não grava auditoria', async () => {
      const role = await create(admin, 'Idêntico', ['schedule:view']);
      const res = await call(admin, 'PUT', `/api/roles/${role.id}`, {
        name: 'Idêntico',
        permissions: ['schedule:view'],
      });
      expect(res.status).toBe(200);
      expect(await auditOf(role.id)).toHaveLength(1);
    });

    it('recusa o nome de outro papel, mas aceita o próprio', async () => {
      const a = await create(admin, 'Nome A', []);
      await create(admin, 'Nome B', []);
      const clash = await call(admin, 'PUT', `/api/roles/${a.id}`, {
        name: 'nome b',
        permissions: [],
      });
      expect(clash.status).toBe(409);
      const same = await call(admin, 'PUT', `/api/roles/${a.id}`, {
        name: 'NOME A',
        permissions: [],
      });
      expect(same.status).toBe(200);
    });

    it('exige role:edit e responde 404 para papel inexistente', async () => {
      const denied = await call(plain, 'PUT', `/api/roles/${basicRoleId}`, {
        name: 'Básico',
        permissions: [],
      });
      expect(denied.status).toBe(403);
      const missing = await call(admin, 'PUT', `/api/roles/${UNKNOWN}`, {
        name: 'X',
        permissions: [],
      });
      expect(missing.status).toBe(404);
    });

    it('o Convidado pode ter as permissões ajustadas', async () => {
      const guest = (await (await call(admin, 'GET', `/api/roles/${GUEST_ROLE_ID}`)).json()) as {
        permissions: string[];
        name: string;
      };
      const res = await call(admin, 'PUT', `/api/roles/${GUEST_ROLE_ID}`, {
        name: guest.name,
        permissions: guest.permissions.filter((k) => k !== 'holiday:view'),
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { permissions: string[] }).permissions).not.toContain(
        'holiday:view',
      );
      await call(admin, 'PUT', `/api/roles/${GUEST_ROLE_ID}`, {
        name: guest.name,
        permissions: guest.permissions,
      });
    });
  });

  describe('regras do Admin e do Convidado', () => {
    it('o Admin é imutável, até para o próprio Admin', async () => {
      const put = await call(admin, 'PUT', `/api/roles/${ADMIN_ROLE_ID}`, {
        name: 'Admin',
        permissions: [],
      });
      expect(put.status).toBe(409);
      expect(await put.json()).toMatchObject({ error: 'role_immutable' });
      const del = await call(admin, 'DELETE', `/api/roles/${ADMIN_ROLE_ID}`);
      expect(del.status).toBe(409);
      expect(await del.json()).toMatchObject({ error: 'role_immutable' });
      expect(await auditOf(ADMIN_ROLE_ID)).toEqual([]);
    });

    it('o Convidado não pode ser excluído', async () => {
      const res = await call(admin, 'DELETE', `/api/roles/${GUEST_ROLE_ID}`);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: 'role_protected' });
    });
  });

  describe('papel padrão', () => {
    const roleOf = async (id: string) =>
      (await (await call(admin, 'GET', `/api/roles/${id}`)).json()) as {
        isDefault: boolean;
        permissions: string[];
      };

    it('o Convidado nasce como padrão e só há um padrão', async () => {
      const roles = (await (await call(admin, 'GET', '/api/roles')).json()) as {
        id: string;
        isDefault: boolean;
      }[];
      expect(roles.filter((r) => r.isDefault).map((r) => r.id)).toEqual([GUEST_ROLE_ID]);
    });

    it('marcar outro papel troca o padrão e audita; o padrão não é excluído nem desmarcado', async () => {
      const body = { name: 'Básico', permissions: ['schedule:view'] };
      const set = await call(admin, 'PUT', `/api/roles/${basicRoleId}`, {
        ...body,
        isDefault: true,
      });
      expect(set.status).toBe(200);
      expect(await set.json()).toMatchObject({ isDefault: true });
      expect((await roleOf(GUEST_ROLE_ID)).isDefault).toBe(false);
      const trail = await auditOf(basicRoleId);
      expect(trail.find((a) => a.action === 'set_default')).toMatchObject({
        before: { defaultRoleId: GUEST_ROLE_ID },
        after: { defaultRoleId: basicRoleId },
      });

      const off = await call(admin, 'PUT', `/api/roles/${basicRoleId}`, {
        ...body,
        isDefault: false,
      });
      expect(off.status).toBe(409);
      expect(await off.json()).toMatchObject({ error: 'default_required' });
      const del = await call(admin, 'DELETE', `/api/roles/${basicRoleId}`);
      expect(del.status).toBe(409);
      expect(await del.json()).toMatchObject({ error: 'role_default' });

      // Devolve o padrão ao Convidado para não afetar os demais testes.
      const guest = await roleOf(GUEST_ROLE_ID);
      const back = await call(admin, 'PUT', `/api/roles/${GUEST_ROLE_ID}`, {
        name: 'Convidado',
        permissions: guest.permissions,
        isDefault: true,
      });
      expect(back.status).toBe(200);
      expect((await roleOf(basicRoleId)).isDefault).toBe(false);
    });

    it('quem não tem as permissões do papel não o define como padrão', async () => {
      const res = await call(rh, 'PUT', `/api/roles/${auditorRoleId}`, {
        name: 'Auditor',
        permissions: ['audit:view'],
        isDefault: true,
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'privilege_escalation' });
      expect((await roleOf(auditorRoleId)).isDefault).toBe(false);
    });

    it('o Admin não pode ser o padrão', async () => {
      const res = await call(admin, 'PUT', `/api/roles/${ADMIN_ROLE_ID}`, {
        name: 'Admin',
        permissions: [],
        isDefault: true,
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: 'role_immutable' });
    });

    it('cria um papel já como padrão', async () => {
      const res = await call(admin, 'POST', '/api/roles', {
        name: 'Padrão novo',
        permissions: ['schedule:view'],
        isDefault: true,
      });
      expect(res.status).toBe(201);
      const created = (await res.json()) as { id: string; isDefault: boolean };
      expect(created.isDefault).toBe(true);
      expect((await roleOf(GUEST_ROLE_ID)).isDefault).toBe(false);
      await t.sql`update roles set is_default = false where is_default`;
      await t.sql`update roles set is_default = true where id = ${GUEST_ROLE_ID}`;
      const del = await call(admin, 'DELETE', `/api/roles/${created.id}`);
      expect(del.status).toBe(204);
    });
  });

  describe('exclusão', () => {
    it('exige role:delete', async () => {
      expect((await call(plain, 'DELETE', `/api/roles/${basicRoleId}`)).status).toBe(403);
    });

    it('bloqueia papel em uso com 409 e a contagem; libera depois de desvincular', async () => {
      const role = await create(admin, 'Em uso', ['schedule:view']);
      const user = await loginAs(t.sql, { email: 'em-uso@x.com' });
      await t.sql`update team_members set role_id = ${role.id} where user_id = ${user.id}`;
      const other = await loginWithoutTeam('global-em-uso@x.com', role.id);

      const blocked = await call(admin, 'DELETE', `/api/roles/${role.id}`);
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({
        error: 'role_in_use',
        usageCount: 2,
        users: 1,
        teamMembers: 1,
      });
      const listed = (await (await call(admin, 'GET', `/api/roles/${role.id}`)).json()) as {
        usageCount: number;
      };
      expect(listed.usageCount).toBe(2);

      await t.sql`update team_members set role_id = ${MEMBER_ROLE_ID} where user_id = ${user.id}`;
      await t.sql`update users set role_id = null where id = ${other.id}`;
      const ok = await call(rh, 'DELETE', `/api/roles/${role.id}`);
      expect(ok.status).toBe(204);
      expect((await call(admin, 'GET', `/api/roles/${role.id}`)).status).toBe(404);
      const audit = await auditOf(role.id);
      expect(audit.map((a) => a.action)).toEqual(['create', 'delete']);
      expect(audit[1]).toMatchObject({ actor_id: rh.id });
      expect(audit[1]!.before).toMatchObject({ name: 'Em uso', permissions: ['schedule:view'] });
    });

    it('responde 404 para papel inexistente', async () => {
      expect((await call(admin, 'DELETE', `/api/roles/${UNKNOWN}`)).status).toBe(404);
    });
  });

  describe('sem escalada de privilégio ao cadastrar', () => {
    it('quem não tem uma permissão não a concede ao criar um papel', async () => {
      const res = await call(rh, 'POST', '/api/roles', {
        name: 'Espertinho',
        permissions: ['schedule:view', 'audit:view', 'schedule:publish'],
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({
        error: 'privilege_escalation',
        missing: ['audit:view', 'schedule:publish'],
      });
      const [n] = await t.sql<{ n: number }[]>`
        select count(*)::int as n from roles where name = 'Espertinho'`;
      expect(n!.n).toBe(0);
    });

    it('quem edita um papel não acrescenta permissão que não tem', async () => {
      const res = await call(rh, 'PUT', `/api/roles/${basicRoleId}`, {
        name: 'Básico',
        permissions: ['schedule:view', 'audit:view'],
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'privilege_escalation' });
      const role = (await (await call(admin, 'GET', `/api/roles/${basicRoleId}`)).json()) as {
        permissions: string[];
      };
      expect(role.permissions).toEqual(['schedule:view']);
    });

    it('editar um papel com permissões a mais só vale para retirar, nunca para acrescentar', async () => {
      const res = await call(rh, 'PUT', `/api/roles/${auditorRoleId}`, {
        name: 'Auditor',
        description: 'Sem auditoria',
        permissions: [],
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { permissions: string[] }).permissions).toEqual([]);
      await call(admin, 'PUT', `/api/roles/${auditorRoleId}`, {
        name: 'Auditor',
        permissions: ['audit:view'],
      });
    });

    it('o Admin concede qualquer permissão, inclusive de plugin', async () => {
      const role = await create(admin, 'Tudo', ['audit:view', 'role:delete', 'acme.report:view']);
      expect(role.permissions).toHaveLength(3);
    });
  });

  describe('atribuição a membros de equipe', () => {
    const putMember = (actor: TestUser, userId: string, body: unknown) =>
      call(actor, 'PUT', `/api/teams/${DEFAULT_TEAM_ID}/members/${userId}`, body);

    it('troca o papel do vínculo por roleId e audita com o papel anterior e o novo', async () => {
      const user = await loginAs(t.sql, { email: 'vinculo@x.com' });
      const res = await putMember(rh, user.id, { roleId: basicRoleId });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: user.id, roleId: basicRoleId, role: 'member' });
      expect(await teamLinkRole(user.id)).toBe(basicRoleId);
      const [entry] = await t.sql<
        { before: Record<string, unknown>; after: Record<string, unknown> }[]
      >`
        select before, after from audit_log
        where entity_type = 'team' and action = 'team.update_member'
          and after->>'userId' = ${user.id}`;
      expect(entry!.before).toMatchObject({ roleId: MEMBER_ROLE_ID });
      expect(entry!.after).toMatchObject({ roleId: basicRoleId });
    });

    it('o nome antigo derivado reflete as permissões do papel', async () => {
      const boss = await create(admin, 'Chefe de equipe', ['team-member:edit', 'schedule:view']);
      const user = await loginAs(t.sql, { email: 'derivado@x.com' });
      const res = await putMember(admin, user.id, { roleId: boss.id });
      expect(await res.json()).toMatchObject({ roleId: boss.id, role: 'manager' });
    });

    it('lista os membros com o roleId', async () => {
      const res = await call(rh, 'GET', `/api/teams/${DEFAULT_TEAM_ID}/members`);
      const members = (await res.json()) as { id: string; roleId: string }[];
      expect(members.find((m) => m.id === plain.id)?.roleId).toBe(MEMBER_ROLE_ID);
    });

    it('recusa role e roleId juntos, papel inexistente e id malformado', async () => {
      const user = await loginAs(t.sql, { email: 'invalido@x.com' });
      expect((await putMember(rh, user.id, { role: 'manager', roleId: basicRoleId })).status).toBe(
        400,
      );
      expect((await putMember(rh, user.id, { roleId: 'x' })).status).toBe(400);
      const missing = await putMember(rh, user.id, { roleId: UNKNOWN });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toMatchObject({ error: 'role_not_found' });
    });

    it('não atribui um papel com permissão que o ator não tem', async () => {
      const user = await loginAs(t.sql, { email: 'escalada-vinculo@x.com' });
      const res = await putMember(rh, user.id, { roleId: auditorRoleId });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({
        error: 'privilege_escalation',
        missing: ['audit:view'],
      });
      expect(await teamLinkRole(user.id)).toBe(MEMBER_ROLE_ID);
    });

    it('o nome antigo "manager" também passa pela checagem de escalada', async () => {
      const [limited] = await t.sql<{ id: string }[]>`
        insert into roles (name) values ('Só vincula') returning id`;
      await t.sql`insert into role_permissions (role_id, permission_key)
        values (${limited!.id}, 'team-member:edit'), (${limited!.id}, 'team-member:view'),
          (${limited!.id}, 'team:view')`;
      const actor = await loginAs(t.sql, { email: 'so-vincula@x.com' });
      await t.sql`update team_members set role_id = ${limited!.id} where user_id = ${actor.id}`;
      const user = await loginAs(t.sql, { email: 'virar-gestor@x.com' });
      const res = await putMember(actor, user.id, { role: 'manager' });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'privilege_escalation' });
    });

    it('só Admin atribui Admin', async () => {
      const user = await loginAs(t.sql, { email: 'quer-admin@x.com' });
      const denied = await putMember(rh, user.id, { roleId: ADMIN_ROLE_ID });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ error: 'admin_only' });
      expect(await teamLinkRole(user.id)).toBe(MEMBER_ROLE_ID);

      const ok = await putMember(admin, user.id, { roleId: ADMIN_ROLE_ID });
      expect(ok.status).toBe(200);
      expect(await teamLinkRole(user.id)).toBe(ADMIN_ROLE_ID);
    });

    it('quem não é Admin não altera o vínculo de um Admin', async () => {
      const boss = await loginAs(t.sql, { email: 'admin-vinculo@x.com' });
      await t.sql`update team_members set role_id = ${ADMIN_ROLE_ID} where user_id = ${boss.id}`;
      const res = await putMember(rh, boss.id, { roleId: basicRoleId });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'admin_only' });
      expect(await teamLinkRole(boss.id)).toBe(ADMIN_ROLE_ID);
    });

    it('vincular um usuário novo com roleId vale a mesma checagem', async () => {
      const [u] = await t.sql<{ id: string }[]>`
        insert into users (email, name) values ('novo-vinculo@x.com', 'Novo') returning id`;
      const denied = await putMember(rh, u!.id, { roleId: auditorRoleId });
      expect(denied.status).toBe(403);
      const ok = await putMember(rh, u!.id, { roleId: basicRoleId });
      expect(ok.status).toBe(200);
      expect(await teamLinkRole(u!.id)).toBe(basicRoleId);
    });
  });

  describe('atribuição a usuários', () => {
    const patchUser = (actor: TestUser, userId: string, body: unknown) =>
      call(actor, 'PATCH', `/api/users/${userId}`, body);
    const globalRole = async (userId: string) => {
      const [r] = await t.sql<{ role_id: string | null }[]>`
        select role_id from users where id = ${userId}`;
      return r!.role_id;
    };

    it('define e remove o papel global, devolve o roleId e audita', async () => {
      const target = await loginWithoutTeam('global@x.com', null);
      const set = await patchUser(rh, target.id, { roleId: basicRoleId });
      expect(set.status).toBe(200);
      expect(await set.json()).toMatchObject({ id: target.id, roleId: basicRoleId });
      expect(await globalRole(target.id)).toBe(basicRoleId);

      const cleared = await patchUser(rh, target.id, { roleId: null });
      expect(await cleared.json()).toMatchObject({ roleId: null });
      expect(await globalRole(target.id)).toBeNull();

      const audit = await t.sql<
        { action: string; actor_id: string; before: unknown; after: unknown }[]
      >`
        select action, actor_id, before, after from audit_log
        where entity_type = 'user' and entity_id = ${target.id} order by id`;
      expect(audit.map((a) => a.action)).toEqual(['assign_role', 'assign_role']);
      expect(audit[0]).toMatchObject({
        actor_id: rh.id,
        before: { roleId: null },
        after: { roleId: basicRoleId },
      });
    });

    it('a lista de usuários traz o papel global', async () => {
      const target = await loginWithoutTeam('lista@x.com', basicRoleId);
      const res = await call(rh, 'GET', '/api/users');
      const users = (await res.json()) as { id: string; roleId: string | null }[];
      expect(users.find((u) => u.id === target.id)?.roleId).toBe(basicRoleId);
    });

    it('recusa papel inexistente ou malformado', async () => {
      const target = await loginWithoutTeam('invalido-global@x.com', null);
      expect((await patchUser(rh, target.id, { roleId: UNKNOWN })).status).toBe(404);
      expect((await patchUser(rh, target.id, { roleId: 'x' })).status).toBe(400);
    });

    it('não atribui papel com permissão que o ator não tem', async () => {
      const target = await loginWithoutTeam('escalada-global@x.com', null);
      const res = await patchUser(rh, target.id, { roleId: auditorRoleId });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'privilege_escalation' });
      expect(await globalRole(target.id)).toBeNull();
    });

    it('só Admin atribui Admin e só Admin tira o papel de um Admin', async () => {
      const target = await loginWithoutTeam('vira-admin@x.com', null);
      const denied = await patchUser(rh, target.id, { roleId: ADMIN_ROLE_ID });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ error: 'admin_only' });
      expect(await globalRole(target.id)).toBeNull();

      expect((await patchUser(admin, target.id, { roleId: ADMIN_ROLE_ID })).status).toBe(200);
      const demote = await patchUser(rh, target.id, { roleId: basicRoleId });
      expect(demote.status).toBe(403);
      expect(await demote.json()).toMatchObject({ error: 'admin_only' });
      expect(await globalRole(target.id)).toBe(ADMIN_ROLE_ID);

      // Com outro Admin ativo (o `admin` do teste), rebaixar é permitido.
      expect((await patchUser(admin, target.id, { roleId: basicRoleId })).status).toBe(200);
    });

    it('não deixa o sistema sem Admin ativo', async () => {
      await t.sql`update users set role_id = ${basicRoleId}
        where role_id = ${ADMIN_ROLE_ID} and id <> ${admin.id}`;
      const res = await patchUser(admin, admin.id, { roleId: null });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: 'last_admin' });
      expect(await globalRole(admin.id)).toBe(ADMIN_ROLE_ID);
    });

    it('gestor de equipe não se promove a um papel global (auto-escalada)', async () => {
      // Tem member:edit na equipe, mas o papel global vale em todas: a checagem usa o papel global dele (nenhum).
      const attacker = await loginAs(t.sql, { email: 'auto-escalada@x.com', role: 'manager' });
      const res = await patchUser(attacker, attacker.id, { roleId: MANAGER_ROLE_ID });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'privilege_escalation' });
      expect(await globalRole(attacker.id)).toBeNull();
    });

    it('cadastra o usuário já com o papel da equipe e aplica a mesma checagem', async () => {
      const ok = await call(rh, 'POST', '/api/users', {
        name: 'Convidada',
        email: 'cadastro-papel@x.com',
        teams: [{ teamId: DEFAULT_TEAM_ID, roleId: basicRoleId }],
      });
      expect(ok.status).toBe(201);
      const { id } = (await ok.json()) as { id: string };
      expect(await teamLinkRole(id)).toBe(basicRoleId);

      const denied = await call(rh, 'POST', '/api/users', {
        name: 'Escalada',
        email: 'cadastro-escalada@x.com',
        teams: [{ teamId: DEFAULT_TEAM_ID, roleId: ADMIN_ROLE_ID }],
      });
      expect(denied.status).toBe(403);
      const [n] = await t.sql<{ n: number }[]>`
        select count(*)::int as n from users where email = 'cadastro-escalada@x.com'`;
      expect(n!.n).toBe(0);
    });
  });
});
