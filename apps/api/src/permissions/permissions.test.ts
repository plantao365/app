import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import {
  ADMIN_ROLE_ID,
  CORE_PERMISSIONS,
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  MEMBER_ROLE_ID,
  permissionsOfRoles,
  syncCorePermissions,
  type DefaultRole,
  type PermissionDefinition,
} from './index.js';

const keysOf = (role: DefaultRole) =>
  CORE_PERMISSIONS.filter((p) => p.defaultRoles.includes(role))
    .map((p) => p.key)
    .sort();
const allKeys = CORE_PERMISSIONS.map((p) => p.key).sort();

describe('catálogo de permissões do core', () => {
  it('não repete chaves e usa recurso:ação em kebab-case', () => {
    expect(new Set(allKeys).size).toBe(allKeys.length);
    for (const key of allKeys) expect(key).toMatch(/^[a-z-]+:[a-z-]+$/);
  });

  it('o convidado só tem permissões de leitura', () => {
    expect(keysOf('guest')).toEqual([
      'holiday:view',
      'schedule:view',
      'team:view',
      'work-hours:view',
    ]);
  });

  it('o gestor tem tudo o que o membro tem', () => {
    expect(keysOf('manager')).toEqual(expect.arrayContaining(keysOf('member')));
  });

  it('a matriz de docs/permissions.md é a do catálogo', async () => {
    const doc = await readFile(
      path.resolve(import.meta.dirname, '../../../../docs/permissions.md'),
      'utf8',
    );
    // | `chave` | descrição | Admin | Gestor | Membro | Convidado |
    const documented = doc
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .map((line) => {
        const [key, , ...marks] = line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim());
        return [key!.replaceAll('`', ''), marks.map((m) => m === '✔')];
      });
    expect(documented).toEqual(
      CORE_PERMISSIONS.map((p) => [
        p.key,
        [
          true,
          ...(['manager', 'member', 'guest'] as const).map((r) =>
            (p.defaultRoles as readonly string[]).includes(r),
          ),
        ],
      ]),
    );
  });
});

describe.skipIf(!TEST_DATABASE_URL)('papéis e permissões no banco', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb({ permissions: false });
  });
  afterAll(async () => {
    await t.drop();
  });

  const grantCount = async () => {
    const [r] = await t.sql<{ n: number }[]>`select count(*)::int as n from role_permissions`;
    return r!.n;
  };

  it('cria os quatro papéis; só Admin e Convidado são de sistema', async () => {
    const roles = await t.sql`select id, name, system_key from roles order by id`;
    expect([...roles]).toEqual([
      { id: ADMIN_ROLE_ID, name: 'Admin', system_key: 'admin' },
      { id: GUEST_ROLE_ID, name: 'Convidado', system_key: 'guest' },
      { id: MANAGER_ROLE_ID, name: 'Gestor', system_key: null },
      { id: MEMBER_ROLE_ID, name: 'Membro', system_key: null },
    ]);
  });

  it('sincroniza o catálogo uma única vez, mesmo com réplicas simultâneas', async () => {
    const [a, b] = await Promise.all([syncCorePermissions(t.sql), syncCorePermissions(t.sql)]);
    expect([...a, ...b].sort()).toEqual(allKeys);
    const grants = await grantCount();
    expect(await syncCorePermissions(t.sql)).toEqual([]);
    expect(await grantCount()).toBe(grants);
  });

  it('cada papel recebe a matriz; sem papel vale o Convidado', async () => {
    expect(await permissionsOfRoles(t.sql, [ADMIN_ROLE_ID])).toEqual(allKeys);
    expect(await permissionsOfRoles(t.sql, [MANAGER_ROLE_ID])).toEqual(keysOf('manager'));
    expect(await permissionsOfRoles(t.sql, [MEMBER_ROLE_ID])).toEqual(keysOf('member'));
    expect(await permissionsOfRoles(t.sql, [GUEST_ROLE_ID])).toEqual(keysOf('guest'));
    expect(await permissionsOfRoles(t.sql, [])).toEqual(keysOf('guest'));
  });

  it('soma os papéis recebidos', async () => {
    expect(await permissionsOfRoles(t.sql, [GUEST_ROLE_ID, MEMBER_ROLE_ID])).toEqual(
      [...new Set([...keysOf('guest'), ...keysOf('member')])].sort(),
    );
  });

  it('o Admin não depende de role_permissions e alcança permissões de plugin', async () => {
    const [r] = await t.sql`
      select count(*)::int as n from role_permissions where role_id = ${ADMIN_ROLE_ID}`;
    expect(r!['n']).toBe(0);
    await t.sql`insert into permissions (key, resource, action, label, description, source)
      values ('demo.report:view', 'demo.report', 'view', 'Ver', 'Ver', 'demo')`;
    expect(await permissionsOfRoles(t.sql, [ADMIN_ROLE_ID])).toContain('demo.report:view');
    expect(await permissionsOfRoles(t.sql, [MANAGER_ROLE_ID])).not.toContain('demo.report:view');
  });

  it('preserva o configurado, concede a permissão nova e desativa a removida', async () => {
    await t.sql`delete from role_permissions
      where role_id = ${MEMBER_ROLE_ID} and permission_key = 'swap:create'`;
    const catalog: PermissionDefinition[] = [
      ...CORE_PERMISSIONS.filter((p) => p.key !== 'audit:view').map((p) =>
        p.key === 'swap:create' ? { ...p, label: 'Novo texto' } : p,
      ),
      { key: 'demo:run', label: 'Rodar', description: 'Rodar.', defaultRoles: ['member'] },
    ];
    expect(await syncCorePermissions(t.sql, catalog)).toEqual(['demo:run']);
    const member = await permissionsOfRoles(t.sql, [MEMBER_ROLE_ID]);
    expect(member).toContain('demo:run');
    expect(member).not.toContain('swap:create');
    const [edited] = await t.sql`select label from permissions where key = 'swap:create'`;
    expect(edited!['label']).toBe('Novo texto');
    expect(await permissionsOfRoles(t.sql, [ADMIN_ROLE_ID])).not.toContain('audit:view');
    // Permissão de plugin não é desativada pela sincronização do core.
    expect(await permissionsOfRoles(t.sql, [ADMIN_ROLE_ID])).toContain('demo.report:view');

    await syncCorePermissions(t.sql);
    // audit:view é Admin-only: ao voltar ao catálogo, o Admin (que calcula todas) volta a tê-la.
    expect(await permissionsOfRoles(t.sql, [ADMIN_ROLE_ID])).toContain('audit:view');
  });

  it('um papel padrão excluído não impede a sincronização', async () => {
    await t.sql`delete from roles where id = ${MEMBER_ROLE_ID}`;
    await expect(
      syncCorePermissions(t.sql, [
        ...CORE_PERMISSIONS,
        { key: 'demo:stop', label: 'Parar', description: 'Parar.', defaultRoles: ['member'] },
      ]),
    ).resolves.toEqual(['demo:stop']);
  });
});
