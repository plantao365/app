-- Papel padrão: vale para quem não tem papel na equipe (nem global). Um só por vez.
alter table roles add column is_default boolean not null default false;
create unique index roles_single_default_idx on roles (is_default) where is_default;
update roles set is_default = true where system_key = 'guest';
