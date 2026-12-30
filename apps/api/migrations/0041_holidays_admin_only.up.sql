-- Feriado afeta escalas publicadas de todas as equipes (auditoria de segurança #214): cadastrar,
-- editar, excluir e recalcular deixam de ser padrão do Gestor e passam a Admin-only. Remove só os
-- grants padrão do papel Gestor; um papel criado à mão com essas permissões mantém o seu.
delete from role_permissions
where role_id = '10000000-0000-4000-8000-000000000003'
  and permission_key in ('holiday:create', 'holiday:edit', 'holiday:delete', 'holiday:recalculate');
