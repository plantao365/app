-- audit:view deixa de ser padrão do Gestor e passa a Admin-only (o log é global, com dados de todas
-- as equipes). Remove só o grant padrão do papel Gestor; um papel de auditor criado à mão mantém o seu.
delete from role_permissions
where permission_key = 'audit:view'
  and role_id = '10000000-0000-4000-8000-000000000003';
