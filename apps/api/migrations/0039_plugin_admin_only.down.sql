-- Restaura o default anterior: Gestor volta a instalar/ativar/configurar/remover plugin.
-- Só concede o que existe em `permissions` (populada pelo sync do catálogo, não por migração):
-- num banco só migrado, sem sync, a tabela está vazia e nada é inserido, sem violar a FK.
insert into role_permissions (role_id, permission_key)
select '10000000-0000-4000-8000-000000000003', key
from permissions
where key in ('plugin:install', 'plugin:enable', 'plugin:edit', 'plugin:delete')
on conflict do nothing;
