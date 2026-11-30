// shortcut: o web (#104), o SDK de plugins (#106) e o vínculo de membros (#103) ainda falam
// 'manager' | 'member' | 'guest'. O nome é derivado das permissões e nunca decide acesso no core;
// remover quando essas três não precisarem mais dele.
import { TEAM_ADMIN_PERMISSION, type CorePermissionKey } from './catalog.js';
import { MANAGER_ROLE_ID, MEMBER_ROLE_ID } from './types.js';

export type Role = 'manager' | 'member' | 'guest';
export type MemberRole = 'manager' | 'member';

/** Permissão que representa cada nome antigo; sem nenhuma delas, 'guest'. */
export const ROLE_MARKERS = {
  manager: TEAM_ADMIN_PERMISSION,
  member: 'schedule:view-own',
} as const satisfies Record<MemberRole, CorePermissionKey>;

export const compatRole = (permissions: readonly string[]): Role => {
  if (permissions.includes(ROLE_MARKERS.manager)) return 'manager';
  return permissions.includes(ROLE_MARKERS.member) ? 'member' : 'guest';
};

/** Papel gravado no vínculo quando a API recebe 'manager' ou 'member'. */
export const memberRoleId = (role: MemberRole): string =>
  ({ manager: MANAGER_ROLE_ID, member: MEMBER_ROLE_ID })[role];
