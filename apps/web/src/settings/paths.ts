export const SETTINGS_PATH = '/settings';

export type SettingsTab = 'parameters';

/** Listagem de cada aba; a aba padrão (parâmetros) fica na raiz. */
export const settingsTabPath = (tab: SettingsTab) =>
  tab === 'parameters' ? SETTINGS_PATH : `${SETTINGS_PATH}?tab=${tab}`;

/** Chave do parâmetro na rota de edição. */
export const parameterPath = (key: string) => `${SETTINGS_PATH}/parameters/${key}`;
