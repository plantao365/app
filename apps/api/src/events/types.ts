import type { PublishedEvent, ScheduleDeletedEvent, ShiftChange } from '../schedules/index.js';
import type { SwapEvent } from '../swaps/index.js';
import type { ScheduleImpactPayload } from '../schedule-impact/types.js';
import type { UnavailabilityConflictEvent } from '../unavailability/index.js';

/** Alteração de um plantão de escala publicada (edição do gestor ou recálculo por feriado). */
export interface ShiftChangeNotice {
  shiftId: string;
  /** Data local AAAA-MM-DD. */
  date: string;
  startsAt: Date | string | null;
  endsAt: Date | string | null;
  hours: number;
  /** Horas antes; só relevante quando o responsável não mudou (recálculo). */
  previousHours?: number | null | undefined;
  previousUserId: string | null;
  newUserId: string | null;
  reason: string | null;
  /** Identifica esta alteração na chave de dedupe; por padrão, o instante da chamada. */
  changeKey?: string | undefined;
}

export interface ScheduleGeneratedPayload {
  scheduleId: string;
  teamId: string;
  startDate: string;
  endDate: string;
  actorId: string;
  shifts: number;
  unassignedDates: number;
}

/**
 * Plantões de uma escala publicada mudaram (edição do gestor, troca aprovada ou recálculo por
 * feriado). É o evento que plugins de escala (ex.: Splunk On-Call) assinam para ressincronizar:
 * férias, exceções e feriados não chegam ao plugin, o core os converte em críticas e, quando a
 * escala de fato muda, publica este evento.
 */
export interface ScheduleChangedPayload {
  scheduleId: string;
  teamId: string;
  cause: 'shift_edit' | 'swap' | 'holiday_recalc';
  shiftIds: string[];
  /** Nulo quando não há ator humano. */
  actorId: string | null;
}

export interface BalanceAdjustedPayload {
  adjustmentId: string;
  userId: string;
  /** Data local AAAA-MM-DD do ajuste. */
  date: string;
  hours: number;
  reason: string;
  actorId: string;
}

export interface TeamMemberPayload {
  teamId: string;
  userId: string;
  role: 'manager' | 'member';
  participatesInRotation: boolean;
  actorId: string;
}

/** Exceção de membro (férias, folga, outros) ou férias coletiva criada, alterada ou removida. */
export interface UnavailabilityChangedPayload {
  unavailabilityId: string;
  change: 'created' | 'updated' | 'deleted';
  /** Nulo nas férias coletivas. */
  userId: string | null;
  /** Só nas férias coletivas (nulo = legada, vale para todas as equipes); exceção de membro vem nula. */
  teamId: string | null;
  kind: 'vacation' | 'time_off' | 'other' | 'collective_vacation';
  /** Período vigente (em `deleted`, o que foi removido). Datas locais AAAA-MM-DD. */
  startDate: string;
  endDate: string;
  /** Período antes da alteração; só em `updated`. */
  previous?: { startDate: string; endDate: string } | undefined;
  actorId: string;
}

/** Jornada de trabalho padrão da equipe regravada. */
export interface WorkHoursChangedPayload {
  teamId: string;
  actorId: string;
}

/** Exceção de horário por data (plantão e/ou jornada do dia) criada, alterada ou removida. */
export interface ShiftExceptionChangedPayload {
  teamId: string;
  /** Data local AAAA-MM-DD. */
  date: string;
  change: 'created' | 'updated' | 'deleted';
  actorId: string;
}

export interface UserPayload {
  userId: string;
  actorId: string | null;
}

/**
 * Catálogo de eventos de domínio. Cada módulo publica o evento na transação da ação; o consumidor
 * (events/consumer.ts) lê, resolve os destinatários e monta os e-mails.
 */
export interface DomainEventMap {
  'schedule.generated': ScheduleGeneratedPayload;
  'schedule.published': PublishedEvent;
  'schedule.deleted': ScheduleDeletedEvent;
  'schedule.changed': ScheduleChangedPayload;
  'shift.changed': ShiftChange;
  'shifts.recalculated': { notices: ShiftChangeNotice[] };
  'swap.requested': SwapEvent;
  'swap.accepted': SwapEvent;
  'swap.declined': SwapEvent;
  'swap.cancelled': SwapEvent;
  'swap.approved': SwapEvent;
  'swap.rejected': SwapEvent;
  'unavailability.conflict': UnavailabilityConflictEvent;
  'unavailability.changed': UnavailabilityChangedPayload;
  'work_hours.changed': WorkHoursChangedPayload;
  'shift_exception.changed': ShiftExceptionChangedPayload;
  'schedule.impact': ScheduleImpactPayload;
  'balance.adjusted': BalanceAdjustedPayload;
  'team.member_invited': TeamMemberPayload;
  'team.member_added': TeamMemberPayload;
  'team.member_updated': TeamMemberPayload;
  'team.member_removed': TeamMemberPayload;
  'team.invite_accepted': { teamId: string; userId: string };
  'user.invited': UserPayload;
  'user.activated': UserPayload;
  'user.deactivated': UserPayload;
}

export type DomainEventType = keyof DomainEventMap;

/** Linha lida pelo consumidor; o payload voltou de JSON (datas viram texto ISO). */
export interface StoredEvent<T extends DomainEventType = DomainEventType> {
  id: string;
  type: T;
  payload: DomainEventMap[T];
  attempts: number;
  createdAt: Date;
}
