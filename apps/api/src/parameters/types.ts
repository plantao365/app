/** Parâmetros configuráveis por equipe (Configurações > Parâmetros). */
export interface TeamParameters {
  /** false = a mesma pessoa não pode ser escalada em dois dias seguidos. */
  allowConsecutiveShifts: boolean;
  /** true = membros com convite pendente (ainda não aceito) entram na geração da escala. */
  includePendingMembers: boolean;
  /** Janela de geração: a escala só pode ser gerada até hoje + N dias (1 a 365). */
  generationWindowDays: number;
}

export const GENERATION_WINDOW_MIN_DAYS = 1;
export const GENERATION_WINDOW_MAX_DAYS = 365;
export const GENERATION_WINDOW_DEFAULT_DAYS = 30;

export const DEFAULT_TEAM_PARAMETERS: TeamParameters = {
  allowConsecutiveShifts: true,
  includePendingMembers: false,
  generationWindowDays: GENERATION_WINDOW_DEFAULT_DAYS,
};
