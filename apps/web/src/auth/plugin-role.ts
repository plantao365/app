// shortcut: o SDK de plugins (#106) ainda fala 'manager' | 'member' | 'guest'. O nome é derivado das
// permissões do core (mesmo critério da API) só para os plugins; nenhuma tela do core o usa.
// Remover quando o SDK declarar permissões.
import type { Role } from '@plantao365/web-sdk';
import { useAuth } from './AuthContext';
import type { PermissionKey } from './permissions';

/** Permissão que o core exige para o papel mínimo declarado por uma rota ou menu de plugin. */
export const PLUGIN_ROLE_PERMISSION: Record<Role, PermissionKey> = {
  guest: 'schedule:view',
  member: 'plugin:use',
  manager: 'team-member:edit',
};

export const compatRole = (permissions: readonly string[]): Role => {
  if (permissions.includes('team-member:edit')) return 'manager';
  return permissions.includes('schedule:view-own') ? 'member' : 'guest';
};

/** Papel no vocabulário do SDK de plugins; nulo sem sessão. */
export function useRole(): Role | null {
  const { user } = useAuth();
  return user ? compatRole(user.permissions ?? []) : null;
}
