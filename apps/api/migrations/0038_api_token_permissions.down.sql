-- Sem as colunas, um token pessoal passaria a valer com todo o acesso do dono: revoga antes.
update api_tokens set revoked_at = now() where permissions is not null and revoked_at is null;
alter table api_tokens
  drop column permissions,
  drop column team_ids,
  drop column hint,
  drop column last_used_at;
