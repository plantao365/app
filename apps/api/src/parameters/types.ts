/** Parâmetros configuráveis por equipe (Configurações > Parâmetros). */
export interface TeamParameters {
  /** false = a mesma pessoa não pode ser escalada em dois dias seguidos. */
  allowConsecutiveShifts: boolean;
  /** true = membros com convite pendente (ainda não aceito) entram na geração da escala. */
  includePendingMembers: boolean;
}

export const DEFAULT_TEAM_PARAMETERS: TeamParameters = {
  allowConsecutiveShifts: true,
  includePendingMembers: false,
};
