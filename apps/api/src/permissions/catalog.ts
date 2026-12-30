import type { DefaultRole, PermissionDefinition } from './types.js';

const EVERYONE: readonly DefaultRole[] = ['guest', 'member', 'manager'];
const TEAM: readonly DefaultRole[] = ['member', 'manager'];
const MANAGERS: readonly DefaultRole[] = ['manager'];
const ADMIN_ONLY: readonly DefaultRole[] = [];

const permission = <K extends `${string}:${string}`>(
  key: K,
  defaultRoles: readonly DefaultRole[],
  label: string,
  description: string,
) => ({ key, label, description, defaultRoles }) satisfies PermissionDefinition;

/**
 * Permissões do core. Os padrões reproduzem o acesso de gestor, membro e convidado anterior ao
 * RBAC. Ao mudar esta lista, atualize a matriz em docs/permissions.md (há teste comparando).
 * "own" = só os registros do próprio usuário; "team" = os de qualquer pessoa da equipe.
 */
export const CORE_PERMISSIONS = [
  permission('schedule:view', EVERYONE, 'Ver escala', 'Ver o calendário e as escalas publicadas.'),
  permission('schedule:view-own', TEAM, 'Ver meus plantões', 'Ver a lista dos próprios plantões.'),
  permission(
    'schedule:view-draft',
    MANAGERS,
    'Ver rascunhos',
    'Ver escalas em rascunho e os conflitos das escalas.',
  ),
  permission('schedule:create', MANAGERS, 'Gerar escala', 'Gerar uma nova escala.'),
  permission('schedule:edit', MANAGERS, 'Alterar plantões', 'Alterar os plantões de uma escala.'),
  permission('schedule:publish', MANAGERS, 'Publicar escala', 'Publicar uma escala em rascunho.'),
  permission('schedule:delete', MANAGERS, 'Excluir escala', 'Excluir uma escala.'),

  permission(
    'work-hours:view',
    EVERYONE,
    'Ver horários',
    'Ver os horários dos turnos e a jornada.',
  ),
  permission(
    'work-hours:view-weekday-times',
    TEAM,
    'Ver horários por dia da semana',
    'Ver os horários específicos por dia da semana.',
  ),
  permission(
    'work-hours:edit',
    MANAGERS,
    'Configurar horários',
    'Alterar turnos, jornada e horários por dia da semana.',
  ),
  permission(
    'shift-exception:view',
    TEAM,
    'Ver exceções de horário',
    'Ver as exceções de horário por data.',
  ),
  permission(
    'shift-exception:edit',
    MANAGERS,
    'Salvar exceção de horário',
    'Criar e alterar exceções de horário.',
  ),
  permission(
    'shift-exception:delete',
    MANAGERS,
    'Excluir exceção de horário',
    'Excluir exceções de horário.',
  ),

  permission('swap:view-own', TEAM, 'Ver minhas trocas', 'Ver trocas feitas ou recebidas.'),
  permission('swap:view-team', MANAGERS, 'Ver trocas da equipe', 'Ver todas as trocas da equipe.'),
  permission(
    'swap:create',
    TEAM,
    'Solicitar troca',
    'Pedir troca ou cessão de um plantão próprio.',
  ),
  permission('swap:respond', TEAM, 'Responder troca', 'Aceitar ou recusar uma troca recebida.'),
  permission('swap:cancel', TEAM, 'Cancelar troca', 'Cancelar uma solicitação própria.'),
  permission('swap:approve', MANAGERS, 'Aprovar trocas', 'Aprovar ou rejeitar trocas da equipe.'),

  permission('balance:view-own', TEAM, 'Ver meu saldo', 'Ver o próprio saldo de horas.'),
  permission(
    'balance:view-team',
    MANAGERS,
    'Ver saldo da equipe',
    'Ver o saldo e os ajustes dos membros.',
  ),
  permission(
    'balance-adjustment:create',
    MANAGERS,
    'Ajustar saldo',
    'Lançar ajuste no saldo de um membro.',
  ),
  permission(
    'balance-adjustment:delete',
    MANAGERS,
    'Excluir ajuste de saldo',
    'Excluir um ajuste de saldo.',
  ),

  permission('team:view', EVERYONE, 'Ver equipes', 'Ver as equipes a que tem acesso.'),
  permission('team:create', MANAGERS, 'Criar equipe', 'Criar uma equipe.'),
  permission('team:edit', MANAGERS, 'Editar equipe', 'Alterar os dados de uma equipe.'),
  permission('team:delete', MANAGERS, 'Excluir equipe', 'Excluir uma equipe sem escalas.'),
  permission(
    'team-member:view',
    MANAGERS,
    'Ver membros da equipe',
    'Ver os vínculos e o cartão dos membros da equipe.',
  ),
  permission(
    'team-member:edit',
    MANAGERS,
    'Vincular membros',
    'Vincular pessoas à equipe e alterar papel e rodízio.',
  ),
  permission('team-member:delete', MANAGERS, 'Desvincular membros', 'Remover pessoas da equipe.'),

  permission(
    'member:view',
    MANAGERS,
    'Ver cadastro de membros',
    'Listar as pessoas cadastradas e seus plantões futuros.',
  ),
  permission('member:create', MANAGERS, 'Cadastrar membro', 'Cadastrar e convidar uma pessoa.'),
  permission(
    'member:edit',
    MANAGERS,
    'Editar membro',
    'Alterar nome, ativar e desativar uma pessoa.',
  ),
  permission(
    'member:view-colleagues',
    TEAM,
    'Ver colegas',
    'Listar os colegas do rodízio da equipe.',
  ),
  permission(
    'member:view-contact',
    TEAM,
    'Ver contato',
    'Ver e-mail, telefone e crachá de outra pessoa.',
  ),
  permission(
    'profile:edit',
    TEAM,
    'Editar meu perfil',
    'Alterar o próprio telefone, crachá e lembretes.',
  ),

  permission('holiday:view', EVERYONE, 'Ver feriados', 'Ver os feriados.'),
  // Feriado afeta escalas publicadas de TODAS as equipes: só Admin cadastra, edita, exclui
  // ou recalcula (ver auditoria de segurança #214). Ver feriados segue aberto a todos.
  permission('holiday:create', ADMIN_ONLY, 'Cadastrar feriado', 'Cadastrar um feriado.'),
  permission('holiday:edit', ADMIN_ONLY, 'Editar feriado', 'Alterar um feriado.'),
  permission('holiday:delete', ADMIN_ONLY, 'Excluir feriado', 'Excluir um feriado.'),
  permission(
    'holiday:recalculate',
    ADMIN_ONLY,
    'Recalcular feriados',
    'Recalcular os plantões publicados afetados por feriados.',
  ),

  permission(
    'unavailability:view-own',
    TEAM,
    'Ver minhas exceções',
    'Ver as próprias férias e exceções e as férias coletivas.',
  ),
  permission(
    'unavailability:view-team',
    MANAGERS,
    'Ver exceções da equipe',
    'Ver as férias e exceções de todos os membros.',
  ),
  permission(
    'unavailability:create-own',
    TEAM,
    'Cadastrar minhas exceções',
    'Cadastrar férias e exceções para si.',
  ),
  permission(
    'unavailability:create-team',
    MANAGERS,
    'Cadastrar exceções da equipe',
    'Cadastrar férias e exceções para outros membros.',
  ),
  permission(
    'unavailability:edit-own',
    TEAM,
    'Editar minhas exceções',
    'Alterar as próprias férias e exceções.',
  ),
  permission(
    'unavailability:edit-team',
    MANAGERS,
    'Editar exceções da equipe',
    'Alterar férias e exceções de outros membros.',
  ),
  permission(
    'unavailability:delete-own',
    TEAM,
    'Excluir minhas exceções',
    'Excluir as próprias férias e exceções.',
  ),
  permission(
    'unavailability:delete-team',
    MANAGERS,
    'Excluir exceções da equipe',
    'Excluir férias e exceções de outros membros.',
  ),
  permission(
    'collective-vacation:create',
    MANAGERS,
    'Cadastrar férias coletivas',
    'Cadastrar férias coletivas da equipe.',
  ),
  permission(
    'collective-vacation:edit',
    MANAGERS,
    'Editar férias coletivas',
    'Alterar férias coletivas.',
  ),
  permission(
    'collective-vacation:delete',
    MANAGERS,
    'Excluir férias coletivas',
    'Excluir férias coletivas.',
  ),

  permission(
    'preference:view-own',
    TEAM,
    'Ver minhas preferências',
    'Ver as próprias preferências.',
  ),
  permission(
    'preference:edit-own',
    TEAM,
    'Editar minhas preferências',
    'Alterar as próprias preferências.',
  ),
  permission(
    'preference:view-team',
    MANAGERS,
    'Ver preferências de membros',
    'Ver as preferências de outras pessoas.',
  ),

  // Auditoria é global (um só log para toda a instância, com dados de todas as equipes): ver e
  // gerenciar são Admin por padrão. Pode ser concedida a um papel de auditor pelo cadastro de papéis.
  permission('audit:view', ADMIN_ONLY, 'Ver auditoria', 'Consultar o registro de auditoria.'),
  permission(
    'audit:manage',
    ADMIN_ONLY,
    'Gerenciar auditoria',
    'Alterar a retenção do histórico de auditoria da instância.',
  ),

  permission(
    'parameter:view',
    MANAGERS,
    'Ver parâmetros',
    'Ver os parâmetros da equipe usados na geração da escala.',
  ),
  permission(
    'parameter:edit',
    MANAGERS,
    'Alterar parâmetros',
    'Alterar os parâmetros da equipe usados na geração da escala.',
  ),
  permission(
    'mcp:edit',
    ADMIN_ONLY,
    'Configurar o servidor MCP',
    'Ligar o servidor MCP e as alterações por assistentes de IA na instalação toda.',
  ),

  permission('plugin:use', TEAM, 'Usar plugins', 'Usar as telas e rotas dos plugins ativos.'),
  permission('plugin:view', MANAGERS, 'Ver plugins', 'Ver os plugins instalados e a loja.'),
  // Instalar/ativar/configurar/remover plugin roda código no processo do core: só Admin (instância), nunca gestor de equipe.
  permission('plugin:install', ADMIN_ONLY, 'Instalar plugin', 'Instalar e atualizar plugins.'),
  permission('plugin:enable', ADMIN_ONLY, 'Ativar plugin', 'Habilitar e desabilitar plugins.'),
  permission(
    'plugin:edit',
    ADMIN_ONLY,
    'Configurar plugin',
    'Alterar a configuração de um plugin.',
  ),
  permission('plugin:delete', ADMIN_ONLY, 'Remover plugin', 'Desinstalar um plugin.'),

  permission('role:view', ADMIN_ONLY, 'Ver papéis', 'Ver os papéis e o catálogo de permissões.'),
  permission('role:create', ADMIN_ONLY, 'Criar papel', 'Cadastrar um papel.'),
  permission('role:edit', ADMIN_ONLY, 'Editar papel', 'Alterar um papel e suas permissões.'),
  permission('role:delete', ADMIN_ONLY, 'Excluir papel', 'Excluir um papel.'),

  permission('api-token:view', ADMIN_ONLY, 'Ver tokens de API', 'Listar os tokens de API.'),
  permission('api-token:create', ADMIN_ONLY, 'Criar token de API', 'Criar um token de API.'),
  permission('api-token:edit', ADMIN_ONLY, 'Editar token de API', 'Alterar um token de API.'),
  permission('api-token:delete', ADMIN_ONLY, 'Revogar token de API', 'Revogar um token de API.'),

  permission(
    'system-warning:view',
    MANAGERS,
    'Ver avisos do sistema',
    'Ver os avisos de configuração do sistema.',
  ),
  permission(
    'system-version:view',
    MANAGERS,
    'Ver versão do sistema',
    'Ver a versão e a compilação (build) em execução.',
  ),
];

/** Chave de uma permissão do core. */
export type CorePermissionKey = (typeof CORE_PERMISSIONS)[number]['key'];

/** Quem a tem em uma equipe a administra: lista de gestores e regra do último administrador. */
export const TEAM_ADMIN_PERMISSION = 'team-member:edit' satisfies CorePermissionKey;
