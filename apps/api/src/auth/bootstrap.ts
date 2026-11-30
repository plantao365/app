import type { Sql } from '../db.js';
import { recordAudit } from '../audit/index.js';
import { ADMIN_ROLE_ID, MANAGER_ROLE_ID } from '../permissions/index.js';

interface ExistingRow {
  id: string;
  /** Já tem o papel de Gestor ou Admin, global ou em algum vínculo. */
  manager: boolean;
  active: boolean;
}

/**
 * Garante que os e-mails informados existam como gestores ativos: cria o usuário ausente,
 * promove quem é membro e reativa quem está inativo, mantendo os demais campos. Cada mudança
 * é auditada (ator nulo = sistema); quem já era gestor ativo não é tocado, então reinícios
 * são idempotentes. Retorna os e-mails criados ou ajustados.
 */
export async function bootstrapManagers(db: Sql, emails: readonly string[]): Promise<string[]> {
  const changed: string[] = [];
  for (const email of new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))) {
    const didChange = await db.begin(async (tx) => {
      const roleIds = [ADMIN_ROLE_ID, MANAGER_ROLE_ID];
      const [existing] = await tx<ExistingRow[]>`
        select u.id, u.active,
          (coalesce(u.role_id = any(${roleIds}::uuid[]), false) or exists (
            select 1 from team_members m
            where m.user_id = u.id and m.status = 'accepted'
              and m.role_id = any(${roleIds}::uuid[]))) as manager
        from users u where u.email = ${email} for update`;
      if (!existing) {
        const [row] = await tx<{ id: string }[]>`
          insert into users (email, name, role_id, active, participates_in_rotation)
          values (${email}, ${email.split('@')[0] ?? email}, ${MANAGER_ROLE_ID}, true, false)
          returning id`;
        await recordAudit(tx, {
          actorId: null,
          action: 'create',
          entityType: 'user',
          entityId: row!.id,
          after: { email, role: 'manager', active: true },
          reason: 'bootstrap MANAGER_EMAILS',
        });
        return true;
      }
      if (existing.manager && existing.active) return false;
      // Quem é Admin continua Admin.
      await tx`update users set active = true, updated_at = now(),
          role_id = case when role_id = ${ADMIN_ROLE_ID} then role_id else ${MANAGER_ROLE_ID}::uuid end
        where id = ${existing.id}`;
      await tx`update team_members set role_id = ${MANAGER_ROLE_ID} where user_id = ${existing.id}`;
      await recordAudit(tx, {
        actorId: null,
        action: 'update',
        entityType: 'user',
        entityId: existing.id,
        before: { manager: existing.manager, active: existing.active },
        after: { manager: true, active: true },
        reason: 'bootstrap MANAGER_EMAILS',
      });
      return true;
    });
    // Gestor sem equipe não acessa nada: entra na equipe mais antiga (a padrão da migração).
    await db`
      insert into team_members (team_id, user_id, role_id, participates_in_rotation)
      select (select id from teams order by created_at, id limit 1), u.id, ${MANAGER_ROLE_ID}, false
      from users u
      where u.email = ${email}
        and not exists (select 1 from team_members m where m.user_id = u.id)
      on conflict do nothing`;
    // Com equipe, o acesso vem do vínculo; o papel global de gestor valeria em todas elas.
    await db`
      update users u set role_id = null
      where u.email = ${email} and u.role_id = ${MANAGER_ROLE_ID}
        and exists (select 1 from team_members m
          where m.user_id = u.id and m.status = 'accepted')`;
    if (didChange) changed.push(email);
  }
  return changed;
}
