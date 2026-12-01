/** Parâmetros configuráveis por equipe (Configurações > Parâmetros). */
export interface TeamParameters {
  /** false = a mesma pessoa não pode ser escalada em dois dias seguidos. */
  allowConsecutiveShifts: boolean;
}

export const DEFAULT_TEAM_PARAMETERS: TeamParameters = { allowConsecutiveShifts: true };
