-- Tokens de API (contas de serviço), usados pelo Terraform e outras automações.
-- A conta de serviço é uma linha oculta em users (is_master = fora de listas, equipes e SSO)
-- cujo papel global define o que o token pode fazer.
alter table users add column is_service boolean not null default false;
drop index users_single_master_idx;
create unique index users_single_master_idx on users (is_master) where is_master and not is_service;

create table api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id),
  name text not null check (char_length(name) between 1 and 100),
  token_hash text not null unique,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
