/**
 * Importação de escala pedida por plugin (`ctx.core.scheduleImport`, acesso `schedule:import`).
 * O plugin lê o arquivo e resolve os responsáveis; aqui ficam as regras da escala e a gravação.
 */
import {
  addDays,
  classifyDay,
  localToInstant,
  parseLocalDate,
  shiftForDate,
  TIME_ZONE,
  type LocalDate,
  type ShiftContext,
} from '@plantao365/shared';
import type {
  CoreImportAnalysis,
  CoreImportCommit,
  CoreImportInput,
  CoreImportIssue,
  CoreImportRow,
  CoreImportSegment,
} from '@plantao365/plugin-sdk';
import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import type { Sql } from '../db.js';
import { publishEvent } from '../events/publisher.js';
import { listHolidayDates } from '../holidays/service.js';
import { getTeamParameters } from '../parameters/index.js';
import { rolesGrant } from '../permissions/service.js';
import { listUnavailableByDate } from '../unavailability/service.js';
import { MAX_RANGE_DAYS, getSchedule, listShiftsOfSchedule } from './service.js';
import { getShiftExceptionTimes, getShiftTimes, getWeekdayTimes } from './settings.js';

export const MAX_IMPORT_ROWS = 1000;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const status = z.enum(['draft', 'published']);
const inputSchema = z.object({
  teamId: z.guid(),
  actorId: z.guid(),
  rows: z
    .array(
      z.object({
        line: z.number().int().positive(),
        date: z.iso.date(),
        userId: z.guid().nullable(),
        hours: z.number().int().min(0).max(24).nullish(),
        startTime: time.nullish(),
        endTime: time.nullish(),
      }),
    )
    .min(1)
    .max(MAX_IMPORT_ROWS),
  options: z.object({
    pastStatus: status,
    futureStatus: status,
    emitPastEvents: z.boolean(),
    hoursSource: z.enum(['team', 'file']),
  }),
});

/** Data de hoje no fuso do sistema. */
export const todayLocal = (now: Date): LocalDate =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now);

async function actorCan(
  tx: Sql,
  input: CoreImportInput,
  key: 'schedule:create' | 'schedule:publish',
) {
  const [row] = await tx<{ ok: boolean }[]>`
    select (u.is_master or ${rolesGrant(tx, key, tx`m.role_id, u.role_id`)}) as ok
    from users u
    left join team_members m
      on m.user_id = u.id and m.team_id = ${input.teamId} and m.status = 'accepted'
    where u.id = ${input.actorId} and u.active`;
  return row?.ok === true;
}

interface Planned {
  date: LocalDate;
  day_type: string;
  hours: number;
  starts_at: string | null;
  ends_at: string | null;
  user_id: string | null;
}

interface Plan {
  analysis: CoreImportAnalysis;
  shifts: Planned[][];
}

