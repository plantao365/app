export const PLUGINS_PATH = '/plugins';
export const pluginAdminPath = (id: string) => `${PLUGINS_PATH}/${id}`;
/** Telas dos próprios plugins (rotas declaradas no `./web` de cada um). */
export const pluginPagePath = (id: string, path = '') => `/ext/${id}${path ? `/${path}` : ''}`;

/** Loja desligada até a v3 (#73); religar junto com a flag de mesmo nome na API. */
export const PLUGIN_STORE_ENABLED: boolean = false;

export type PluginsTab = 'installed' | 'store';
export const pluginsTabPath = (tab: PluginsTab) =>
  tab === 'installed' ? PLUGINS_PATH : `${PLUGINS_PATH}?tab=${tab}`;
export const PLUGIN_UPLOAD_PATH = `${PLUGINS_PATH}/upload`;
export const pluginUpdatePath = (id: string) => `${PLUGINS_PATH}/${id}/update`;
export const storePluginPath = (id: string) => `${PLUGINS_PATH}/store/${id}`;
