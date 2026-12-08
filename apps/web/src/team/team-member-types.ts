import { formatDate } from '@plantao365/web-sdk';
import type { RoleOption } from '../members/RoleSelect';
import { ROLE_OPTIONS } from '../members/types';
import type { TeamRole } from '../members/types';

/** Convite para a equipe: só quem aceitou entra em escala e trocas. */
export type InvitationStatus = 'pending' | 'accepted' | 'declined';

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  active: boolean;
  role: TeamRole;
  roleId?: string;
  participatesInRotation: boolean;
  status: InvitationStatus;
  /** Primeira data (AAAA-MM-DD) em que a pessoa vale na equipe; nulo = desde sempre. */
  joinedAt: string | null;
}

/** Nome do papel cadastrado do vínculo; sem a lista de papéis, Gestor/Membro. */
export const roleLabel = (
  member: Pick<TeamMember, 'role' | 'roleId'>,
  roles: RoleOption[] | null,
): string =>
  roles?.find((r) => r.id === member.roleId)?.name ??
  ROLE_OPTIONS.find((o) => o.value === member.role)?.label ??
  member.role;

export const STATUS_OPTIONS: { value: InvitationStatus; label: string; icon: string }[] = [
  { value: 'accepted', label: 'Aceito', icon: '✓' },
  { value: 'pending', label: 'Pendente', icon: '…' },
  { value: 'declined', label: 'Recusado', icon: '✗' },
];

export const statusLabel = (status: InvitationStatus): string =>
  STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status;

/** Data de ingresso como DD/MM/AAAA; "Desde o início" quando não há data. */
export const formatJoinedAt = (iso: string | null): string =>
  iso ? formatDate(iso) : 'Desde o início';

/** Hoje no formato AAAA-MM-DD (data local), padrão da data de ingresso de um novo convite. */
export const todayIso = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const sortTeamMembers = (list: TeamMember[]): TeamMember[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
