drop table api_tokens;
-- A linha da conta de serviço permanece (a auditoria a referencia), inativa e sem papel.
update users set is_master = false, active = false, role_id = null where is_service;
drop index users_single_master_idx;
create unique index users_single_master_idx on users (is_master) where is_master;
alter table users drop column is_service;
