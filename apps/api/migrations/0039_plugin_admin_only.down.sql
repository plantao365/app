-- Restaura o default anterior: Gestor volta a instalar/ativar/configurar/remover plugin.
insert into role_permissions (role_id, permission_key)
values
  ('10000000-0000-4000-8000-000000000003', 'plugin:install'),
  ('10000000-0000-4000-8000-000000000003', 'plugin:enable'),
  ('10000000-0000-4000-8000-000000000003', 'plugin:edit'),
  ('10000000-0000-4000-8000-000000000003', 'plugin:delete')
on conflict do nothing;
