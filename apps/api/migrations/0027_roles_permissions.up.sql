-- Papéis e permissões (RBAC): users.role e team_members.role viram role_id.
create table roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  description text not null default '',
  -- Papéis de sistema: 'admin' tem tudo (calculado) e 'guest' vale para quem não tem papel.
  system_key text unique check (system_key in ('admin', 'guest')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index roles_name_idx on roles (lower(name));

-- Ids fixos, repetidos em src/permissions/types.ts.
insert into roles (id, name, description, system_key) values
  ('10000000-0000-4000-8000-000000000001', 'Admin', 'Acesso total, inclusive a permissões de plugins.', 'admin'),
  ('10000000-0000-4000-8000-000000000002', 'Convidado', 'Somente leitura do calendário publicado e dos feriados.', 'guest'),
  ('10000000-0000-4000-8000-000000000003', 'Gestor', 'Gerencia a equipe, a escala e os cadastros.', null),
  ('10000000-0000-4000-8000-000000000004', 'Membro', 'Participa da escala, das trocas e cuida do próprio perfil.', null);

-- Catálogo declarado em código (core e plugins) e sincronizado no boot da API.
create table permissions (
  key text primary key,
  resource text not null,
  action text not null,
  label text not null,
  description text not null,
  source text not null default 'core',
  active boolean not null default true,
  check (key = resource || ':' || action)
);

-- O Admin não tem linhas aqui: suas permissões são calculadas.
create table role_permissions (
  role_id uuid not null references roles (id) on delete cascade,
  permission_key text not null references permissions (key) on delete cascade,
  primary key (role_id, permission_key)
);

-- Papel global (opcional): master é Admin; quem tem equipe recebe o acesso pelo vínculo;
-- gestor/membro sem equipe mantêm o papel; convidado fica sem papel.
alter table users add column role_id uuid references roles (id);
update users u set role_id = case
  when u.is_master then '10000000-0000-4000-8000-000000000001'::uuid
  when exists (select 1 from team_members m where m.user_id = u.id) then null
  when u.role = 'manager' then '10000000-0000-4000-8000-000000000003'::uuid
  when u.role = 'member' then '10000000-0000-4000-8000-000000000004'::uuid
end;
alter table users drop column role;

alter table team_members add column role_id uuid references roles (id);
update team_members set role_id = case
  when role = 'manager' then '10000000-0000-4000-8000-000000000003'::uuid
  else '10000000-0000-4000-8000-000000000004'::uuid
end;
alter table team_members alter column role_id set not null;
alter table team_members drop column role;
