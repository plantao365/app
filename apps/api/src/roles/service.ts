import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import type { AuthUser } from '../auth/index.js';
import type { Sql } from '../db.js';
import { ADMIN_ROLE_ID } from '../permissions/index.js';
import type { PermissionGroupDto, RoleDto, RoleInput } from './types.js';

export class RolesError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Chave `recurso:ação`; em plugin, `<pluginId>.recurso:ação`. */
const PERMISSION_KEY = /^[a-z0-9][a-z0-9.-]*:[a-z0-9-]+$/;

export const roleInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome obrigatório').max(100, 'Nome muito longo'),
    description: z.string().trim().max(500, 'Descrição muito longa').default(''),
    permissions: z
      .array(z.string().regex(PERMISSION_KEY, 'Permissão inválida'))
      .max(1000)
      .transform((keys) => [...new Set(keys)].sort()),
    isDefault: z.boolean().optional(),
  })
  .strict();

interface RoleRow {
  id: string;
  name: string;
  description: string;
  systemKey: 'admin' | 'guest' | null;
  isDefault: boolean;
  usageCount: number;
}

const ROLE_COLUMNS = (sql: Sql) => sql`
  r.id, r.name, r.description, r.system_key as "systemKey",
  r.is_default as "isDefault",
  ((select count(*) from users u where u.role_id = r.id)
    + (select count(*) from team_members m where m.role_id = r.id))::int as "usageCount"`;

/** Permissões ativas por papel; o Admin recebe todas (não tem linhas em `role_permissions`). */
async function permissionsByRole(db: Sql, roleIds: string[]): Promise<Map<string, string[]>> {
  const rows = await db<{ roleId: string; key: string }[]>`
    select rp.role_id as "roleId", rp.permission_key as key
    from role_permissions rp join permissions p on p.key = rp.permission_key and p.active
    where rp.role_id = any(${roleIds}::uuid[])
    order by rp.permission_key collate "C"`;
  const all = await db<{ key: string }[]>`
    select key from permissions where active order by key collate "C"`;
  const map = new Map<string, string[]>(roleIds.map((id) => [id, []]));
  for (const r of rows) map.get(r.roleId)!.push(r.key);
  map.set(
    ADMIN_ROLE_ID,
    all.map((p) => p.key),
  );
  return map;
}

const toDto = (r: RoleRow, permissions: string[]): RoleDto => ({ ...r, permissions });

export async function listRoles(db: Sql): Promise<RoleDto[]> {
  const rows = await db<RoleRow[]>`
    select ${ROLE_COLUMNS(db)} from roles r
    order by case r.system_key when 'admin' then 0 when 'guest' then 1 else 2 end,
      lower(r.name), r.id`;
  const perms = await permissionsByRole(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => toDto(r, perms.get(r.id) ?? []));
}

export async function getRole(db: Sql, id: string): Promise<RoleDto> {
  const [row] = await db<RoleRow[]>`select ${ROLE_COLUMNS(db)} from roles r where r.id = ${id}`;
  if (!row) throw new RolesError(404, 'role_not_found', 'Papel não encontrado');
  return toDto(row, (await permissionsByRole(db, [id])).get(id) ?? []);
}

/** Catálogo ativo para consulta, agrupado por origem (core primeiro) e recurso. */
export async function listPermissions(db: Sql): Promise<PermissionGroupDto[]> {
  const rows = await db<
    {
      key: string;
      resource: string;
      action: string;
      label: string;
      description: string;
      source: string;
    }[]
  >`
    select key, resource, action, label, description, source from permissions
    where active
    order by (source <> 'core'), source collate "C", resource collate "C", key collate "C"`;
  const groups: PermissionGroupDto[] = [];
  for (const p of rows) {
    let group = groups.find((g) => g.source === p.source);
    if (!group) groups.push((group = { source: p.source, resources: [] }));
    let res = group.resources.find((r) => r.resource === p.resource);
    if (!res) group.resources.push((res = { resource: p.resource, permissions: [] }));
    res.permissions.push({
      key: p.key,
      action: p.action,
      label: p.label,
      description: p.description,
    });
  }
  return groups;
}

const isAdmin = (actor: AuthUser): boolean => actor.globalRoleId === ADMIN_ROLE_ID;

/** Chaves que o ator não tem na equipe ativa (sem escalada: só concede o que possui). */
const notHeldBy = (actor: AuthUser, keys: readonly string[]): string[] =>
  keys.filter((k) => !actor.permissions.includes(k));

