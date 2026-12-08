/** Ids fixos dos papéis criados pela migração 0027. */
export const ADMIN_ROLE_ID = '10000000-0000-4000-8000-000000000001';
export const GUEST_ROLE_ID = '10000000-0000-4000-8000-000000000002';
export const MANAGER_ROLE_ID = '10000000-0000-4000-8000-000000000003';
export const MEMBER_ROLE_ID = '10000000-0000-4000-8000-000000000004';

/** Papéis que recebem permissões por padrão; o Admin tem todas sem precisar de concessão. */
export type DefaultRole = 'guest' | 'member' | 'manager';

export interface PermissionDefinition {
  /** `recurso:ação`, em inglês e kebab-case. */
  key: `${string}:${string}`;
  label: string;
  description: string;
  /** Concedidos só quando a permissão aparece pela primeira vez; depois vale o que estiver salvo. */
  defaultRoles: readonly DefaultRole[];
}
