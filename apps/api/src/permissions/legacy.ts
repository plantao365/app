// shortcut: deriva o `Role` antigo de `role_id` enquanto a autorização compara papéis;
// a #102 passa a decidir por permissões e remove este arquivo. Papel personalizado ainda não
// pode ser criado, então só os quatro da migração são tratados.
import type { Sql } from '../db.js';
import { ADMIN_ROLE_ID, MANAGER_ROLE_ID, MEMBER_ROLE_ID } from './types.js';

/** Papel global ('manager' | 'member' | 'guest') do usuário de alias `u` na consulta. */
export const legacyUserRole = (sql: Sql) => sql`
  case
    when u.role_id in (${ADMIN_ROLE_ID}, ${MANAGER_ROLE_ID}) then 'manager'
    when u.role_id = ${MEMBER_ROLE_ID} then 'member'
    when exists (select 1 from team_members lm
      where lm.user_id = u.id and lm.role_id = ${MANAGER_ROLE_ID}) then 'manager'
    when exists (select 1 from team_members lm where lm.user_id = u.id) then 'member'
    else 'guest'
  end`;

/** Papel ('manager' | 'member') do vínculo de alias `m` em `team_members`. */
export const legacyMemberRole = (sql: Sql) =>
  sql`case when m.role_id = ${MANAGER_ROLE_ID} then 'manager' else 'member' end`;

export const memberRoleId = (role: 'manager' | 'member'): string =>
  role === 'manager' ? MANAGER_ROLE_ID : MEMBER_ROLE_ID;
