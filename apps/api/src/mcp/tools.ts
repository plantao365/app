import { z } from 'zod';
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
];

export const WRITE_TOOLS: readonly McpTool[] = [
  {
    name: 'create_unavailability',
    description:
      'Cadastra férias, folga ou outra exceção de disponibilidade de um membro. Não cadastra férias coletivas.',
    method: 'POST',
    path: '/api/unavailabilities',
    permissions: ['unavailability:create-own', 'unavailability:create-team'],
    input: {
      kind: z.enum(MEMBER_KINDS).describe('vacation = férias, time_off = folga, other = outro'),
      startDate: date,
      endDate: date,
      note: z.string().max(500).optional().describe('Observação'),
      userId: z.guid().optional().describe('Membro; sem valor, o próprio usuário'),
    },
  },
];
