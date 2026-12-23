import { enqueueEmail, renderPendingConflictsEmail } from '../email/index.js';
import type { Sql } from '../db.js';
import { rolesGrant } from '../permissions/index.js';
import { assessShiftConflicts } from '../schedule-impact/index.js';

/**
 * Quem estava com o convite pendente não recebeu os avisos de conflito. No aceite, se passou a
 * alterar a escala da equipe (`schedule:edit`), recebe um e-mail com os conflitos de hoje em diante
 * das escalas publicadas, os mesmos que a tela mostra. Retorna quantos e-mails foram enfileirados.
 */
export async function notifyPendingConflicts(
  sql: Sql,
  payload: { teamId: string; userId: string },
  opts: { appBaseUrl?: string | undefined; now?: Date; eventId: string },
): Promise<number> {
  const { teamId, userId } = payload;
  const [manager] = await sql<{ email: string; teamName: string }[]>`
    select u.email, t.name as "teamName" from users u
    join team_members m on m.user_id = u.id
    join teams t on t.id = m.team_id
    where u.id = ${userId} and m.team_id = ${teamId} and m.status = 'accepted'
      and u.active and not u.is_master
      and ${rolesGrant(sql, 'schedule:edit', sql`m.role_id, u.role_id`)}`;
  if (!manager) return 0;

  const schedules = await sql<{ id: string }[]>`
    select id from schedules where team_id = ${teamId} and status = 'published'`;
  const shiftIds: string[] = [];
  for (const schedule of schedules) {
    shiftIds.push(...(await assessShiftConflicts(sql, teamId, schedule.id)).keys());
  }
  if (shiftIds.length === 0) return 0;

  const shifts = await sql<{ date: string }[]>`
    select date::text as date from shifts where id = any(${shiftIds}::uuid[])`;
  const rendered = renderPendingConflictsEmail({
    teamName: manager.teamName,
    dates: shifts.map((s) => s.date),
    shifts: shiftIds.length,
    appUrl: opts.appBaseUrl ? new URL('/schedule-admin', opts.appBaseUrl).href : undefined,
  });
  const result = await enqueueEmail(
    sql,
    {
      to: manager.email,
      ...rendered,
      dedupeKey: `pending-conflicts:${opts.eventId}`,
    },
    opts.now,
  );
  return result.duplicate ? 0 : 1;
}
