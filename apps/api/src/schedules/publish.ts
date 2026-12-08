import type { Hono } from 'hono';
import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import { requirePermission } from '../auth/authz.js';
import type { AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import { publishEvent } from '../events/publisher.js';
import { runHookInSavepoint } from './hook.js';
import { getSchedule, listShiftsOfSchedule } from './service.js';
import type { ScheduleDto, ShiftDto } from './types.js';

export interface PublishedEvent {
  schedule: ScheduleDto;
  teamId: string;
  shifts: ShiftDto[];
  actorId: string;
}

/**
 * Ponto de extensão (task 9.2): chamado DENTRO da transação da publicação (savepoint), com o `sql`
 * da transação, para que o enqueue seja atômico com a mudança. Falha não aborta a publicação.
 */
export type PublishedHook = (event: PublishedEvent, sql: Sql) => void | Promise<void>;

/** Escala excluída; `shifts` só vem preenchido quando estava publicada. */
export interface ScheduleDeletedEvent {
  schedule: ScheduleDto;
  shifts: ShiftDto[];
  wasPublished: boolean;
  actorId: string;
  /** Equipe da escala; `schedule` não a traz e a linha já foi apagada quando o evento é entregue. */
  teamId: string;
}

/**
 * Ponto de extensão (plugins): roda na transação ANTES da exclusão; devolver uma mensagem
 * bloqueia com 422 `schedule_delete_blocked` (nada é alterado).
 */
export type ScheduleGuard = (
  tx: Sql,
  input: { action: 'delete'; schedule: ScheduleDto; actorId: string },
) => Promise<string | null>;

type DeleteOutcome = { kind: 'error'; status: 404 | 409 | 422; body: object } | { kind: 'ok' };

export const publishBodySchema = z.object({ confirmUnassigned: z.boolean().optional() });

const err = (error: string, message: string, extra: object = {}) => ({ error, message, ...extra });

type PublishOutcome =
  | { kind: 'error'; status: 404 | 409; body: object }
  | { kind: 'ok'; event: PublishedEvent; unassignedDates: string[] };

export function registerPublishRoutes(
  router: Hono<AuthEnv>,
  deps: {
    db: Sql;
    now?: (() => Date) | undefined;
    onPublished?: PublishedHook | undefined;
    scheduleGuard?: ScheduleGuard | undefined;
  },
): void {
  const now = deps.now ?? (() => new Date());

  /** POST /schedules/:id/publish — Req. 8.2, 8.3, 8.5, 8.7. */
  router.post('/schedules/:id/publish', requirePermission('schedule:publish'), async (c) => {
    const id = c.req.param('id');
    const parsed = publishBodySchema.safeParse((await c.req.json().catch(() => ({}))) ?? {});
    if (!parsed.success) {
      return c.json(err('validation_error', 'confirmUnassigned deve ser booleano'), 400);
    }
    if (!z.uuid().safeParse(id).success) {
      return c.json(err('not_found', 'Escala não encontrada'), 404);
    }
    const actorId = c.get('user')!.id;
    const teamId = c.get('teamId')!;
    const publishedAt = now();

    const outcome = await deps.db.begin(async (txRaw): Promise<PublishOutcome> => {
      const tx = txRaw as unknown as Sql;
      await tx`select pg_advisory_xact_lock(hashtext('schedules.publish'))`;
      const [row] = await tx<{ status: string; start: string; end: string }[]>`
        select status, start_date::text as start, end_date::text as "end"
        from schedules where id = ${id} and team_id = ${teamId} for update`;
      if (!row) {
        return { kind: 'error', status: 404, body: err('not_found', 'Escala não encontrada') };
      }
      if (row.status !== 'draft') {
        return { kind: 'error', status: 409, body: err('not_draft', 'A escala já está publicada') };
      }
      const [overlap] = await tx<{ id: string }[]>`
        select id from schedules
        where status = 'published' and id <> ${id} and team_id = ${teamId}
          and start_date <= ${row.end}::date and end_date >= ${row.start}::date
        limit 1`;
      if (overlap) {
        return {
          kind: 'error',
          status: 409,
          body: err(
            'schedule_overlap_published',
            'O período se sobrepõe a uma escala já publicada',
            { scheduleId: overlap.id },
          ),
        };
      }
      const unassigned = await tx<{ date: string }[]>`
        select date::text as date from shifts
        where schedule_id = ${id} and user_id is null and hours > 0 order by date`;
      const unassignedDates = unassigned.map((r) => r.date);
      if (unassignedDates.length > 0 && parsed.data.confirmUnassigned !== true) {
        return {
          kind: 'error',
          status: 409,
          body: err(
            'confirmation_required',
            'Há dias sem responsável; confirme explicitamente para publicar',
            { unassignedDates },
          ),
        };
      }
      await tx`update shifts set original_user_id = user_id, original_hours = hours,
        updated_at = now() where schedule_id = ${id}`;
      await tx`update schedules set status = 'published',
        published_at = ${publishedAt.toISOString()}::timestamptz, updated_at = now()
        where id = ${id}`;
      await recordAudit(tx, {
        actorId,
        action: 'schedule.publish',
        entityType: 'schedule',
        entityId: id,
        before: { status: 'draft' },
        after: {
          status: 'published',
          from: row.start,
          to: row.end,
          unassignedDates,
          confirmedUnassigned: unassignedDates.length > 0,
        },
      });
      const schedule = (await getSchedule(tx, id))!;
      const event: PublishedEvent = {
        schedule,
        teamId,
        shifts: await listShiftsOfSchedule(tx, id),
        actorId,
      };
      const { onPublished } = deps;
      if (onPublished) await runHookInSavepoint(tx, (sp) => onPublished(event, sp));
      return { kind: 'ok', unassignedDates, event };
    });

    if (outcome.kind === 'error') return c.json(outcome.body, outcome.status);
    return c.json({
      schedule: outcome.event.schedule,
      shifts: outcome.event.shifts,
      unassignedDates: outcome.unassignedDates,
    });
  });

  /**
   * DELETE /schedules/:id — exclui rascunho (descarte) ou escala publicada. Publicada exige
   * `?confirm=true` (o front só envia após o diálogo de confirmação). Plugins podem vetar
   * (`scheduleGuard`, 422 `schedule_delete_blocked`) e recebem o evento `schedule.deleted`.
   */
  router.delete('/schedules/:id', requirePermission('schedule:delete'), async (c) => {
    const id = c.req.param('id');
    if (!z.uuid().safeParse(id).success) {
      return c.json(err('not_found', 'Escala não encontrada'), 404);
    }
    const actorId = c.get('user')!.id;
    const teamId = c.get('teamId')!;
    const confirmed = c.req.query('confirm') === 'true';
    const outcome = await deps.db.begin(async (txRaw): Promise<DeleteOutcome> => {
      const tx = txRaw as unknown as Sql;
      const [row] = await tx<{ status: string; start: string; end: string }[]>`
        select status, start_date::text as start, end_date::text as "end"
        from schedules where id = ${id} and team_id = ${teamId} for update`;
      if (!row) {
        return { kind: 'error', status: 404, body: err('not_found', 'Escala não encontrada') };
      }
      const wasPublished = row.status === 'published';
      if (wasPublished && !confirmed) {
        return {
          kind: 'error',
          status: 409,
          body: err('confirmation_required', 'Confirme a exclusão da escala publicada'),
        };
      }
      const schedule = (await getSchedule(tx, id))!;
      if (deps.scheduleGuard) {
        const blocked = await deps.scheduleGuard(tx, { action: 'delete', schedule, actorId });
        if (blocked) {
          return { kind: 'error', status: 422, body: err('schedule_delete_blocked', blocked) };
        }
      }
      const shifts = wasPublished ? await listShiftsOfSchedule(tx, id) : [];
      await tx`delete from schedules where id = ${id}`;
      await recordAudit(tx, {
        actorId,
        action: wasPublished ? 'schedule.delete' : 'schedule.discard',
        entityType: 'schedule',
        entityId: id,
        before: { status: row.status, from: row.start, to: row.end },
      });
      await publishEvent(tx, 'schedule.deleted', {
        schedule,
        shifts,
        wasPublished,
        actorId,
        teamId,
      });
      return { kind: 'ok' };
    });
    if (outcome.kind === 'error') return c.json(outcome.body, outcome.status);
    return c.body(null, 204);
  });
}
