import { ROLE_OPTIONS } from '../members/types';
import type { TeamRole } from '../members/types';

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  active: boolean;
  role: TeamRole;
  participatesInRotation: boolean;
}

export const roleLabel = (role: TeamRole): string =>
  ROLE_OPTIONS.find((o) => o.value === role)?.label ?? role;

export const sortTeamMembers = (list: TeamMember[]): TeamMember[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
