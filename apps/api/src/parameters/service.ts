import type { Sql } from '../db.js';
import { DEFAULT_TEAM_PARAMETERS, type TeamParameters } from './types.js';

/** Parâmetros da equipe; sem linha gravada, os padrões. */
export async function getTeamParameters(sql: Sql, teamId: string): Promise<TeamParameters> {
  const [row] = await sql<TeamParameters[]>`
    select allow_consecutive_shifts as "allowConsecutiveShifts",
      include_pending_members as "includePendingMembers",
      generation_window_days as "generationWindowDays"
    from team_parameters where team_id = ${teamId}`;
  return row
    ? {
        allowConsecutiveShifts: row.allowConsecutiveShifts,
        includePendingMembers: row.includePendingMembers,
        generationWindowDays: row.generationWindowDays,
      }
    : DEFAULT_TEAM_PARAMETERS;
}

export async function saveTeamParameters(
  sql: Sql,
  teamId: string,
  next: TeamParameters,
): Promise<void> {
  await sql`
    insert into team_parameters (team_id, allow_consecutive_shifts, include_pending_members,
      generation_window_days)
    values (${teamId}, ${next.allowConsecutiveShifts}, ${next.includePendingMembers},
      ${next.generationWindowDays})
    on conflict (team_id) do update set
      allow_consecutive_shifts = excluded.allow_consecutive_shifts,
      include_pending_members = excluded.include_pending_members,
      generation_window_days = excluded.generation_window_days,
      updated_at = now()`;
}
