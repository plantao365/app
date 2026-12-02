-- Acessos ao core que o administrador autorizou ao plugin na instalação (manifesto: requires).
create table plugin_core_grants (
  plugin_id text not null references plugins (id) on delete cascade,
  scope text not null,
  granted_by uuid references users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (plugin_id, scope)
);