/** Valida e monta os plantões de cada escala (passada e futura); não grava nada. */
async function plan(tx: Sql, input: CoreImportInput, now: Date): Promise<Plan> {
  const { teamId, rows, options } = input;
  const errors: CoreImportIssue[] = [];
  const warnings: CoreImportIssue[] = [];
  const fail = (): Plan => ({ analysis: { errors, warnings, segments: [] }, shifts: [] });
  const today = todayLocal(now);
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const parts = [
    { past: true, status: options.pastStatus, rows: sorted.filter((r) => r.date < today) },
    { past: false, status: options.futureStatus, rows: sorted.filter((r) => r.date >= today) },
  ].filter((p) => p.rows.length > 0);

  if (!(await actorCan(tx, input, 'schedule:create'))) {
    errors.push({ line: null, message: 'Sem permissão para criar escala nesta equipe' });
  }
  if (
    parts.some((p) => p.status === 'published') &&
    !(await actorCan(tx, input, 'schedule:publish'))
  ) {
    errors.push({ line: null, message: 'Sem permissão para publicar escala nesta equipe' });
  }
  if (errors.length > 0) return fail();

  const parameters = await getTeamParameters(tx, teamId);
  const members = new Map(
    (
      await tx<{ id: string; active: boolean; status: string }[]>`
        select u.id, u.active, m.status from users u
        join team_members m on m.user_id = u.id and m.team_id = ${teamId}
        where not u.is_master`
    ).map((m) => [m.id, m]),
  );

  const seen = new Map<LocalDate, number>();
  for (const r of rows) {
    const first = seen.get(r.date);
    if (first !== undefined) {
      errors.push({ line: r.line, message: `Data repetida (já informada na linha ${first})` });
      continue;
    }
    seen.set(r.date, r.line);
    if (!r.userId) continue;
    const member = members.get(r.userId);
    if (!member) {
      errors.push({ line: r.line, message: 'Responsável não é membro da equipe' });
    } else if (
      r.date >= today &&
      !(
        member.active &&
        (member.status === 'accepted' ||
          (member.status === 'pending' && parameters.includePendingMembers))
      )
    ) {
      errors.push({ line: r.line, message: 'Membro inativo só pode receber datas passadas' });
    }
  }

  const segments: CoreImportSegment[] = [];
  const shifts: Planned[][] = [];
  for (const part of parts) {
    const from = part.rows[0]!.date;
    const to = part.rows.at(-1)!.date;
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= MAX_RANGE_DAYS) {
      errors.push({
        line: null,
        message: `Cada escala pode cobrir no máximo ${MAX_RANGE_DAYS} dias (${from} a ${to})`,
      });
      continue;
    }
    const [overlap] = await tx<{ id: string }[]>`
      select id from schedules
      where status = ${part.status} and team_id = ${teamId}
        and start_date <= ${to}::date and end_date >= ${from}::date
      limit 1`;
    if (overlap) {
      errors.push({
        line: null,
        message: `Já existe ${
          part.status === 'published' ? 'escala publicada' : 'rascunho'
        } no período de ${from} a ${to}`,
      });
      continue;
    }

    const unavailable = await listUnavailableByDate(tx, from, to, teamId);
    const ctx: ShiftContext = {
      holidays: await listHolidayDates(tx, from, to),
      collectiveVacations: unavailable.collectiveVacations,
      shiftTimes: await getShiftTimes(tx, teamId),
      weekdayTimes: await getWeekdayTimes(tx, teamId),
      shiftExceptions: await getShiftExceptionTimes(tx, teamId, from, to),
    };
    shifts.push(part.rows.map((r) => toShift(r, ctx, options.hoursSource, warnings)));
    for (const r of part.rows) {
      if (r.userId && unavailable.byUser.get(r.userId)?.includes(r.date)) {
        warnings.push({ line: r.line, message: `Responsável indisponível em ${r.date}` });
      }
    }
    let missing = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) if (!seen.has(d)) missing++;
    if (missing > 0) {
      warnings.push({
        line: null,
        message: `${missing} data(s) sem plantão entre ${from} e ${to}`,
      });
    }
    segments.push({
      from,
      to,
      past: part.past,
      status: part.status,
      shifts: part.rows.length,
      emitsEvents: !part.past || options.emitPastEvents,
    });
  }
  return { analysis: { errors, warnings, segments }, shifts };
}

