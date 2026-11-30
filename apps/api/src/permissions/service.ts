import type { Sql } from '../db.js';
import { CORE_PERMISSIONS } from './catalog.js';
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
 * Permissões ativas concedidas pelo conjunto de papéis (união). Sem papel nenhum vale o
 * Convidado. O Admin tem todas, inclusive as de plugins, sem linhas em `role_permissions`.
 */
export async function permissionsOfRoles(db: Sql, roleIds: readonly string[]): Promise<string[]> {
  const ids = roleIds.length > 0 ? [...roleIds] : [GUEST_ROLE_ID];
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
