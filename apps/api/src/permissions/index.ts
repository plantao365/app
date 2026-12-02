export { CORE_PERMISSIONS, TEAM_ADMIN_PERMISSION, type CorePermissionKey } from './catalog.js';
export { compatRole, memberRoleId, ROLE_MARKERS, type MemberRole, type Role } from './compat.js';
export {
  deletePluginPermissions,
  pluginPermissionSource,
  setPluginPermissionsActive,
  syncPluginPermissions,
  type PluginPermissionEntry,
} from './plugin-catalog.js';
export {
  defaultRoleId,
  permissionsOfRoles,
  permissionsOfUser,
  rolesGrant,
  syncCorePermissions,
} from './service.js';
export {
  ADMIN_ROLE_ID,
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  MEMBER_ROLE_ID,
  type DefaultRole,
  type PermissionDefinition,
} from './types.js';
