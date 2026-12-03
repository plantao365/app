import type { Sql } from '../db.js';
import { DEFAULT_TEAM_PARAMETERS, type TeamParameters } from './types.js';

/** Parâmetros da equipe; sem linha gravada, os padrões. */
export async function getTeamParameters(sql: Sql, teamId: string): Promise<TeamParameters> {
  const [row] = await sql<TeamParameters[]>`
    select allow_consecutive_shifts as "allowConsecutiveShifts",
      include_pending_members as "includePendingMembers"
    from team_parameters where team_id = ${teamId}`;
  return row
    ? {
        allowConsecutiveShifts: row.allowConsecutiveShifts,
        includePendingMembers: row.includePendingMembers,
      }
    : DEFAULT_TEAM_PARAMETERS;
}

export async function saveTeamParameters(
  sql: Sql,
  teamId: string,
  next: TeamParameters,
): Promise<void> {
  await sql`
    insert into team_parameters (team_id, allow_consecutive_shifts, include_pending_members)
    values (${teamId}, ${next.allowConsecutiveShifts}, ${next.includePendingMembers})
    on conflict (team_id) do update set
      allow_consecutive_shifts = excluded.allow_consecutive_shifts,
      include_pending_members = excluded.include_pending_members,
      updated_at = now()`;
}
