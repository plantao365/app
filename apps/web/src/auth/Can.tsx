import type { ReactNode } from 'react';
import type { PermissionRequirement } from './permissions';
import { usePermissions } from './usePermissions';

/** Renderiza os filhos só com a permissão (ou uma de várias); sem ela, `fallback`. */
export function Can({
  permission,
  fallback = null,
  children,
}: {
  permission: PermissionRequirement;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { can } = usePermissions();
  return <>{can(permission) ? children : fallback}</>;
}
