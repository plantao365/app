import type { Fragment } from 'postgres';
import type { Sql } from '../db.js';
import { CORE_PERMISSIONS, type CorePermissionKey } from './catalog.js';
import {
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  MEMBER_ROLE_ID,
  type DefaultRole,
  type PermissionDefinition,
} from './types.js';

const ROLE_IDS: Record<DefaultRole, string> = {
  guest: GUEST_ROLE_ID,
  member: MEMBER_ROLE_ID,
  manager: MANAGER_ROLE_ID,
};

/**
 * Grava o catálogo do core no banco (idempotente, seguro entre réplicas). Permissão nova entra
 * com as concessões padrão; as já conhecidas só atualizam os textos, preservando o que foi
 * configurado nos papéis; a que saiu do código fica inativa. Retorna as chaves novas.
 */
export async function syncCorePermissions(
  db: Sql,
  catalog: readonly PermissionDefinition[] = CORE_PERMISSIONS,
): Promise<string[]> {
  const rows = catalog.map((p) => {
    const [resource, action] = p.key.split(':') as [string, string];
    return {
      key: p.key,
      resource,
      action,
      label: p.label,
      description: p.description,
      source: 'core',
    };
  });
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    await tx`select pg_advisory_xact_lock(hashtext('permissions:core'))`;
    const inserted = await tx<{ key: string }[]>`
      insert into permissions ${tx(rows)} on conflict (key) do nothing returning key`;
    const added = new Set(inserted.map((r) => r.key));
    const grants = catalog
      .filter((p) => added.has(p.key))
      .flatMap((p) => p.defaultRoles.map((role) => ({ roleId: ROLE_IDS[role], key: p.key })));
    // O join ignora papel padrão (Gestor ou Membro) que tenha sido excluído.
    await tx`
      insert into role_permissions (role_id, permission_key)
      select g.role_id, g.key
      from unnest(${grants.map((g) => g.roleId)}::uuid[], ${grants.map((g) => g.key)}::text[])
        as g(role_id, key)
      join roles r on r.id = g.role_id
      on conflict do nothing`;
    await tx`
      insert into permissions ${tx(rows)}
      on conflict (key) do update
      set label = excluded.label, description = excluded.description, active = true`;
    await tx`
      update permissions set active = false
      where source = 'core' and key <> all(${rows.map((r) => r.key)}::text[])`;
    return [...added].sort();
  });
}

/**
 * Condição SQL: algum dos papéis (colunas ou ids em `roleIds`, ex.: `m.role_id, u.role_id`)
 * concede a permissão. É a versão para consultas de {@link permissionsOfRoles}, sem o Convidado
 * implícito: serve para achar quem tem a permissão em uma equipe.
 */
export const rolesGrant = (sql: Sql, key: CorePermissionKey, roleIds: Fragment) => sql`
  exists (
    select 1 from roles gr
    join permissions gp on gp.key = ${key} and gp.active
    where gr.id in (${roleIds})
      and (gr.system_key = 'admin' or exists (
        select 1 from role_permissions grp
        where grp.role_id = gr.id and grp.permission_key = gp.key)))`;

/** Permissões somadas de todos os papéis do usuário (global e de cada equipe aceita). */
export async function permissionsOfUser(db: Sql, userId: string): Promise<string[]> {
  const rows = await db<{ roleId: string }[]>`
    select role_id as "roleId" from users where id = ${userId} and role_id is not null
    union
    select role_id from team_members where user_id = ${userId} and status = 'accepted'`;
  return permissionsOfRoles(
    db,
    rows.map((r) => r.roleId),
  );
}

/**
 * Papel padrão (`roles.is_default`), aplicado a quem não tem papel. Se nenhum estiver marcado ou
 * a leitura falhar, vale o Convidado: ninguém fica sem papel.
 */
export async function defaultRoleId(db: Sql): Promise<string> {
  try {
    const [row] = await db<{ id: string }[]>`select id from roles where is_default limit 1`;
    return row?.id ?? GUEST_ROLE_ID;
  } catch {
    return GUEST_ROLE_ID;
  }
}

/**
 * Permissões ativas concedidas pelo conjunto de papéis (união). Sem papel nenhum vale o papel
 * padrão. O Admin tem todas, inclusive as de plugins, sem linhas em `role_permissions`.
 */
export async function permissionsOfRoles(db: Sql, roleIds: readonly string[]): Promise<string[]> {
  const ids = roleIds.length > 0 ? [...roleIds] : [await defaultRoleId(db)];
  const rows = await db<{ key: string }[]>`
    select p.key from permissions p
    where p.active and (
      exists (select 1 from roles r where r.id = any(${ids}::uuid[]) and r.system_key = 'admin')
      or exists (
        select 1 from role_permissions rp
        where rp.permission_key = p.key and rp.role_id = any(${ids}::uuid[])))
    order by p.key collate "C"`; // mesma ordem em qualquer collation do banco
  return rows.map((r) => r.key);
}
