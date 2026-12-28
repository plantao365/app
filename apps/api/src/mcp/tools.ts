import { z } from 'zod';
import { SWAP_KINDS, type SwapAction } from '../swaps/index.js';
import { MEMBER_KINDS } from '../unavailability/index.js';

export interface McpTool {
  name: string;
  description: string;
  /** Ferramenta de alteração: exige escopo de escrita e `confirm`. Ausente = leitura (GET). */
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Rota REST despachada; `:nome` vem dos argumentos. */
  path: string;
  /** Só aparece na lista para quem tem ao menos uma; a rota continua sendo quem decide. */
  permissions: readonly string[];
  /** Não remover e-mail e telefone (ferramenta de plugin que o declarou). */
  sharesContactData?: boolean;
  input: Record<string, z.ZodType>;
}

const date = z.iso.date().describe('Data no formato AAAA-MM-DD');
const range = { from: date, to: date };
const year = z.number().int().min(2000).max(2100).optional();

export const READ_TOOLS: readonly McpTool[] = [
  {
    name: 'list_teams',
    description: 'Lista as equipes de plantão. Use o id em teamId nas outras ferramentas.',
    path: '/api/teams',
    permissions: ['team:view'],
    input: {},
  },
  {
    name: 'list_shifts',
    description: 'Plantões publicados de uma equipe no período, com o responsável.',
    path: '/api/shifts',
    permissions: ['schedule:view'],
    input: range,
  },
  {
    name: 'my_shifts',
    description: 'Plantões publicados do próprio usuário no período.',
    path: '/api/shifts/mine',
    permissions: ['schedule:view-own'],
    input: range,
  },
  {
    name: 'list_schedules',
    description: 'Escalas da equipe.',
    path: '/api/schedules',
    permissions: ['schedule:view'],
    input: {},
  },
  {
    name: 'get_schedule',
    description: 'Uma escala com os seus plantões.',
    path: '/api/schedules/:scheduleId',
    permissions: ['schedule:view'],
    input: { scheduleId: z.guid() },
  },
  {
    name: 'list_holidays',
    description: 'Feriados cadastrados.',
    path: '/api/holidays',
    permissions: ['holiday:view'],
    input: { year },
  },
  {
    name: 'list_unavailabilities',
    description: 'Férias e exceções de disponibilidade que o usuário pode ver.',
    path: '/api/unavailabilities',
    permissions: ['unavailability:view-own', 'unavailability:view-team'],
    input: {},
  },
  {
    name: 'my_balance',
    description: 'Saldo de horas do próprio usuário.',
    path: '/api/me/balance',
    permissions: ['balance:view-own'],
    input: { year },
  },
  {
    name: 'team_balance',
    description: 'Saldo de horas dos membros da equipe.',
    path: '/api/balance',
    permissions: ['balance:view-team'],
    input: { year },
  },
  {
    name: 'list_swaps',
    description: 'Trocas de plantão que o usuário pode ver.',
    path: '/api/swaps',
    permissions: ['swap:view-own', 'swap:view-team'],
    input: {},
  },
  {
    name: 'list_colleagues',
    description:
      'Colegas da equipe que participam do rodízio. Use o id em counterpartId de request_swap.',
    path: '/api/users/colleagues',
    permissions: ['member:view-colleagues'],
    input: {},
  },
  {
    name: 'list_assignable',
    description: 'Quem pode assumir plantão na equipe. Use o id em userId de update_shift.',
    path: '/api/users/assignable',
    permissions: ['schedule:edit'],
    input: {},
  },
];

const scheduleId = z.guid().describe('Id da escala (ver list_schedules)');
const hour = z.number().int().min(0).max(23);

const kind = z.enum(MEMBER_KINDS).describe('vacation = férias, time_off = folga, other = outro');
const note = z.string().max(500);
const unavailabilityId = z.guid().describe('Id da exceção (ver list_unavailabilities)');

const swapAction = (action: SwapAction, permission: string, description: string): McpTool => ({
  name: `${action}_swap`,
  description,
  method: 'POST',
  path: `/api/swaps/:swapId/${action}`,
  permissions: [permission],
  input: {
    swapId: z.guid().describe('Id da troca (ver list_swaps)'),
    reason: z.string().max(500).optional().describe('Motivo, visível aos envolvidos'),
  },
});

