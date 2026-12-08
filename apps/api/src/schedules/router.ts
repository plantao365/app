import { Hono } from 'hono';
import type { ZodError } from 'zod';
import { can, requireAuth, requirePermission } from '../auth/authz.js';
import type { AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import type { Logger } from '../logger.js';
import {
  assessScheduleConflicts,
  assessShiftConflicts,
  type ScheduleImpactNotifier,
} from '../schedule-impact/index.js';
import { requireTeam } from '../teams/middleware.js';
import { registerEditRoutes, type ShiftChangedHook } from './edit.js';
import { registerGenerateRoute, type RotationAdjustersProvider } from './generate.js';
import { registerPublishRoutes, type PublishedHook, type ScheduleGuard } from './publish.js';
import { registerSettingsRoutes } from './settings.js';
import {
  getSchedule,
  listSchedules,
  listShiftsInRange,
  listShiftsOfSchedule,
  myShiftsQuerySchema,
  shiftsQuerySchema,
} from './service.js';

export interface SchedulesRouterDeps {
  db: Sql;
  now?: () => Date;
  /** Task 9.2: notifica após alteração de plantão em escala publicada. */
  onShiftChanged?: ShiftChangedHook;
  /** Task 9.2: notifica após a publicação de uma escala. */
  onPublished?: PublishedHook;
  /** Plugins: veto da exclusão de escala (422 `schedule_delete_blocked`). */
  scheduleGuard?: ScheduleGuard;
  /** Regra core: avisa tela e gestores quando horários configurados atingem escala publicada. */
  scheduleImpactNotifier?: ScheduleImpactNotifier;
  /** Ajustes de regra de plugins aplicados na geração da escala. */
  rotationAdjusters?: RotationAdjustersProvider;
  logger?: Logger;
}

const invalid = (error: ZodError) => ({
  error: 'invalid_filters',
  message: 'Filtros inválidos',
  issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
});

export function createSchedulesRouter({
  db,
  now,
  onShiftChanged,
  onPublished,
  scheduleGuard,
  scheduleImpactNotifier,
  rotationAdjusters,
  logger,
}: SchedulesRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();
  router.use('*', requireAuth(), requireTeam());

  registerGenerateRoute(router, { db, now, rotationAdjusters });
  registerPublishRoutes(router, { db, now, onPublished, scheduleGuard });
  registerEditRoutes(router, { db, onShiftChanged });
  registerSettingsRoutes(router, { db, scheduleImpactNotifier, logger });

  const view = requirePermission('schedule:view');

  router.get('/schedules', view, async (c) => {
    const seesDrafts = can(c.get('user')!, 'schedule:view-draft');
    const teamId = c.get('teamId')!;
    const schedules = await listSchedules(db, { publishedOnly: !seesDrafts, teamId });
    if (!seesDrafts) return c.json(schedules);
    const conflicts = await assessScheduleConflicts(
      db,
      teamId,
      schedules.map((s) => s.id),
    );
    return c.json(schedules.map((s) => ({ ...s, conflicts: conflicts.get(s.id)! })));
  });

  router.get('/schedules/:id', view, async (c) => {
    const seesDrafts = can(c.get('user')!, 'schedule:view-draft');
    const schedule = await getSchedule(db, c.req.param('id'), c.get('teamId')!);
    if (!schedule || (!seesDrafts && schedule.status !== 'published')) {
      return c.json({ error: 'not_found', message: 'Escala não encontrada' }, 404);
    }
    const shifts = await listShiftsOfSchedule(db, schedule.id);
    if (!seesDrafts) return c.json({ ...schedule, shifts });
    const conflicts = await assessShiftConflicts(db, c.get('teamId')!, schedule.id);
    return c.json({
      ...schedule,
      shifts: shifts.map((s) => ({ ...s, conflicts: conflicts.get(s.id) ?? [] })),
    });
  });

  router.get('/shifts/mine', requirePermission('schedule:view-own'), async (c) => {
    const parsed = myShiftsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json(invalid(parsed.error), 400);
    const shifts = await listShiftsInRange(db, {
      ...parsed.data,
      status: 'published',
      userId: c.get('user')!.id,
      teamId: c.get('teamId')!,
    });
    return c.json(shifts);
  });

  router.get('/shifts', view, async (c) => {
    const parsed = shiftsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json(invalid(parsed.error), 400);
    const status = parsed.data.status ?? 'published';
    if (status !== 'published' && !can(c.get('user')!, 'schedule:view-draft')) {
      return c.json(
        { error: 'forbidden', message: 'Você não tem permissão para ver escalas em rascunho' },
        403,
      );
    }
    return c.json(
      await listShiftsInRange(db, { ...parsed.data, status, teamId: c.get('teamId')! }),
    );
  });

  return router;
}
