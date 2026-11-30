-- Convite para a equipe: o vínculo só vale (acesso, escala, trocas) depois de aceito.
-- Vínculos existentes ficam aceitos; novos convites entram como 'pending'.
alter table team_members
  add column status text not null default 'accepted'
    check (status in ('pending', 'accepted', 'declined')),
  add column joined_at date,
  add column invited_at timestamptz not null default now(),
  add column responded_at timestamptz;

create index team_members_user_status_idx on team_members (user_id, status);
