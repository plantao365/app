import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrateDown, migrateUp, type Migration } from '../migrator.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import {
  ADMIN_ROLE_ID,
  CORE_PERMISSIONS,
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  MEMBER_ROLE_ID,
  permissionsOfRoles,
  syncCorePermissions,
} from './index.js';

const TEAM = '00000000-0000-0000-0000-000000000001';
const OTHER_TEAM = '00000000-0000-0000-0000-000000000002';

describe.skipIf(!TEST_DATABASE_URL)('migração 0027 (papéis e permissões) com dados', () => {
  let t: TestDb;
  let all: Migration[];
  let target: number;

  beforeAll(async () => {
    t = await createTestDb({ migrate: false });
    all = await loadMigrations(path.resolve(import.meta.dirname, '../../migrations'));
    target = all.findIndex((m) => m.name === '0027_roles_permissions');
    await migrateUp(t.sql, all.slice(0, target));

    await t.sql`insert into teams (id, name) values (${OTHER_TEAM}, 'Outra')`;
    await t.sql`
      insert into users (name, email, role, is_master) values
        ('root', 'master@x.com', 'manager', true),
        ('lider', 'lider@x.com', 'manager', false),
        ('ana', 'ana@x.com', 'member', false),
        ('visita', 'visita@x.com', 'guest', false),
        ('solto-gestor', 'sg@x.com', 'manager', false),
        ('solto-membro', 'sm@x.com', 'member', false)`;
    await t.sql`
      insert into team_members (team_id, user_id, role)
      select v.team_id::uuid, u.id, v.role from users u
      join (values
        (${TEAM}, 'lider@x.com', 'manager'),
        (${OTHER_TEAM}, 'lider@x.com', 'member'),
        (${TEAM}, 'ana@x.com', 'member')
      ) as v(team_id, email, role) on v.email = u.email`;
  });
  afterAll(async () => {
    await t.drop();
  });

  const globalRoles = async (column: 'role' | 'role_id') => {
    const rows = await t.sql<{ email: string; value: string | null }[]>`
      select email, ${t.sql(column)} as value from users order by email`;
    return Object.fromEntries(rows.map((r) => [r.email, r.value]));
  };
  const links = async (column: 'role' | 'role_id') => {
    const rows = await t.sql<{ link: string; value: string }[]>`
      select u.email || ' ' || right(m.team_id::text, 1) as link, m.${t.sql(column)} as value
      from team_members m join users u on u.id = m.user_id order by 1`;
    return Object.fromEntries(rows.map((r) => [r.link, r.value]));
  };
  const original = {
    'ana@x.com': 'member',
    'lider@x.com': 'manager',
    'master@x.com': 'manager',
    'sg@x.com': 'manager',
    'sm@x.com': 'member',
    'visita@x.com': 'guest',
  };
  const originalLinks = {
    'ana@x.com 1': 'member',
    'lider@x.com 1': 'manager',
    'lider@x.com 2': 'member',
  };

  it('up: master vira Admin, vínculos viram papéis e só quem não tem equipe fica global', async () => {
    await migrateUp(t.sql, all.slice(0, target + 1));
    expect(await globalRoles('role_id')).toEqual({
      'ana@x.com': null,
      'lider@x.com': null,
      'master@x.com': ADMIN_ROLE_ID,
      'sg@x.com': MANAGER_ROLE_ID,
      'sm@x.com': MEMBER_ROLE_ID,
      'visita@x.com': null,
    });
    expect(await links('role_id')).toEqual({
      'ana@x.com 1': MEMBER_ROLE_ID,
      'lider@x.com 1': MANAGER_ROLE_ID,
      'lider@x.com 2': MEMBER_ROLE_ID,
    });
  });

  it('up: cada usuário mantém o acesso que tinha (gestor, membro, convidado e master)', async () => {
    await migrateUp(t.sql, all.slice(0, target + 1));
    // Como a API ao subir: o catálogo entra no banco com as concessões padrão.
    await syncCorePermissions(t.sql);

    const defaultsOf = (role: 'manager' | 'member' | 'guest') =>
      CORE_PERMISSIONS.filter((p) => (p.defaultRoles as readonly string[]).includes(role))
        .map((p) => p.key)
        .sort();
    // Permissões efetivas na equipe: papel do vínculo + papel global (como o middleware de equipe).
    const effective = async (email: string, teamId: string) => {
      const rows = await t.sql<{ roleId: string }[]>`
        select m.role_id as "roleId" from team_members m join users u on u.id = m.user_id
        where u.email = ${email} and m.team_id = ${teamId}
        union
        select role_id from users where email = ${email} and role_id is not null`;
      return (
        await permissionsOfRoles(
          t.sql,
          rows.map((r) => r.roleId),
        )
      ).sort();
    };
    const everything = (
      await t.sql<{ key: string }[]>`select key from permissions where active order by key`
    )
      .map((r) => r.key)
      .sort();

    // Gestor na equipe 1; Membro na equipe 2 (o mesmo usuário tem acessos diferentes por equipe).
    expect(await effective('lider@x.com', TEAM)).toEqual(defaultsOf('manager'));
    expect(await effective('lider@x.com', OTHER_TEAM)).toEqual(defaultsOf('member'));
    expect(await effective('ana@x.com', TEAM)).toEqual(defaultsOf('member'));
    // Sem equipe, o papel antigo vira o papel global.
    expect(await effective('sg@x.com', TEAM)).toEqual(defaultsOf('manager'));
    expect(await effective('sm@x.com', TEAM)).toEqual(defaultsOf('member'));
    // Convidado: sem papel nenhum, vale o Convidado.
    expect(await effective('visita@x.com', TEAM)).toEqual(defaultsOf('guest'));
    // Master vira Admin: todas as permissões ativas.
    expect(await effective('master@x.com', TEAM)).toEqual(everything);

    // O acesso de gestor não escorrega para o de membro nem o de convidado para o de membro.
    expect(await effective('lider@x.com', TEAM)).toContain('team-member:edit');
    expect(await effective('ana@x.com', TEAM)).not.toContain('team-member:edit');
    expect(await effective('visita@x.com', TEAM)).not.toContain('schedule:view-own');
    expect(await effective('visita@x.com', TEAM)).toContain('schedule:view');
  });

  it('down: devolve os papéis antigos; up de novo funciona', async () => {
    await syncCorePermissions(t.sql);
    expect(await migrateDown(t.sql, all)).toEqual(['0027_roles_permissions']);
    expect(await globalRoles('role')).toEqual(original);
    expect(await links('role')).toEqual(originalLinks);
    const [r] = await t.sql`select to_regclass('roles') as roles, to_regclass('permissions') as p`;
    expect(r).toEqual({ roles: null, p: null });

    await migrateUp(t.sql, all.slice(0, target + 1));
    expect((await links('role_id'))['lider@x.com 1']).toBe(MANAGER_ROLE_ID);
  });

  it('down: papéis personalizados se perdem e caem no menor acesso', async () => {
    const [custom] = await t.sql<{ id: string }[]>`
      insert into roles (name) values ('Plantonista') returning id`;
    await t.sql`update team_members set role_id = ${custom!.id}
      where user_id = (select id from users where email = 'lider@x.com')`;
    await t.sql`update users set role_id = ${custom!.id} where email = 'sg@x.com'`;
    await t.sql`update users set role_id = ${GUEST_ROLE_ID} where email = 'sm@x.com'`;
    await t.sql`update users set role_id = ${ADMIN_ROLE_ID} where email = 'ana@x.com'`;

    await migrateDown(t.sql, all);

    expect(await links('role')).toEqual({ ...originalLinks, 'lider@x.com 1': 'member' });
    expect(await globalRoles('role')).toEqual({
      ...original,
      'ana@x.com': 'manager',
      'lider@x.com': 'member',
      'sg@x.com': 'guest',
      'sm@x.com': 'guest',
    });
  });
});
