export interface ApiToken {
  id: string;
  name: string;
  /** null = token antigo, baseado em papel. */
  ownerId: string | null;
  ownerName: string | null;
  permissions: string[] | null;
  roleName: string | null;
  teamIds: string[];
  teamNames: string[];
  hint: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface ApiTokenPermission {
  key: string;
  resource: string;
  action: string;
  label: string;
}

export interface ApiTokenOptions {
  teams: { id: string; name: string; roleName: string; permissions: string[] }[];
  permissions: ApiTokenPermission[];
}

export type ApiTokenStatus = 'active' | 'expired';

export const STATUS_LABEL: Record<ApiTokenStatus, string> = {
  active: 'Ativo',
  expired: 'Expirado',
};

export const EXPIRY_DAYS = [30, 90, 180, 365];

/** Assunto de cada recurso; o de plugin, sem nome aqui, aparece pelo id. */
export const RESOURCE_LABEL: Record<string, string> = {
  schedule: 'Escala',
  'work-hours': 'Horários',
  'shift-exception': 'Exceções de horário',
  swap: 'Trocas',
  balance: 'Saldo',
  'balance-adjustment': 'Ajustes de saldo',
  team: 'Equipes',
  'team-member': 'Membros da equipe',
  member: 'Cadastro de membros',
  profile: 'Perfil',
  holiday: 'Feriados',
  unavailability: 'Férias e exceções',
  'collective-vacation': 'Férias coletivas',
  preference: 'Preferências',
  audit: 'Auditoria',
  parameter: 'Parâmetros',
  mcp: 'Servidor MCP',
  plugin: 'Plugins',
  role: 'Papéis',
  'system-warning': 'Avisos do sistema',
  'system-version': 'Versão do sistema',
};

export const isRead = (permission: { action: string }) => permission.action.startsWith('view');

// A API devolve o texto do Postgres ("2026-01-31 12:00:00+00"), que não é ISO 8601.
export const parseTokenDate = (value: string) =>
  new Date(value.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));

export const statusOf = (token: Pick<ApiToken, 'expiresAt'>, now = new Date()): ApiTokenStatus =>
  token.expiresAt && parseTokenDate(token.expiresAt) <= now ? 'expired' : 'active';
