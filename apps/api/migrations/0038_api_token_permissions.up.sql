-- Token pessoal: age em nome de quem criou, limitado às permissões e equipes escolhidas.
-- permissions nulo = token antigo (conta de serviço com papel), que segue válido até ser revogado.
alter table api_tokens
  add column permissions text[],
  add column team_ids uuid[],
  add column hint text,
  add column last_used_at timestamptz;
