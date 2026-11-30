import type { Sql } from '../db.js';

/** Permissão de plugin já com a chave completa (`<pluginId>.<recurso>:<ação>`). */
export interface PluginPermissionEntry {
  key: string;
  label: string;
  description: string;
}

/** `source` das linhas de `permissions` do plugin: o próprio id (o do core é 'core'). */
export const pluginPermissionSource = (pluginId: string) => pluginId;

/**
 * Sincroniza o catálogo do plugin com o que o manifesto declara: insere as novas, atualiza os
 * textos das existentes (preserva os papéis que já as têm) e remove as que saíram, com os vínculos
 * delas. Não concede nada a ninguém: o Admin as recebe por ser calculado. `active` segue o estado do
 * plugin (desabilitado = inativas). Chame dentro da transação da instalação.
 */
export async function syncPluginPermissions(
  tx: Sql,
  pluginId: string,
  entries: readonly PluginPermissionEntry[],
  active: boolean,
): Promise<void> {
  const source = pluginPermissionSource(pluginId);
  const keys = entries.map((e) => e.key);
  await tx`delete from permissions where source = ${source} and key <> all(${keys}::text[])`;
  if (entries.length === 0) return;
  const rows = entries.map((e) => {
    const [resource, action] = e.key.split(':') as [string, string];
    return { key: e.key, resource, action, label: e.label, description: e.description, source };
  });
  await tx`
    insert into permissions ${tx(rows)}
    on conflict (key) do update
    set label = excluded.label, description = excluded.description
    where permissions.source = excluded.source`;
  await setPluginPermissionsActive(tx, pluginId, active);
}

/** Ativa ou inativa as permissões do plugin (desabilitar/habilitar/desinstalar), mantendo os vínculos. */
export async function setPluginPermissionsActive(
  db: Sql,
  pluginId: string,
  active: boolean,
): Promise<void> {
  await db`
    update permissions set active = ${active} where source = ${pluginPermissionSource(pluginId)}`;
}

/** Apaga as permissões do plugin e, em cascata, os vínculos delas nos papéis (`--purge`). */
export async function deletePluginPermissions(db: Sql, pluginId: string): Promise<void> {
  await db`delete from permissions where source = ${pluginPermissionSource(pluginId)}`;
}
