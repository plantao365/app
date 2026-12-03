-- Parâmetro da equipe: considerar na geração da escala quem ainda não aceitou o convite.
-- Padrão false = comportamento anterior (só entram membros que aceitaram).
alter table team_parameters
  add column include_pending_members boolean not null default false;
