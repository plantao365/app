export interface TeamParameters {
  allowConsecutiveShifts: boolean;
}

export const CONSECUTIVE_SHIFTS_KEY = 'consecutive-shifts';

export interface ParameterDef {
  key: string;
  name: string;
  description: string;
  /** Texto do valor atual exibido na listagem. */
  valueLabel: (p: TeamParameters) => string;
}

export const PARAMETER_DEFS: ParameterDef[] = [
  {
    key: CONSECUTIVE_SHIFTS_KEY,
    name: 'Mesma pessoa em dias seguidos',
    description: 'Define se a mesma pessoa pode ser escalada no sobreaviso em dois dias seguidos.',
    valueLabel: (p) => (p.allowConsecutiveShifts ? 'Permitido' : 'Não permitido'),
  },
];
