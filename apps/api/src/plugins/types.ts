import { z } from 'zod';
import { settingsSchemaSchema, type SettingsSchema } from './settings-schema.js';

/** Versão do contrato do kernel (ver packages/plugin-sdk). Mude o major ao quebrar o contrato. */
export const KERNEL_API_VERSION = '2.0.0';

export const PLUGIN_STATUSES = ['installed', 'enabled', 'disabled', 'failed'] as const;
export type PluginStatus = (typeof PLUGIN_STATUSES)[number];

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Caminho relativo dentro do pacote: sem `..`, `.`, barra inicial nem caracteres especiais. */
export const packagePath = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/)
  .refine((p) => p.split('/').every((s) => s !== '.' && s !== '..'), 'caminho inválido');

const PERMISSION_PART = /^[a-z][a-z0-9-]{0,39}$/;
export const MAX_PLUGIN_PERMISSIONS = 100;

/** Permissão declarada pelo plugin; o kernel a publica como `<id>.<resource>:<action>`. */
export const pluginPermissionSchema = z.object({
  resource: z.string().regex(PERMISSION_PART, 'resource em kebab-case (ex.: contact)'),
  action: z.string().regex(PERMISSION_PART, 'action em kebab-case (ex.: view-own)'),
  label: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(300),
});
export type PluginPermissionDeclaration = z.infer<typeof pluginPermissionSchema>;

/** Chave completa da permissão declarada, prefixada com o id do plugin. */
export const pluginPermissionKey = (
  pluginId: string,
  p: Pick<PluginPermissionDeclaration, 'resource' | 'action'>,
) => `${pluginId}.${p.resource}:${p.action}`;

export const pluginManifestSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{1,39}$/)
    // Colidiriam com rotas de /api/plugins e do front.
    .refine(
      (id) => !['catalog', 'core', 'keys', 'manifest', 'store', 'upload'].includes(id),
      'reservado',
    ),
  name: z.string().trim().min(1).max(100),
  version: z.string().regex(SEMVER),
  description: z.string().trim().max(500).optional(),
  /** Faixa do contrato do kernel, no formato `^MAJOR.MINOR.PATCH`. */
  kernelApi: z.string().regex(/^\^\d+\.\d+\.\d+$/),
  server: z.object({ entry: packagePath }).optional(),
  /**
   * Rotas do plugin (relativas a /api/extensions/<id>) que o convidado pode ler (GET/HEAD).
   * Segmentos `:param` casam qualquer valor; sem isso, convidado recebe 403.
   */
  guestReadPaths: z
    .array(z.string().regex(/^(\/(:?[A-Za-z0-9_-]+))+$|^\/$/))
    .max(20)
    .optional(),
  web: z.object({ entry: packagePath }).optional(),
  /** Gravado pela CLI quando o CSS do pacote passou no lint de estilo; obrigatório com `web`. */
  styleCheck: z.literal('passed').optional(),
  /** Campos da configuração (subconjunto de JSON Schema); gera o formulário em /plugins/:id. */
  settingsSchema: settingsSchemaSchema.optional(),
  /**
   * Permissões que o plugin oferece ao cadastro de papéis. Declarar não concede acesso: só o Admin
   * recebe automaticamente; o resto é configurado nos papéis.
   */
  permissions: z
    .array(pluginPermissionSchema)
    .max(MAX_PLUGIN_PERMISSIONS)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((p, index) => {
        const key = `${p.resource}:${p.action}`;
        if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', path: [index], message: `permissão duplicada: ${key}` });
        }
        seen.add(key);
      });
    })
    .optional(),
});
export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export interface PluginSummary {
  id: string;
  name: string;
  version: string;
  description: string | null;
  status: PluginStatus;
  error: string | null;
  settings: Record<string, unknown>;
  settingsSchema: SettingsSchema | null;
  /** Carregado nesta instância da API. */
  active: boolean;
  installedAt: string;
  updatedAt: string;
}

export type PluginErrorCode =
  | 'invalid_package'
  | 'incompatible_kernel'
  | 'version_conflict'
  | 'plugin_not_found'
  | 'activation_failed'
  | 'invalid_settings'
  | 'store_disabled'
  | 'store_unavailable';

const STATUS: Record<PluginErrorCode, 400 | 404 | 409 | 422 | 502 | 503> = {
  invalid_settings: 422,
  invalid_package: 400,
  incompatible_kernel: 422,
  version_conflict: 409,
  plugin_not_found: 404,
  activation_failed: 422,
  store_disabled: 503,
  store_unavailable: 502,
};

/** Erro de regra do kernel, devolvido pela API como `{ error, message }`. */
export class PluginError extends Error {
  constructor(
    readonly code: PluginErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PluginError';
  }

  get status() {
    return STATUS[this.code];
  }
}
