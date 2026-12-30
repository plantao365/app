-- Instalar/ativar/configurar/remover plugin roda código no processo do core: vira exclusivo de Admin.
-- O default do catálogo só vale na primeira aparição da permissão; instalações antigas já concederam
-- essas permissões ao Gestor, então removemos os vínculos existentes de qualquer papel não-Admin.
-- O Admin tem todas as permissões sem linhas em role_permissions, então nada a inserir.
delete from role_permissions
where permission_key in ('plugin:install', 'plugin:enable', 'plugin:edit', 'plugin:delete');
