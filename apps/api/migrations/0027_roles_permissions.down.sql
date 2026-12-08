-- ATENÇÃO: o down PERDE os papéis personalizados, as permissões de cada papel e o catálogo.
-- Só voltam gestor, membro e convidado:
--   * vínculo com Gestor ou Admin vira 'manager'; com qualquer outro papel, 'member';
--   * usuário com papel global Admin ou Gestor vira 'manager'; Membro, 'member';
--   * sem esses papéis globais (inclusive os personalizados), o papel sai dos vínculos:
--     gestor em alguma equipe, senão membro; sem equipe, convidado.
alter table team_members add column role text not null default 'member'
  check (role in ('manager', 'member'));
update team_members set role = 'manager' where role_id in (
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003');

alter table users add column role text not null default 'member'
  check (role in ('manager', 'member', 'guest'));
update users u set role = case
  when u.is_master or u.role_id in (
    '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003') then 'manager'
  when u.role_id = '10000000-0000-4000-8000-000000000004' then 'member'
  when exists (select 1 from team_members m where m.user_id = u.id and m.role = 'manager')
    then 'manager'
  when exists (select 1 from team_members m where m.user_id = u.id) then 'member'
  else 'guest'
end;

alter table team_members drop column role_id;
alter table users drop column role_id;
drop table role_permissions;
drop table permissions;
drop table roles;
