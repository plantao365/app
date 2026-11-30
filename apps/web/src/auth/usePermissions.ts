import { useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import type { ActiveRole } from './AuthContext';
import type { PermissionRequirement } from './permissions';

const NONE: readonly string[] = [];

export interface PermissionsState {
  /** Permissões efetivas na equipe ativa. */
  permissions: readonly string[];
  /** Papel cadastrado na equipe ativa (nome exibido no rodapé). */
  activeRole: ActiveRole | null;
  /** Tem a permissão; com uma lista, basta uma delas. Negado por padrão. */
  can: (requirement: PermissionRequirement) => boolean;
}

/** Permissões carregadas com a sessão e recarregadas ao trocar de equipe ou num 403. */
export function usePermissions(): PermissionsState {
  const { user } = useAuth();
  const permissions = user?.permissions ?? NONE;
  const granted = useMemo(() => new Set(permissions), [permissions]);
  const can = useCallback(
    (requirement: PermissionRequirement) =>
      typeof requirement === 'string'
        ? granted.has(requirement)
        : requirement.some((key) => granted.has(key)),
    [granted],
  );
  const activeRole = user?.activeRole ?? null;
  return useMemo(() => ({ permissions, activeRole, can }), [permissions, activeRole, can]);
}
