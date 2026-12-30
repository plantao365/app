-- Estado compartilhado dos limitadores por IP das rotas anônimas (auditoria de segurança #225):
-- com várias réplicas, o contador em memória por processo deixava o limite valer ~R× o teto. Cada
-- linha é um hit numa janela deslizante, namespaced por `bucket` (ex.: oauth_register, auth_login,
-- master_login). Linhas vencidas são podadas pela aplicação (poda oportunista no store).
create table rate_limit_hits (
  bucket text not null,
  client_ip text not null,
  hit_at timestamptz not null default now()
);

-- Consulta quente: count por (bucket, client_ip) dentro da janela, e poda por hit_at.
create index rate_limit_hits_lookup_idx on rate_limit_hits (bucket, client_ip, hit_at);
