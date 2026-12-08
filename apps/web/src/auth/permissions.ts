/**
 * Chaves de permissão do catálogo do core (`apps/api/src/permissions/catalog.ts`, matriz em
 * docs/permissions.md). A lista tipa `can()`/`<Can>`/`RequirePermission` para que erro de digitação
 * quebre o typecheck; a decisão real é sempre a da API, que devolve as permissões efetivas.
 */
export const CORE_PERMISSIONS = [
  'schedule:view',
  'schedule:view-own',
  'schedule:view-draft',
  'schedule:create',
  'schedule:edit',
  'schedule:publish',
  'schedule:delete',
  'work-hours:view',
  'work-hours:view-weekday-times',
  'work-hours:edit',
  'shift-exception:view',
  'shift-exception:edit',
  'shift-exception:delete',
  'swap:view-own',
  'swap:view-team',
  'swap:create',
  'swap:respond',
  'swap:cancel',
  'swap:approve',
  'balance:view-own',
  'balance:view-team',
  'balance-adjustment:create',
  'balance-adjustment:delete',
  'team:view',
  'team:create',
  'team:edit',
  'team:delete',
  'team-member:view',
  'team-member:edit',
  'team-member:delete',
  'member:view',
  'member:create',
  'member:edit',
  'member:view-colleagues',
  'member:view-contact',
  'profile:edit',
  'holiday:view',
  'holiday:create',
  'holiday:edit',
  'holiday:delete',
  'holiday:recalculate',
  'unavailability:view-own',
  'unavailability:view-team',
  'unavailability:create-own',
  'unavailability:create-team',
  'unavailability:edit-own',
  'unavailability:edit-team',
  'unavailability:delete-own',
  'unavailability:delete-team',
  'collective-vacation:create',
  'collective-vacation:edit',
  'collective-vacation:delete',
  'preference:view-own',
  'preference:edit-own',
  'preference:view-team',
  'audit:view',
  'parameter:view',
  'parameter:edit',
  'plugin:use',
  'plugin:view',
  'plugin:install',
  'plugin:enable',
  'plugin:edit',
  'plugin:delete',
  'role:view',
  'role:create',
  'role:edit',
  'role:delete',
  'system-warning:view',
  'system-version:view',
] as const;

export type CorePermission = (typeof CORE_PERMISSIONS)[number];

/** Permissão de plugin: `<pluginId>.recurso:ação`. */
export type PluginPermission = `${string}.${string}:${string}`;

export type PermissionKey = CorePermission | PluginPermission;

/** Uma permissão, ou uma lista em que basta ter uma delas. */
export type PermissionRequirement = PermissionKey | readonly PermissionKey[];
