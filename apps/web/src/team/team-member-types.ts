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
  participatesInRotation: boolean;
  status: InvitationStatus;
  /** Primeira data (AAAA-MM-DD) em que a pessoa vale na equipe; nulo = desde sempre. */
  joinedAt: string | null;
}

export const roleLabel = (role: TeamRole): string =>
  ROLE_OPTIONS.find((o) => o.value === role)?.label ?? role;

export const STATUS_OPTIONS: { value: InvitationStatus; label: string; icon: string }[] = [
  { value: 'accepted', label: 'Aceito', icon: '✓' },
  { value: 'pending', label: 'Pendente', icon: '…' },
  { value: 'declined', label: 'Recusado', icon: '✗' },
];

export const statusLabel = (status: InvitationStatus): string =>
  STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status;

/** Data de ingresso como DD/MM/AAAA; "Desde o início" quando não há data. */
export const formatJoinedAt = (iso: string | null): string =>
  iso ? iso.split('-').reverse().join('/') : 'Desde o início';

/** Hoje no formato AAAA-MM-DD (data local), padrão da data de ingresso de um novo convite. */
export const todayIso = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const sortTeamMembers = (list: TeamMember[]): TeamMember[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
