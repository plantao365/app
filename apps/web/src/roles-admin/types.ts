export interface Role {
  id: string;
  name: string;
  description: string;
  /** 'admin' e 'guest' são papéis de sistema; os demais são `null`. */
  systemKey: 'admin' | 'guest' | null;
  /** Papel padrão: vale para quem não tem papel na equipe. */
  isDefault: boolean;
  permissions: string[];
  /** Vínculos que usam o papel (usuários com papel global + membros de equipe). */
  usageCount: number;
}

export interface CatalogPermission {
  key: string;
  action: string;
  label: string;
  description: string;
}

export interface PermissionGroup {
  /** `core` ou o id do plugin que declarou as permissões. */
  source: string;
  resources: { resource: string; permissions: CatalogPermission[] }[];
}

export interface RoleFormValues {
  name: string;
  description: string;
  permissions: string[];
  isDefault: boolean;
}

export interface RoleFormErrors {
  name?: string;
  description?: string;
}

export const EMPTY_ROLE: RoleFormValues = {
  name: '',
  description: '',
  permissions: [],
  isDefault: false,
};

export const sourceLabel = (source: string): string =>
  source === 'core' ? 'Core' : `Plugin ${source}`;

export function validateRole(values: RoleFormValues): RoleFormErrors {
  const errors: RoleFormErrors = {};
  if (values.name.trim() === '') errors.name = 'Informe o nome.';
  else if (values.name.trim().length > 100) errors.name = 'O nome deve ter até 100 caracteres.';
  if (values.description.trim().length > 500) {
    errors.description = 'A descrição deve ter até 500 caracteres.';
  }
  return errors;
}

/** Permissão do catálogo com recurso e origem, para listar sem aninhamento. */
export interface FlatPermission extends CatalogPermission {
  resource: string;
  source: string;
}

export const flattenCatalog = (groups: PermissionGroup[]): FlatPermission[] =>
  groups.flatMap((g) =>
    g.resources.flatMap((r) =>
      r.permissions.map((p) => ({ ...p, resource: r.resource, source: g.source })),
    ),
  );

export const usageLabel = (count: number): string =>
  count === 0 ? 'Sem uso' : count === 1 ? '1 vínculo' : `${count} vínculos`;
