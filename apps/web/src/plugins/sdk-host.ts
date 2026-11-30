import { useMemo } from 'react';
import { registerWebSdk, type PermissionsState } from '@plantao365/web-sdk';
import { api } from '../api/client';
import type { PermissionRequirement } from '../auth/permissions';
import { usePermissions } from '../auth/usePermissions';
import { useActiveTeam } from '../team/TeamContext';
import { toast } from '../toast/toast-store';

/** Permissões no formato do SDK: chaves livres (as de plugin não estão no catálogo tipado do core). */
function usePluginPermissions(): PermissionsState {
  const { permissions, can } = usePermissions();
  return useMemo(
    () => ({ permissions, can: (requirement) => can(requirement as PermissionRequirement) }),
    [permissions, can],
  );
}

/**
 * Entrega aos plugins os serviços com estado do app. Os componentes visuais já moram no web-sdk;
 * o tipo `WebSdkHost` garante em compilação que o contrato continua compatível.
 */
export function registerPluginSdk(): void {
  registerWebSdk({ api, toast, useActiveTeam, usePermissions: usePluginPermissions });
}
