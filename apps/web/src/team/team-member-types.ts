import type { RoleOption } from '../members/RoleSelect';
import { ROLE_OPTIONS } from '../members/types';
import type { TeamRole } from '../members/types';

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  active: boolean;
  role: TeamRole;
  roleId?: string;
  participatesInRotation: boolean;
}

/** Nome do papel cadastrado do vínculo; sem a lista de papéis, Gestor/Membro. */
export const roleLabel = (member: TeamMember, roles: RoleOption[] | null): string =>
  roles?.find((r) => r.id === member.roleId)?.name ??
  ROLE_OPTIONS.find((o) => o.value === member.role)?.label ??
  member.role;

export const sortTeamMembers = (list: TeamMember[]): TeamMember[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
