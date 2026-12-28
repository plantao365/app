export interface ApiToken {
  id: string;
  name: string;
  roleId: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface ApiTokenRole {
  id: string;
  name: string;
}

export type ApiTokenStatus = 'active' | 'expired';

export const STATUS_LABEL: Record<ApiTokenStatus, string> = {
  active: 'Ativo',
  expired: 'Expirado',
};

export const MAX_EXPIRES_DAYS = 3650;

// A API devolve o texto do Postgres ("2026-01-31 12:00:00+00"), que não é ISO 8601.
const parse = (value: string) => new Date(value.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));

export const formatTokenDate = (value: string) =>
  parse(value).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

export const statusOf = (token: ApiToken, now = new Date()): ApiTokenStatus =>
  token.expiresAt && parse(token.expiresAt) <= now ? 'expired' : 'active';
