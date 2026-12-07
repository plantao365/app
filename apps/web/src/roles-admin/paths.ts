export const ROLES_PATH = '/roles';
export const ROLES_NEW_PATH = `${ROLES_PATH}/new`;
export const rolePath = (id: string) => `${ROLES_PATH}/${id}`;
export const PERMISSIONS_PATH = '/permissions';

export type PermissionsTab = 'permissions' | 'core-access';
export const permissionsTabPath = (tab: PermissionsTab) =>
  tab === 'permissions' ? PERMISSIONS_PATH : `${PERMISSIONS_PATH}?tab=${tab}`;
