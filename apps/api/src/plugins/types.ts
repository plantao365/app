import { CORE_SCOPES, checkAppRange, type CoreScope } from '@plantao365/plugin-sdk';
import { z } from 'zod';
import { settingsSchemaSchema, type SettingsSchema } from './settings-schema.js';

/** Versão do contrato do kernel (ver packages/plugin-sdk). Mude o major ao quebrar o contrato. */
export const KERNEL_API_VERSION = '2.13.0';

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

/** Acesso ao core pedido pelo plugin; só vale depois de autorizado na instalação. */
export const pluginCoreAccessSchema = z.object({
  scope: z.enum(CORE_SCOPES),
  reason: z.string().trim().min(1).max(300),
});
export type PluginCoreAccessDeclaration = z.infer<typeof pluginCoreAccessSchema>;

/** Seções do menu do app; um plugin só as referencia, não as redeclara. */
export const CORE_NAV_GROUPS = ['schedule', 'admin', 'settings'] as const;
export const MAX_PLUGIN_NAV_GROUPS = 5;

/** Seção de menu que o plugin cria (ou na qual entra, se outro plugin já a declarou). */
export const pluginNavGroupSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{1,29}$/)
    .refine((id) => !(CORE_NAV_GROUPS as readonly string[]).includes(id), 'reservado'),
  label: z.string().trim().min(1).max(40),
});
export type PluginNavGroupDeclaration = z.infer<typeof pluginNavGroupSchema>;

/** Segmentos fixos ou `:param`, relativos a /api/extensions/<id>. */
const PLUGIN_ROUTE = /^(\/(:?[A-Za-z0-9_-]+))+$/;

/** Nomes dos `:param` de um caminho. */
export const pathParams = (path: string): string[] =>
  path
    .split('/')
    .filter((segment) => segment.startsWith(':'))
    .map((segment) => segment.slice(1));

const mcpToolShape = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,29}$/, 'name em snake_case (ex.: list_contacts)'),
  description: z.string().trim().min(1).max(300),
  /** Os `:param` do caminho viram argumentos obrigatórios da ferramenta. */
  path: z.string().max(200).regex(PLUGIN_ROUTE),
  /** Uma das declaradas em `permissions`; só quem a tem vê a ferramenta. */
  permission: z.object({ resource: z.string(), action: z.string() }),
});

/** Ferramenta MCP do plugin (kernel 2.11.0): uma rota GET dele, oferecida a assistentes de IA. */
export const pluginMcpToolSchema = mcpToolShape.extend({
  /** Entrega e-mail e telefone ao assistente; sem isso o kernel os remove da resposta. */
  sharesContactData: z.boolean().optional(),
});
export type PluginMcpToolDeclaration = z.infer<typeof pluginMcpToolSchema>;

/**
 * Ferramenta MCP de alteração (kernel 2.12.0). Chave separada de `mcpTools` de propósito: o kernel
 * 2.11.0 ignoraria um `method` ali e publicaria a rota como consulta.
 */
export const pluginMcpWriteToolSchema = mcpToolShape.extend({
  method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
  /** Argumentos além dos `:param`; vão no corpo da requisição. */
  input: z
    .array(
      z.object({
        name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/),
        type: z.enum(['string', 'integer', 'boolean', 'date']),
        required: z.boolean().optional(),
        description: z.string().trim().min(1).max(300),
      }),
    )
    .max(20)
    .optional(),
});
export type PluginMcpWriteToolDeclaration = z.infer<typeof pluginMcpWriteToolSchema>;

/** Acrescentados pelo servidor MCP às ferramentas; o plugin não pode declará-los. */
const MCP_RESERVED_ARGS = ['confirm', 'confirmImpact', 'teamId'];

const manifestShape = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{1,39}$/)
    // Colidiriam com rotas de /api/plugins e do front.
    .refine(
      (id) =>
        ![
          'catalog',
          'core',
          'core-access',
          'inspect',
          'keys',
          'manifest',
          'store',
          'upload',
        ].includes(id),
      'reservado',
    ),
  name: z.string().trim().min(1).max(100),
  version: z.string().regex(SEMVER),
  description: z.string().trim().max(500).optional(),
  /** Faixa do contrato do kernel, no formato `^MAJOR.MINOR.PATCH`. */
  kernelApi: z.string().regex(/^\^\d+\.\d+\.\d+$/),
  /**
   * Faixa de versões do app (build) com a qual o plugin funciona, ex.: `>=1.33.0 <2.0.0`.
   * Sem ela o install não checa a versão do app (só `kernelApi`).
   */
  plantao365: z
    .string()
    .refine((r) => checkAppRange(r) === null, 'faixa inválida')
    .optional(),
  /** Acessos ao core que o plugin precisa; o administrador revisa e autoriza cada um. */
  requires: z
    .array(pluginCoreAccessSchema)
    .max(CORE_SCOPES.length)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((r, index) => {
        if (seen.has(r.scope)) {
          ctx.addIssue({ code: 'custom', path: [index], message: `acesso duplicado: ${r.scope}` });
        }
        seen.add(r.scope);
      });
    })
    .optional(),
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
  /**
   * Seções do menu que o plugin declara (kernel 2.1.0). Os itens de `nav` apontam para elas pelo
   * `id`. Se outro plugin já declarou o mesmo `id`, os itens entram na mesma seção (vale o
   * rótulo da primeira declaração). Seções do app (`schedule`, `admin`, `settings`) não se declaram.
   */
  navGroups: z
    .array(pluginNavGroupSchema)
    .max(MAX_PLUGIN_NAV_GROUPS)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((g, index) => {
        if (seen.has(g.id)) {
          ctx.addIssue({ code: 'custom', path: [index], message: `seção duplicada: ${g.id}` });
        }
        seen.add(g.id);
      });
    })
    .optional(),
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
  mcpTools: z.array(pluginMcpToolSchema).max(20).optional(),
  mcpWriteTools: z.array(pluginMcpWriteToolSchema).max(20).optional(),
});