export const WRITE_TOOLS: readonly McpTool[] = [
  {
    name: 'create_unavailability',
    description:
      'Cadastra férias, folga ou outra exceção de disponibilidade de um membro. Não cadastra férias coletivas.',
    method: 'POST',
    path: '/api/unavailabilities',
    permissions: ['unavailability:create-own', 'unavailability:create-team'],
    input: {
      kind,
      startDate: date,
      endDate: date,
      note: note.optional().describe('Observação'),
      userId: z.guid().optional().describe('Membro; sem valor, o próprio usuário'),
    },
  },
  {
    name: 'update_unavailability',
    description:
      'Altera férias, folga ou outra exceção de um membro. Envie só o que muda. Não altera férias coletivas.',
    method: 'PATCH',
    path: '/api/unavailabilities/:unavailabilityId',
    permissions: ['unavailability:edit-own', 'unavailability:edit-team'],
    input: {
      unavailabilityId,
      kind: kind.optional(),
      startDate: date.optional(),
      endDate: date.optional(),
      note: note.nullable().optional().describe('Observação; null apaga a atual'),
    },
  },
  {
    name: 'delete_unavailability',
    description:
      'Exclui férias, folga ou outra exceção de um membro. Não tem desfazer e não exclui férias coletivas.',
    method: 'DELETE',
    path: '/api/unavailabilities/:unavailabilityId',
    permissions: ['unavailability:delete-own', 'unavailability:delete-team'],
    input: { unavailabilityId },
  },
  {
    name: 'request_swap',
    description:
      'Pede a um colega que assuma um plantão publicado do próprio usuário, trocando por um dele (swap) ou sem troca (cession). Só vale depois que o colega aceitar e o gestor aprovar.',
    method: 'POST',
    path: '/api/swaps',
    permissions: ['swap:create'],
    input: {
      kind: z.enum(SWAP_KINDS).describe('swap = permuta, cession = cessão'),
      shiftId: z.guid().describe('Plantão do próprio usuário (ver my_shifts)'),
      counterpartId: z.guid().describe('Colega (ver list_colleagues)'),
      counterpartShiftId: z
        .guid()
        .optional()
        .describe('Plantão do colega (ver list_shifts); obrigatório na permuta, omitir na cessão'),
      note: note.optional().describe('Observação para o colega'),
    },
  },
  swapAction(
    'accept',
    'swap:respond',
    'Aceita uma troca recebida de um colega. A escala só muda quando o gestor aprovar.',
  ),
  swapAction('decline', 'swap:respond', 'Recusa uma troca recebida de um colega.'),
  swapAction('cancel', 'swap:cancel', 'Cancela uma troca pedida pelo próprio usuário.'),
  swapAction(
    'approve',
    'swap:approve',
    'Aprova, como gestor, uma troca já aceita pelo colega. Muda os responsáveis na escala publicada.',
  ),
  swapAction('reject', 'swap:approve', 'Rejeita, como gestor, uma troca já aceita pelo colega.'),
  {
    name: 'generate_schedule',
    description:
      'Gera o rascunho da escala da equipe no período. Só gestores veem o rascunho até publish_schedule. Um rascunho só pode ser excluído na tela de escala.',
    method: 'POST',
    path: '/api/schedules/generate',
    permissions: ['schedule:create'],
    input: range,
  },
  {
    name: 'update_shift',
    description:
      'Muda o responsável ou o horário de um plantão, em rascunho ou escala publicada. Mostre à pessoa os avisos (warnings) da resposta.',
    method: 'PATCH',
    path: '/api/schedules/:scheduleId/shifts/:shiftId',
    permissions: ['schedule:edit'],
    input: {
      scheduleId,
      shiftId: z.guid().describe('Plantão (ver get_schedule)'),
      userId: z
        .guid()
        .nullable()
        .optional()
        .describe('Novo responsável (ver list_assignable); null deixa o dia sem responsável'),
      startHour: hour.optional().describe('Hora de início; envie junto com endHour'),
      endHour: hour.optional().describe('Hora de fim; envie junto com startHour'),
      reason: z.string().max(2000).optional().describe('Motivo; obrigatório em escala publicada'),
    },
  },
  {
    name: 'publish_schedule',
    description:
      'Publica um rascunho de escala e avisa os membros. Não publica com dias sem responsável: atribua com update_shift ou peça à pessoa que publique na tela de escala.',
    method: 'POST',
    path: '/api/schedules/:scheduleId/publish',
    permissions: ['schedule:publish'],
    input: { scheduleId },
  },
];
