-- Devolve o grant de audit:view ao Gestor (só se a permissão existir, para não violar a FK em banco
-- apenas migrado, onde a tabela permissions é populada pelo sync do catálogo no boot).
insert into role_permissions (role_id, permission_key)
select '10000000-0000-4000-8000-000000000003', key
from permissions
where key = 'audit:view'
on conflict do nothing;