export const pluginManifestSchema = manifestShape.superRefine((manifest, ctx) => {
  const declared = new Set((manifest.permissions ?? []).map((p) => `${p.resource}:${p.action}`));
  const names = new Set<string>();
  for (const list of ['mcpTools', 'mcpWriteTools'] as const) {
    (manifest[list] ?? []).forEach((tool, index) => {
      const issue = (field: string, message: string) =>
        ctx.addIssue({ code: 'custom', path: [list, index, field], message });
      if (names.has(tool.name)) issue('name', `ferramenta duplicada: ${tool.name}`);
      names.add(tool.name);
      // Clientes MCP limitam o nome publicado (`<id>_<name>`) a 64 caracteres.
      if (`${manifest.id}_${tool.name}`.length > 64) issue('name', 'nome longo demais');
      const key = `${tool.permission.resource}:${tool.permission.action}`;
      if (!declared.has(key)) issue('permission', `permissão não declarada: ${key}`);
    });
  }
  (manifest.mcpWriteTools ?? []).forEach((tool, index) => {
    const used = new Set(MCP_RESERVED_ARGS);
    for (const arg of [...pathParams(tool.path), ...(tool.input ?? []).map((i) => i.name)]) {
      if (used.has(arg)) {
        ctx.addIssue({
          code: 'custom',
          path: ['mcpWriteTools', index, 'input'],
          message: `argumento repetido ou reservado: ${arg}`,
        });
      }
      used.add(arg);
    }
  });
});
export type PluginManifest = z.infer<typeof pluginManifestSchema>;

/** Acesso ao core pedido pelo plugin e a decisão do administrador. */
export interface PluginCoreAccessSummary {
  scope: CoreScope;
  label: string;
  description: string;
  reason: string;
  granted: boolean;
}

export interface PluginMcpToolSummary {
  name: string;
  description: string;
  sharesContactData: boolean;
  /** Nome da permissão que o usuário precisa ter para usar a ferramenta. */
  permissionLabel: string;
  /** Consulta: falso se o administrador a desligou. Alteração: verdadeiro só se ele a ligou. */
  enabled: boolean;
  /** Na revisão de uma atualização: a versão instalada não tinha a ferramenta. */
  isNew: boolean;
}

export interface PluginSummary {
  id: string;
  name: string;
  version: string;
  description: string | null;
  status: PluginStatus;
  error: string | null;
  settings: Record<string, unknown>;
  settingsSchema: SettingsSchema | null;
  /** Faixa de versões do app declarada no manifesto. */
  plantao365: string | null;
  requires: PluginCoreAccessSummary[];
  /** Ferramentas que o plugin oferece a assistentes de IA; vazio = não implementa MCP. */
  mcpTools: PluginMcpToolSummary[];
  /** Ferramentas de alteração; nascem desligadas. */
  mcpWriteTools: PluginMcpToolSummary[];
  /** Escolha do administrador; desligado, as ferramentas não são publicadas. */
  mcpEnabled: boolean;
  /** Carregado nesta instância da API. */
  active: boolean;
  installedAt: string;
  updatedAt: string;
}

export type PluginErrorCode =
  | 'invalid_package'
  | 'incompatible_kernel'
  | 'incompatible_app'
  | 'invalid_grants'
  | 'invalid_mcp_tools'
  | 'version_conflict'
  | 'not_newer'
  | 'plugin_not_found'
  | 'activation_failed'
  | 'invalid_settings'
  | 'store_disabled'
  | 'store_unavailable';

const STATUS: Record<PluginErrorCode, 400 | 404 | 409 | 422 | 502 | 503> = {
  invalid_settings: 422,
  invalid_package: 400,
  incompatible_kernel: 422,
  incompatible_app: 422,
  invalid_grants: 400,
  invalid_mcp_tools: 400,
  version_conflict: 409,
  not_newer: 409,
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
