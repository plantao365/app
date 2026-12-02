drop index if exists roles_single_default_idx;
alter table roles drop column if exists is_default;
