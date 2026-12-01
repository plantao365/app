import type { Sql } from '../db.js';
import { DEFAULT_TEAM_PARAMETERS, type TeamParameters } from './types.js';

/** Parâmetros da equipe; sem linha gravada, os padrões. */
export async function getTeamParameters(sql: Sql, teamId: string): Promise<TeamParameters> {
  const [row] = await sql<{ allowConsecutiveShifts: boolean }[]>`
    select allow_consecutive_shifts as "allowConsecutiveShifts"
    from team_parameters where team_id = ${teamId}`;
  return row ? { allowConsecutiveShifts: row.allowConsecutiveShifts } : DEFAULT_TEAM_PARAMETERS;
}

export async function saveTeamParameters(
  sql: Sql,
  teamId: string,
  next: TeamParameters,
): Promise<void> {
  await sql`
    insert into team_parameters (team_id, allow_consecutive_shifts)
    values (${teamId}, ${next.allowConsecutiveShifts})
    on conflict (team_id) do update set
      allow_consecutive_shifts = excluded.allow_consecutive_shifts, updated_at = now()`;
}
