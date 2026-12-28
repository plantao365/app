import { Hono } from 'hono';
import { z } from 'zod';
import {
  AUDIT_RETENTION_MAX_DAYS,
  AUDIT_RETENTION_MIN_DAYS,
  getAuditRetentionDays,
  recordAudit,
  saveAuditRetentionDays,
} from '../audit/index.js';
import { requirePermission } from '../auth/authz.js';
import type { AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import { requireTeam } from '../teams/middleware.js';
import { getMcpSettings, saveMcpSettings, type McpSettings } from './mcp.js';
import { getTeamParameters, saveTeamParameters } from './service.js';
import {
  GENERATION_WINDOW_MAX_DAYS,
  GENERATION_WINDOW_MIN_DAYS,
  type TeamParameters,
} from './types.js';

export interface ParametersRouterDeps {
  db: Sql;
  /** `MCP_ENABLED` e `MCP_WRITE_ENABLED`: valem enquanto nada for salvo na tela. */
  mcpDefaults?: McpSettings;
}

const putBody = z
  .object({
    allowConsecutiveShifts: z.boolean({ error: 'Valor inválido' }).optional(),
    includePendingMembers: z.boolean({ error: 'Valor inválido' }).optional(),
    generationWindowDays: z
      .number({ error: 'Informe um número de dias' })
      .int('Informe um número inteiro de dias')
      .min(GENERATION_WINDOW_MIN_DAYS, `O mínimo é ${GENERATION_WINDOW_MIN_DAYS} dia`)
      .max(GENERATION_WINDOW_MAX_DAYS, `O máximo é ${GENERATION_WINDOW_MAX_DAYS} dias`)
      .optional(),
  })
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Informe ao menos um parâmetro',
  });

const retentionBody = z
  .object({
    days: z
      .number({ error: 'Informe um número de dias' })
      .int('Informe um número inteiro de dias')
      .min(AUDIT_RETENTION_MIN_DAYS, `O mínimo é ${AUDIT_RETENTION_MIN_DAYS} dia`)
      .max(AUDIT_RETENTION_MAX_DAYS, `O máximo é ${AUDIT_RETENTION_MAX_DAYS} dias`),
  })
  .strict();

const mcpBody = z
  .object({
    enabled: z.boolean({ error: 'Valor inválido' }).optional(),
    writeEnabled: z.boolean({ error: 'Valor inválido' }).optional(),
  })
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Informe ao menos um parâmetro',
  });

/** GET/PUT /parameters: parâmetros da equipe ativa. Valem para as próximas escalas geradas. */
export function createParametersRouter({
  db,
  mcpDefaults = { enabled: false, writeEnabled: false },
}: ParametersRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();
  router.get('/parameters', requirePermission('parameter:view'), requireTeam(), async (c) =>
    c.json(await getTeamParameters(db, c.get('teamId')!)),
  );

  router.put('/parameters', requirePermission('parameter:edit'), requireTeam(), async (c) => {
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
    // Atualização parcial: o que não veio mantém o valor atual.
    const after = await db.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const before = await getTeamParameters(tx, teamId);
      const next: TeamParameters = {
        allowConsecutiveShifts: parsed.data.allowConsecutiveShifts ?? before.allowConsecutiveShifts,
        includePendingMembers: parsed.data.includePendingMembers ?? before.includePendingMembers,
        generationWindowDays: parsed.data.generationWindowDays ?? before.generationWindowDays,
      };
      await saveTeamParameters(tx, teamId, next);
      await recordAudit(tx, {
        actorId: c.get('user')!.id,
        action: 'parameters.update',
        entityType: 'parameters',
        entityId: null,
        before: { ...before },
        after: { ...next },
      });
      return next;
    });
    return c.json(after);
  });

  // Retenção da auditoria é global (audit_log não é separado por equipe), mas segue as mesmas
  // permissões dos demais parâmetros.
  router.get('/parameters/audit-retention', requirePermission('parameter:view'), async (c) =>
    c.json({ days: await getAuditRetentionDays(db) }),
  );

  router.put('/parameters/audit-retention', requirePermission('parameter:edit'), async (c) => {
    const parsed = retentionBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: parsed.error.issues[0]?.message ?? 'Dados inválidos',
        },
        400,
      );
    }
    await db.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const before = await getAuditRetentionDays(tx);
      await saveAuditRetentionDays(tx, parsed.data.days);
      await recordAudit(tx, {
        actorId: c.get('user')!.id,
        action: 'parameters.audit_retention.update',
        entityType: 'parameters',
        entityId: null,
        before: { days: before },
        after: { days: parsed.data.days },
      });
    });
    return c.json(parsed.data);
  });

  // O MCP expõe dados de todas as equipes a um provedor de IA: global e só com `mcp:edit`.
  router.get('/parameters/mcp', requirePermission('mcp:edit'), async (c) =>
    c.json(await getMcpSettings(db, mcpDefaults)),
  );

  router.put('/parameters/mcp', requirePermission('mcp:edit'), async (c) => {
    const parsed = mcpBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: parsed.error.issues[0]?.message ?? 'Dados inválidos',
        },
        400,
      );
    }
    const { enabled, writeEnabled } = parsed.data;
    const after = await db.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const before = await getMcpSettings(tx, mcpDefaults);
      await saveMcpSettings(tx, {
        ...(enabled !== undefined && { enabled }),
        ...(writeEnabled !== undefined && { writeEnabled }),
      });
      const next = await getMcpSettings(tx, mcpDefaults);
      await recordAudit(tx, {
        actorId: c.get('user')!.id,
        action: 'parameters.mcp.update',
        entityType: 'parameters',
        entityId: null,
        before: { ...before },
        after: { ...next },
      });
      return next;
    });
    return c.json(after);
  });

  return router;
}