function toShift(
  r: CoreImportRow,
  ctx: ShiftContext,
  source: 'team' | 'file',
  warnings: CoreImportIssue[],
): Planned {
  const date = parseLocalDate(r.date);
  const fromTeam = shiftForDate(date, ctx);
  const dayType = classifyDay(date, ctx);
  let { hours } = fromTeam;
  let start = fromTeam.start;
  let end = fromTeam.end;
  let userId = r.userId;
  if (source === 'file') {
    hours = r.hours ?? hours;
    if (r.startTime && r.endTime) {
      const [sh, sm] = r.startTime.split(':').map(Number) as [number, number];
      const [eh, em] = r.endTime.split(':').map(Number) as [number, number];
      // Fim menor ou igual ao início: o plantão vira o dia.
      const endDate = r.endTime > r.startTime ? date : addDays(date, 1);
      start = localToInstant(date, sh, sm);
      end = localToInstant(endDate, eh, em);
    }
  } else if (dayType === 'collective_vacation') {
    userId = null;
    warnings.push({
      line: r.line,
      message: `${date} está em férias coletivas; o plantão fica sem responsável`,
    });
  } else if (r.hours != null && r.hours !== hours) {
    warnings.push({
      line: r.line,
      message: `Horas do arquivo (${r.hours}) diferem da configuração da equipe (${hours})`,
    });
  }
  return {
    date,
    day_type: dayType,
    hours,
    starts_at: start?.toISOString() ?? null,
    ends_at: end?.toISOString() ?? null,
    user_id: userId,
  };
}

/** Só valida: devolve erros, avisos e as escalas que seriam criadas. */
export async function analyzeImport(
  sql: Sql,
  input: CoreImportInput,
  now = new Date(),
): Promise<CoreImportAnalysis> {
  const parsed = inputSchema.parse(input);
  return (await plan(sql, parsed, now)).analysis;
}

/**
 * Grava as escalas dentro da transação `tx`. Com erros, nada é gravado (`scheduleIds` vazio).
 * Segmento sem eventos não publica `schedule.generated`/`schedule.published`: sem e-mail e sem
 * entrega a plugins; a auditoria registra `silent`.
 */
export async function commitImport(
  tx: Sql,
  input: CoreImportInput,
  now = new Date(),
): Promise<CoreImportCommit> {
  const parsed = inputSchema.parse(input);
  // Mesma ordem em toda transação que toma os dois: publicação antes da geração.
  await tx`select pg_advisory_xact_lock(hashtext('schedules.publish'))`;
  await tx`select pg_advisory_xact_lock(hashtext('schedules.generate'))`;
  const { analysis, shifts } = await plan(tx, parsed, now);
  const scheduleIds: string[] = [];
  if (analysis.errors.length > 0) return { ...analysis, scheduleIds };

  const { teamId, actorId } = parsed;
  for (const [index, segment] of analysis.segments.entries()) {
    const published = segment.status === 'published';
    const [created] = await tx<{ id: string }[]>`
      insert into schedules (start_date, end_date, status, created_by, team_id, published_at)
      values (${segment.from}::date, ${segment.to}::date, ${segment.status}, ${actorId},
        ${teamId}, ${published ? now.toISOString() : null}::timestamptz)
      returning id`;
    const scheduleId = created!.id;
    scheduleIds.push(scheduleId);
    const rows = shifts[index]!.map((s) => ({
      ...s,
      schedule_id: scheduleId,
      original_user_id: published ? s.user_id : null,
      original_hours: published ? s.hours : null,
    }));
    await tx`insert into shifts ${tx(rows)}`;
    await recordAudit(tx, {
      actorId,
      action: 'schedule.import',
      entityType: 'schedule',
      entityId: scheduleId,
      after: {
        from: segment.from,
        to: segment.to,
        status: segment.status,
        shifts: segment.shifts,
        silent: !segment.emitsEvents,
      },
    });
    if (!segment.emitsEvents) continue;
    if (published) {
      await publishEvent(tx, 'schedule.published', {
        schedule: (await getSchedule(tx, scheduleId))!,
        teamId,
        shifts: await listShiftsOfSchedule(tx, scheduleId),
        actorId,
      });
    } else {
      await publishEvent(tx, 'schedule.generated', {
        scheduleId,
        teamId,
        startDate: segment.from,
        endDate: segment.to,
        actorId,
        shifts: segment.shifts,
        unassignedDates: rows.filter((r) => !r.user_id && r.hours > 0).length,
      });
    }
  }
  return { ...analysis, scheduleIds };
}
