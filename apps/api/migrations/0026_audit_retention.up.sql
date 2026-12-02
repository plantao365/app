-- Parâmetro global: dias de retenção do histórico de auditoria (1 a 365, padrão 90).
create table system_parameters (
  id boolean primary key default true check (id),
  audit_retention_days integer not null default 90
    check (audit_retention_days between 1 and 365),
  updated_at timestamptz not null default now()
);

insert into system_parameters (id) values (true);

-- A limpeza por retenção é a única exceção ao append-only: exige o marcador local da transação.
create or replace function audit_log_immutable() returns trigger as $$
begin
  if tg_op = 'DELETE' and current_setting('plantao365.audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'audit_log is append-only';
end;
$$ language plpgsql;
