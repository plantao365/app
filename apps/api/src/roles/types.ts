export interface RoleDto {
  id: string;
  name: string;
  description: string;
  /** 'admin' e 'guest' são papéis de sistema; os demais são `null`. */
  systemKey: 'admin' | 'guest' | null;
  /** Permissões ativas concedidas. O Admin devolve todas as ativas (calculadas). */
  permissions: string[];
  /** Vínculos que usam o papel (usuários com papel global + membros de equipe). */
  usageCount: number;
}

export interface PermissionDto {
  key: string;
  action: string;
  label: string;
  description: string;
}

/** Catálogo ativo agrupado por origem (`core` ou id do plugin) e por recurso. */
export interface PermissionGroupDto {
  source: string;
  resources: { resource: string; permissions: PermissionDto[] }[];
}

export interface RoleInput {
  name: string;
  description: string;
  permissions: string[];
}
