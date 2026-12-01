-- Parâmetros da equipe; sem linha, valem os padrões (comportamento anterior).
create table team_parameters (
  team_id uuid primary key references teams (id) on delete cascade,
  allow_consecutive_shifts boolean not null default true,
  updated_at timestamptz not null default now()
);
