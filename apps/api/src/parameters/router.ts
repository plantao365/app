import { Hono } from 'hono';
import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import { requireAuth, requirePermission } from '../auth/authz.js';
import type { AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import { requireTeam } from '../teams/middleware.js';
import { getTeamParameters, saveTeamParameters } from './service.js';

export interface ParametersRouterDeps {
  db: Sql;
}

const putBody = z
  .object({
    allowConsecutiveShifts: z.boolean({ error: 'Valor inválido' }),
  })
  .strict();

/** GET/PUT /parameters: parâmetros da equipe ativa. Valem para as próximas escalas geradas. */
export function createParametersRouter({ db }: ParametersRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();
  router.use('*', requireAuth(), requireTeam());

  router.get('/parameters', requirePermission('parameter:view'), async (c) => c.json(await getTeamParameters(db, c.get('teamId')!)));

  router.put('/parameters', requirePermission('parameter:edit'), async (c) => {
    const parsed = putBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: parsed.error.issues[0]?.message ?? 'Dados inválidos',
        },
        400,
      );
    }
    const teamId = c.get('teamId')!;
    await db.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const before = await getTeamParameters(tx, teamId);
      await saveTeamParameters(tx, teamId, parsed.data);
      await recordAudit(tx, {
        actorId: c.get('user')!.id,
        action: 'parameters.update',
        entityType: 'parameters',
        entityId: null,
        before: { ...before },
        after: { ...parsed.data },
      });
    });
    return c.json(parsed.data);
  });

  return router;
}