const escalation = (missing: string[]) =>
  new RolesError(403, 'privilege_escalation', 'Você não pode conceder permissões que não possui', {
    missing,
  });

async function assertActiveKeys(tx: Sql, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  const found = await tx<{ key: string }[]>`
    select key from permissions where active and key = any(${[...keys]}::text[])`;
  const known = new Set(found.map((f) => f.key));
  const unknown = keys.filter((k) => !known.has(k));
  if (unknown.length > 0) {
    throw new RolesError(400, 'unknown_permission', 'Permissão inexistente no catálogo', {
      unknown,
    });
  }
}

const isUniqueViolation = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';

const NAME_IN_USE = () =>
  new RolesError(409, 'role_name_in_use', 'Já existe um papel com este nome');

async function assertNameFree(tx: Sql, name: string, exceptId?: string): Promise<void> {
  const [dup] = await tx`
    select 1 from roles where lower(name) = lower(${name}) and id is distinct from ${exceptId ?? null}::uuid`;
  if (dup) throw NAME_IN_USE();
}

/**
 * Assume (`true`) ou recusa abandonar (`false` no atual) o papel padrão. Omitido ou igual ao
 * estado atual não muda nada. Quem define o padrão concede as permissões dele a todos que não têm
 * papel, então vale a regra de escalada: só com as permissões do papel.
 */
async function applyDefault(
  tx: Sql,
  actor: AuthUser,
  roleId: string,
  wasDefault: boolean,
  requested: boolean | undefined,
  permissions: readonly string[],
): Promise<void> {
  if (requested === undefined || requested === wasDefault) return;
  if (!requested) {
    throw new RolesError(
      409,
      'default_required',
      'Defina outro papel como padrão para que este deixe de ser o padrão',
    );
  }
  const missing = notHeldBy(actor, permissions);
  if (missing.length > 0) throw escalation(missing);
  const [previous] = await tx<{ id: string }[]>`select id from roles where is_default`;
  await tx`update roles set is_default = false where is_default`;
  await tx`update roles set is_default = true, updated_at = now() where id = ${roleId}`;
  await recordAudit(tx, {
    actorId: actor.id,
    action: 'set_default',
    entityType: 'role',
    entityId: roleId,
    before: { defaultRoleId: previous?.id ?? null },
    after: { defaultRoleId: roleId },
  });
}

const snapshot = (name: string, description: string, permissions: string[]) => ({
  name,
  description,
  permissions,
});

export async function createRole(db: Sql, actor: AuthUser, input: RoleInput): Promise<RoleDto> {
  try {
    const id = await db.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      await assertNameFree(tx, input.name);
      await assertActiveKeys(tx, input.permissions);
      const missing = notHeldBy(actor, input.permissions);
      if (missing.length > 0) throw escalation(missing);
      const [role] = await tx<{ id: string }[]>`
        insert into roles (name, description) values (${input.name}, ${input.description})
        returning id`;
      if (input.permissions.length > 0) {
        await tx`
          insert into role_permissions (role_id, permission_key)
          select ${role!.id}, unnest(${input.permissions}::text[])`;
      }
      await recordAudit(tx, {
        actorId: actor.id,
        action: 'create',
        entityType: 'role',
        entityId: role!.id,
        after: snapshot(input.name, input.description, input.permissions),
      });
      await applyDefault(tx, actor, role!.id, false, input.isDefault, input.permissions);
      return role!.id;
    });
    return await getRole(db, id);
  } catch (err) {
    throw isUniqueViolation(err) ? NAME_IN_USE() : err;
  }
}

/** Lê e trava o papel; Admin não se altera nem se exclui. */
async function lockRole(tx: Sql, id: string) {
  const [role] = await tx<
    {
      id: string;
      name: string;
      description: string;
      systemKey: 'admin' | 'guest' | null;
      isDefault: boolean;
    }[]
  >`
    select id, name, description, system_key as "systemKey", is_default as "isDefault"
    from roles where id = ${id} for update`;
  if (!role) throw new RolesError(404, 'role_not_found', 'Papel não encontrado');
  if (role.systemKey === 'admin') {
    throw new RolesError(409, 'role_immutable', 'O papel Admin não pode ser alterado nem excluído');
  }
  return role;
}

const currentPermissions = async (tx: Sql, id: string): Promise<string[]> =>
  (
    await tx<{ key: string }[]>`
      select permission_key as key from role_permissions where role_id = ${id}
      order by permission_key collate "C"`
  ).map((r) => r.key);

