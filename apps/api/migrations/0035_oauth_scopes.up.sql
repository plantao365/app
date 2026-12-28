-- Escopos do servidor MCP (ADR 0002): o que já existe continua só leitura.
alter table oauth_requests add column scopes text[] not null default '{plantao:read}';
alter table oauth_grants add column scopes text[] not null default '{plantao:read}';
