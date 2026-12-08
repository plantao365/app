export interface TeamParameters {
  allowConsecutiveShifts: boolean;
  includePendingMembers: boolean;
  generationWindowDays: number;
}

export const GENERATION_WINDOW_MIN_DAYS = 1;
export const GENERATION_WINDOW_MAX_DAYS = 365;

export const AUDIT_RETENTION_MIN_DAYS = 1;
export const AUDIT_RETENTION_MAX_DAYS = 365;
export const AUDIT_RETENTION_DEFAULT_DAYS = 90;

/** Valores exibidos na listagem: parâmetros da equipe + retenção global da auditoria. */
export interface ParameterValues extends TeamParameters {
  auditRetentionDays: number;
}

export const CONSECUTIVE_SHIFTS_KEY = 'consecutive-shifts';
export const PENDING_MEMBERS_KEY = 'pending-members';
export const GENERATION_WINDOW_KEY = 'generation-window';
export const AUDIT_RETENTION_KEY = 'audit-retention';

/** Carrega todos os valores de parâmetros (equipe + retenção da auditoria). */
export async function fetchParameterValues(
  get: <T>(url: string, signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
): Promise<ParameterValues> {
  const [team, retention] = await Promise.all([
    get<TeamParameters>('/api/parameters', signal),
    get<{ days: number }>('/api/parameters/audit-retention', signal),
  ]);
  return { ...team, auditRetentionDays: retention.days };
}

export interface ParameterDef {
  key: string;
  name: string;
  description: string;
  /** Texto do valor atual exibido na listagem. */
  valueLabel: (p: ParameterValues) => string;
}

export const PARAMETER_DEFS: ParameterDef[] = [
  {
    key: CONSECUTIVE_SHIFTS_KEY,
    name: 'Mesma pessoa em dias seguidos',
    description: 'Define se a mesma pessoa pode ser escalada no sobreaviso em dois dias seguidos.',
    valueLabel: (p) => (p.allowConsecutiveShifts ? 'Permitido' : 'Não permitido'),
  },
  {
    key: PENDING_MEMBERS_KEY,
    name: 'Considerar convites pendentes na escala',
    description:
      'Define se membros que ainda não aceitaram o convite para a equipe entram na geração da escala de plantão.',
    valueLabel: (p) => (p.includePendingMembers ? 'Sim' : 'Não'),
  },
  {
    key: GENERATION_WINDOW_KEY,
    name: 'Janela de geração da escala',
    description:
      'Quantos dias à frente, a partir de hoje, a escala pode ser gerada. A data final do período não pode passar desse limite.',
    valueLabel: (p) => `${p.generationWindowDays} ${p.generationWindowDays === 1 ? 'dia' : 'dias'}`,
  },
  {
    key: AUDIT_RETENTION_KEY,
    name: 'Retenção do histórico de auditoria',
    description:
      'Dias em que o histórico de auditoria (Gestão > Auditoria) é mantido; registros mais antigos são excluídos. Vale para todas as equipes.',
    valueLabel: (p) => `${p.auditRetentionDays} ${p.auditRetentionDays === 1 ? 'dia' : 'dias'}`,
  },
];
