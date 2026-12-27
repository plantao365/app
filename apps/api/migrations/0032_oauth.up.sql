-- OAuth 2.1 do servidor MCP (ADR 0002). Segredos só como hash SHA-256.
create table oauth_clients (
  id text primary key,
  name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

-- Pedido de autorização: nasce em /oauth/authorize; a aprovação grava usuário e código.
create table oauth_requests (
  id text primary key,
  client_id text not null references oauth_clients (id) on delete cascade,
  redirect_uri text not null,
  state text,
  code_challenge text not null,
  resource text not null,
  user_id uuid references users (id) on delete cascade,
  code_hash text unique,
  expires_at timestamptz not null
);

-- Concessão de um usuário a um cliente; revogar apaga os tokens em cascata.
create table oauth_grants (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references oauth_clients (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  resource text not null,
  created_at timestamptz not null default now()
);
create index oauth_grants_user on oauth_grants (user_id);

create table oauth_tokens (
  hash text primary key,
  grant_id uuid not null references oauth_grants (id) on delete cascade,
  kind text not null check (kind in ('access', 'refresh')),
  expires_at timestamptz not null,
  -- Refresh já trocado: fica até expirar para detectar reuso.
  used_at timestamptz
);
create index oauth_tokens_grant on oauth_tokens (grant_id);