export async function updateRole(
  db: Sql,
  actor: AuthUser,
  id: string,
  input: RoleInput,
): Promise<RoleDto> {
  try {
    await db.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const before = await lockRole(tx, id);
      await assertNameFree(tx, input.name, id);
      await assertActiveKeys(tx, input.permissions);
      const beforePerms = await currentPermissions(tx, id);
      const added = input.permissions.filter((k) => !beforePerms.includes(k));
      const removed = beforePerms.filter((k) => !input.permissions.includes(k));
      // Só o que entra conta como concessão: remover permissão que o ator não tem é permitido.
      const missing = notHeldBy(actor, added);
      if (missing.length > 0) throw escalation(missing);

      const fieldsChanged = before.name !== input.name || before.description !== input.description;
      if (fieldsChanged) {
        await tx`
          update roles set name = ${input.name}, description = ${input.description},
            updated_at = now()
          where id = ${id}`;
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'update',
          entityType: 'role',
          entityId: id,
          before: { name: before.name, description: before.description },
          after: { name: input.name, description: input.description },
        });
      }
      if (added.length > 0 || removed.length > 0) {
        await tx`delete from role_permissions where role_id = ${id}`;
        if (input.permissions.length > 0) {
          await tx`
            insert into role_permissions (role_id, permission_key)
            select ${id}, unnest(${input.permissions}::text[])`;
        }
        await tx`update roles set updated_at = now() where id = ${id}`;
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'update_permissions',
          entityType: 'role',
          entityId: id,
          before: { permissions: beforePerms },
          after: { permissions: input.permissions, added, removed },
        });
      }
      await applyDefault(tx, actor, id, before.isDefault, input.isDefault, input.permissions);
    });
  } catch (err) {
    throw isUniqueViolation(err) ? NAME_IN_USE() : err;
  }
  return getRole(db, id);
}

export async function deleteRole(db: Sql, actor: AuthUser, id: string): Promise<void> {
  await db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const role = await lockRole(tx, id);
    if (role.systemKey === 'guest') {
      throw new RolesError(409, 'role_protected', 'O papel Convidado não pode ser excluído');
    }
    if (role.isDefault) {
      throw new RolesError(
        409,
        'role_default',
        'O papel padrão não pode ser excluído; defina outro papel como padrão antes',
      );
    }
    const [usage] = await tx<{ users: number; teamMembers: number }[]>`
      select (select count(*) from users where role_id = ${id})::int as users,
        (select count(*) from team_members where role_id = ${id})::int as "teamMembers"`;
    const total = usage!.users + usage!.teamMembers;
    if (total > 0) {
      throw new RolesError(
        409,
        'role_in_use',
        `O papel está em uso por ${total} vínculo(s) e não pode ser excluído`,
        { usageCount: total, users: usage!.users, teamMembers: usage!.teamMembers },
      );
    }
    const permissions = await currentPermissions(tx, id);
    await tx`delete from roles where id = ${id}`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'delete',
      entityType: 'role',
      entityId: id,
      before: snapshot(role.name, role.description, permissions),
    });
  });
}

/**
 * Atribuição de papel sem escalada de privilégio: só Admin atribui Admin e, nos demais papéis,
 * o ator precisa ter todas as permissões que o papel concede. Trava o papel (`for share`) para
 * não correr contra a exclusão dele.
 */
export async function assertCanAssignRole(tx: Sql, actor: AuthUser, roleId: string): Promise<void> {
  const [role] = await tx<{ systemKey: 'admin' | 'guest' | null }[]>`
    select system_key as "systemKey" from roles where id = ${roleId} for share`;
  if (!role) throw new RolesError(404, 'role_not_found', 'Papel não encontrado');
  if (role.systemKey === 'admin') {
    if (!isAdmin(actor)) {
      throw new RolesError(403, 'admin_only', 'Só um Admin pode atribuir o papel Admin');
    }
    return;
  }
  const granted = await currentPermissions(tx, roleId);
  const missing = notHeldBy(actor, granted);
  if (missing.length > 0) throw escalation(missing);
}

/** Quem hoje é Admin (papel global ou do vínculo) só é alterado por outro Admin. */
export async function assertCanChangeRoleFrom(
  tx: Sql,
  actor: AuthUser,
  currentRoleId: string | null,
): Promise<void> {
  if (currentRoleId !== ADMIN_ROLE_ID || isAdmin(actor)) return;
  throw new RolesError(403, 'admin_only', 'Só um Admin pode alterar o papel de um Admin');
}
