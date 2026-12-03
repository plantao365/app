import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { ROLE_OPTIONS } from './types';
import type { TeamRole } from './types';

export interface RoleOption {
  id: string;
  name: string;
  systemKey: 'admin' | 'guest' | null;
}

/** Papel Membro de fábrica (mesmo id da migração de papéis da API): padrão de um novo vínculo. */
const MEMBER_ROLE_ID = '10000000-0000-4000-8000-000000000004';

/**
 * Papéis cadastrados para escolher num vínculo. Quem não tem `role:view` (ou enquanto carrega,
 * ou se a consulta falhar) recebe `null` e a tela usa as opções fixas Gestor/Membro.
 */
export function useRoleOptions(): RoleOption[] | null {
  const { can } = usePermissions();
  const allowed = can('role:view');
  const [roles, setRoles] = useState<RoleOption[] | null>(null);
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api
      .get<RoleOption[]>('/api/roles', controller.signal)
      .then(setRoles)
      .catch(() => {
        // sem a lista, a tela mantém Gestor/Membro
      });
    return () => controller.abort();
  }, [allowed]);
  return allowed ? roles : null;
}

/** Papel inicial de um novo vínculo: Membro, ou o primeiro papel cadastrado. */
export const defaultRoleId = (roles: RoleOption[]): string | undefined =>
  (
    roles.find((r) => r.id === MEMBER_ROLE_ID) ??
    roles.find((r) => r.systemKey === null) ??
    roles[0]
  )?.id;

interface Props {
  label: string;
  roles: RoleOption[] | null;
  role: TeamRole;
  roleId: string | undefined;
  disabled?: boolean;
  /** Papel cadastrado (roleId) ou, no modo fixo, Gestor/Membro (role). */
  onChange: (next: { role: TeamRole } | { roleId: string }) => void;
}

/** Seleção do papel de um vínculo: papéis cadastrados ou, sem acesso a eles, Gestor/Membro. */
export function RoleSelect({ label, roles, role, roleId, disabled, onChange }: Props) {
  if (roles) {
    return (
      <select
        aria-label={label}
        value={roleId ?? defaultRoleId(roles) ?? ''}
        disabled={disabled}
        onChange={(e) => onChange({ roleId: e.target.value })}
      >
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    );
  }
  return (
    <select
      aria-label={label}
      value={role}
      disabled={disabled}
      onChange={(e) => onChange({ role: e.target.value as TeamRole })}
    >
      {ROLE_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
