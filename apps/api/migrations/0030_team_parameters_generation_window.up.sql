-- Parâmetro da equipe: janela de geração da escala, em dias a partir de hoje.
-- A data final de um rascunho não pode ultrapassar hoje + janela. Padrão 30.
alter table team_parameters
  add column generation_window_days integer not null default 30
    check (generation_window_days between 1 and 365);
