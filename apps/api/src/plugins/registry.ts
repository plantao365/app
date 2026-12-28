import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Hono, type MiddlewareHandler } from 'hono';
import type {
  CoreEmailTransport,
  PluginContext,
  PluginDefinition,
  PluginEnv,
  PluginEventHandler,
  PluginJob,
  RotationPrepareHook,
  ScheduleGuardHook,
  SwapGuardHook,
} from '@plantao365/plugin-sdk';
import type { RotationAdjuster } from '@plantao365/shared';
import { recordAudit } from '../audit/index.js';
import {
  impactConfirmationResponse,
  runScheduleImpact,
  type ScheduleImpactNotifier,
} from '../schedule-impact/index.js';
import type { RotationAdjustersProvider } from '../schedules/index.js';
import type { ScheduleGuard } from '../schedules/index.js';
import type { SwapGuard } from '../swaps/index.js';
import { FORBIDDEN, requireAuth } from '../auth/index.js';
import {
  deletePluginPermissions,
  setPluginPermissionsActive,
  syncPluginPermissions,
} from '../permissions/index.js';
import type { Sql } from '../db.js';
import {
  maskSecret,
  SecretConfigError,
  unavailableCipher,
  type SecretCipher,
} from '../crypto/index.js';
import { enqueueEmail, renderEmail } from '../email/index.js';
import { publishEvent } from '../events/index.js';
import type { Logger } from '../logger.js';
import { loadMigrations, migrateUp, type MigrationScope } from '../migrator.js';
import type { DeliveryTarget } from './deliveries.js';
import { startLoop, type Loop } from './loop.js';
import { runInPluginSchema } from './schema-tx.js';
import { validateSettings } from './settings-schema.js';
import {
  CORE_ACCESS,
  createCoreContext,
  describeRequires,
  isAppCompatible,
  isCoreScope,
  readAppVersion,
  type CoreScope,
} from './core-access.js';
import {
  assertStyleCheck,
  compareVersions,
  decodePackage,
  isKernelCompatible,
  sha256,
} from './package.js';
import {
  KERNEL_API_VERSION,
  packagePath,
  PluginError,
  pluginPermissionKey,
  type PluginCoreAccessSummary,
  type PluginManifest,
  type PluginMcpToolDeclaration,
  type PluginMcpToolSummary,
  type PluginMcpWriteToolDeclaration,
  type PluginStatus,
  type PluginSummary,
} from './types.js';

/** Resultado da inspeção de um pacote, mostrado na revisão antes de instalar. */
export interface PluginReview {
  plugin: { id: string; name: string; version: string; description: string | null };
  /** Versão atual do mesmo plugin, se já estiver instalado. */
  installedVersion: string | null;
  kernel: { required: string; current: string; compatible: boolean };
  app: { required: string | null; current: string; compatible: boolean };
  compatible: boolean;
  /** Acessos ao core pedidos; `granted` = já autorizado numa instalação anterior. */
  requires: PluginCoreAccessSummary[];
  /** Permissões que o plugin oferece ao cadastro de papéis. */
  permissions: { key: string; label: string; description: string }[];
  /** Ferramentas que o plugin oferece a assistentes de IA (servidor MCP). */
  mcpTools: PluginMcpToolSummary[];
  /** Ferramentas de alteração; nascem desligadas. */
  mcpWriteTools: PluginMcpToolSummary[];
  /** Escolha atual do administrador; um plugin novo começa disponível. */
  mcpEnabled: boolean;
}

/** Ferramenta MCP de um plugin ativo, com a permissão já completa. */
export interface PluginMcpTool {
  name: string;
  description: string;
  path: string;
  permission: string;
  sharesContactData: boolean;
  /** Só nas de alteração. */
  method?: PluginMcpWriteToolDeclaration['method'];
  input?: PluginMcpWriteToolDeclaration['input'];
}

export type EmailTransportState =
  | { state: 'none' }
  | { state: 'ready'; pluginId: string; transport: CoreEmailTransport }
  | { state: 'unavailable'; pluginId: string };

/** Plugins que pedem cada acesso ao core, para a tela de permissões. */
export interface CoreAccessUsage {
  scope: CoreScope;
  label: string;
  description: string;
  plugins: { id: string; name: string; granted: boolean; status: PluginStatus }[];
}

export interface PluginRegistryDeps {
  sql: Sql;
  logger: Logger;
  /** Onde os pacotes são extraídos (cache local; a fonte de verdade é o banco). */
  pluginsDir: string;
  /** Tempo máximo do `setup` de um plugin. */
  setupTimeoutMs?: number;
  /** Tempo máximo de um hook de plugin dentro de uma mutação do core. */
  hookTimeoutMs?: number;
  /** Regra core do impacto em escala publicada (para `ctx.scheduleImpact.run`). */
  scheduleImpactNotifier?: ScheduleImpactNotifier;
  /** Cifra de segredos do core (`ENCRYPTION_KEY`) para `ctx.crypto`; sem ela fica indisponível. */
  secretCipher?: SecretCipher;
  /** Versão do build do app para a checagem de `plantao365`; padrão: a de `apps/api/package.json`. */
  appVersion?: string;
}

interface ActivePlugin {
  manifest: PluginManifest;
  sha256: string;
  /** Diretório onde o pacote foi extraído. */
  dir: string;
  definition: PluginDefinition | undefined;
  router: Hono<PluginEnv>;
  subscribers: Map<string, PluginEventHandler>;
  jobs: Loop[];
  rotationPrepare: RotationPrepareHook[];
  swapGuards: SwapGuardHook[];
  scheduleGuards: ScheduleGuardHook[];
  emailTransport?: CoreEmailTransport;
  guestReadPaths: RegExp[];
}

type SavepointSql = Sql & { savepoint: <T>(fn: (sp: Sql) => Promise<T>) => Promise<T> };

/** `/items/:id` → `^/api/extensions/<id>/items/[^/]+$`. */
const guestPathRegex = (id: string, route: string) =>
  new RegExp(
    `^/api/extensions/${id}${route === '/' ? '' : route.replace(/:[A-Za-z0-9_-]+/g, '[^/]+')}/?$`,
  );

interface PackageRow {
  version: string;
  sha256: string;
  manifest: PluginManifest;
  archive: Buffer;
  settings: Record<string, unknown>;
  grants: CoreScope[];
}

const majorOf = (version: string) => Number(version.split('.')[0]);
const MIN_JOB_INTERVAL_MS = 1000;
const SYNC_CHANNEL = 'plugins_changed';

export const pluginSchema = (id: string) => `plugin_${id.replaceAll('-', '_')}`;
/** Nome do container Module Federation do plugin (o build do front do plugin usa o mesmo). */
export const remoteName = (id: string) => `plugin_${id.replaceAll('-', '_')}`;
export const PLUGIN_ASSETS_PREFIX = '/plugins-assets';
const migrationScope = (id: string): MigrationScope => ({
  scope: `plugin:${id}`,
  schema: pluginSchema(id),
});
const errorMessage = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).slice(0, 1000);

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} excedeu ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Kernel de plugins: instala pacotes, aplica as migrações no schema do plugin, carrega o
 * `server/index.js` (import dinâmico com cache-busting pelo sha256, então upgrade não exige restart)
 * e expõe rotas, assinaturas de evento e jobs. Falha de um plugin vira status `failed`, nunca
 * derruba o core.
 */
const toolName = (manifest: PluginManifest, tool: { name: string }) =>
  `${manifest.id}_${tool.name}`;

type McpToolList = 'mcpTools' | 'mcpWriteTools';

const describeMcpTools = (
  manifest: PluginManifest,
  list: McpToolList,
  isEnabled: (name: string) => boolean,
  /** Versão instalada, para apontar o que a nova acrescenta. */
  previous?: PluginManifest,
): PluginMcpToolSummary[] =>
  (manifest[list] ?? []).map((tool) => ({
    name: toolName(manifest, tool),
    enabled: isEnabled(toolName(manifest, tool)),
    isNew: !!previous && !previous[list]?.some((t) => t.name === tool.name),
    description: tool.description,
    sharesContactData: 'sharesContactData' in tool && tool.sharesContactData === true,
    permissionLabel:
      manifest.permissions?.find(
        (p) =>
          pluginPermissionKey(manifest.id, p) === pluginPermissionKey(manifest.id, tool.permission),
      )?.label ?? pluginPermissionKey(manifest.id, tool.permission),
  }));

export class PluginRegistry implements DeliveryTarget {
  private readonly active = new Map<string, ActivePlugin>();
  /** Serializa as mutações (install/enable/disable…) desta instância. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Identifica esta réplica nos avisos de `plugins_changed`. */
  private readonly instanceId = randomUUID();

  constructor(private readonly deps: PluginRegistryDeps) {}

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  // ---- consultas usadas pelo core ----

  private activeEmailTransport(): [string, CoreEmailTransport] | undefined {
    for (const [id, plugin] of this.active) {
      if (plugin.emailTransport) return [id, plugin.emailTransport];
    }
    return undefined;
  }

  hasEmailTransport(): boolean {
    return this.activeEmailTransport() !== undefined;
  }

  /**
   * Quem entrega os e-mails: o plugin ativo com transporte, ou o SMTP (`none`). Plugin autorizado e
   * habilitado (ou que falhou) sem transporte ativo é `unavailable`: o e-mail espera, em vez de sair
   * por outro caminho. Desabilitar o plugin devolve a entrega ao SMTP.
   */
  async emailTransport(): Promise<EmailTransportState> {
    const active = this.activeEmailTransport();
    if (active) return { state: 'ready', pluginId: active[0], transport: active[1] };
    const [expected] = await this.deps.sql<{ id: string }[]>`
      select p.id from plugins p
      join plugin_core_grants g on g.plugin_id = p.id and g.scope = 'email:transport'
      where p.status in ('enabled', 'failed')
      order by p.id
      limit 1`;
    return expected ? { state: 'unavailable', pluginId: expected.id } : { state: 'none' };
  }

  activeIds(): string[] {
    return [...this.active.keys()];
  }

  routerFor(id: string): Hono<PluginEnv> | undefined {
    return this.active.get(id)?.router;
  }

  subscribersOf(type: string): string[] {
    return [...this.active].filter(([, p]) => p.subscribers.has(type)).map(([id]) => id);
  }

  handlerFor(pluginId: string, type: string): PluginEventHandler | undefined {
    const handler = this.active.get(pluginId)?.subscribers.get(type);
    if (!handler) return undefined;
    const schema = pluginSchema(pluginId);
    // O handler enxerga as tabelas do plugin sem prefixo, como em `withSchema`. O `search_path`
    // volta ao anterior ao fim, antes de a entrega gravar o próprio status nas tabelas do core.
    return async (tx, event) => {
      const [row] = await tx<{ path: string }[]>`select current_setting('search_path') as path`;
      await tx`select set_config('search_path', ${`"${schema}", public`}, true)`;
      await handler(tx, event);
      await tx`select set_config('search_path', ${row!.path}, true)`;
    };
  }

  /** Rotas de plugin que quem não tem `plugin:use` (ex.: convidado) pode ler. */
  guestReadPaths(): RegExp[] {
    return [...this.active.values()].flatMap((p) => p.guestReadPaths);
  }

  /**
   * Ajustes de rotação dos plugins ativos. Cada `prepare` roda em savepoint e com timeout; o que
   * falhar é ignorado (registrado no log) e o adjuster que lançar vira neutro: a geração não para.
   */
  readonly rotationAdjusters: RotationAdjustersProvider = async (tx, input) => {
    const adjusters: RotationAdjuster[] = [];
    for (const [id, plugin] of this.active) {
      for (const prepare of plugin.rotationPrepare) {
        const adjuster = await this.runHook(id, 'rotation.prepare', tx, (sp) => prepare(sp, input));
        if (adjuster) adjusters.push(this.safeAdjuster(id, adjuster));
      }
    }
    return adjusters;
  };

  /** Primeiro veto dos plugins ativos; falha do hook não bloqueia a troca. */
  readonly swapGuard: SwapGuard = async (tx, input) => {
    for (const [id, plugin] of this.active) {
      for (const guard of plugin.swapGuards) {
        const message = await this.runHook(id, 'swaps.beforeAction', tx, (sp) =>
          guard(sp, { action: input.action, swap: input.swap, actorId: input.actorId }),
        );
        if (message) return message;
      }
    }
    return null;
  };

  /** Primeiro veto dos plugins ativos à exclusão de escala; falha do hook não bloqueia. */
  readonly scheduleGuard: ScheduleGuard = async (tx, input) => {
    for (const [id, plugin] of this.active) {
      for (const guard of plugin.scheduleGuards) {
        const message = await this.runHook(id, 'schedules.beforeDelete', tx, (sp) =>
          guard(sp, { action: input.action, schedule: input.schedule, actorId: input.actorId }),
        );
        if (message) return message;
      }
    }
    return null;
  };

  private async runHook<T>(
    id: string,
    name: string,
    tx: Sql,
    fn: (sp: Sql) => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await (tx as SavepointSql).savepoint((sp) =>
        withTimeout(fn(sp), this.deps.hookTimeoutMs ?? 5000, name),
      );
    } catch (err) {
      this.deps.logger.error({ pluginId: id, hook: name, err: errorMessage(err) }, 'Falha no hook');
      return undefined;
    }
  }

  private safeAdjuster(id: string, adjuster: RotationAdjuster): RotationAdjuster {
    let logged = false;
    const guard =
      <A extends unknown[], R>(fn: (...args: A) => R, fallback: R) =>
      (...args: A): R => {
        try {
          return fn(...args);
        } catch (err) {
          if (!logged) {
            logged = true;
            this.deps.logger.error({ pluginId: id, err: errorMessage(err) }, 'Adjuster falhou');
          }
          return fallback;
        }
      };
    return {
      ...(adjuster.eligible && { eligible: guard(adjuster.eligible.bind(adjuster), true) }),
      ...(adjuster.penalty && { penalty: guard(adjuster.penalty.bind(adjuster), 0) }),
    };
  }

  /** Plugins ativos, para o front montar telas e menus (Fase 3). */
  activeManifests() {
    return [...this.active.values()].map(({ manifest, sha256 }) => ({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      navGroups: manifest.navGroups ?? [],
      web: manifest.web
        ? {
            // `?v=<sha>`: o remoteEntry não tem hash no nome e é servido como immutable; reinstalar
            // a mesma versão com outro conteúdo precisa de URL nova para furar o cache do navegador.
            entry: `${PLUGIN_ASSETS_PREFIX}/${manifest.id}/${manifest.version}/${manifest.web.entry}?v=${sha256.slice(0, 16)}`,
            remote: remoteName(manifest.id),
          }
        : null,
    }));
  }

  /**
   * Caminho no disco de um arquivo do front do plugin ativo, ou `null`. Só serve arquivos da pasta
   * do `web.entry` (nunca o código do servidor nem as migrações) e da versão ativa.
   */
  webAssetPath(id: string, version: string, rel: string): string | null {
    const plugin = this.active.get(id);
    if (!plugin?.manifest.web || plugin.manifest.version !== version) return null;
    if (!packagePath.safeParse(rel).success) return null;
    const webRoot = path.posix.dirname(plugin.manifest.web.entry);
    if (webRoot !== '.' && !rel.startsWith(`${webRoot}/`)) return null;
    return path.join(plugin.dir, rel);
  }

  /** Ferramentas MCP publicadas: plugins ativos nesta instância e não desligados no MCP. */
  async mcpTools(): Promise<PluginMcpTool[]> {
    // Lido do banco a cada requisição MCP: a escolha vale na hora em todas as réplicas.
    const rows = await this.deps.sql<
      {
        id: string;
        mcp_enabled: boolean;
        mcp_disabled_tools: string[];
        mcp_write_tools: string[];
      }[]
    >`select id, mcp_enabled, mcp_disabled_tools, mcp_write_tools from plugins`;
    const choices = new Map(rows.map((row) => [row.id, row]));
    const published = [...this.active.values()].filter(
      (p) => choices.get(p.manifest.id)?.mcp_enabled !== false,
    );
    return published.flatMap(({ manifest }) => {
      const off = choices.get(manifest.id)?.mcp_disabled_tools ?? [];
      const on = choices.get(manifest.id)?.mcp_write_tools ?? [];
      const publish = (tool: PluginMcpToolDeclaration | PluginMcpWriteToolDeclaration) => ({
        ...tool,
        name: toolName(manifest, tool),
        path: `/api/extensions/${manifest.id}${tool.path}`,
        permission: pluginPermissionKey(manifest.id, tool.permission),
        sharesContactData: 'sharesContactData' in tool && tool.sharesContactData === true,
      });
      return [
        ...(manifest.mcpTools ?? []).map(publish).filter((tool) => !off.includes(tool.name)),
        ...(manifest.mcpWriteTools ?? []).map(publish).filter((tool) => on.includes(tool.name)),
      ];
    });
  }

  /** Recusa escolha sobre ferramenta que o plugin não declara. */
  private assertOwnTools(
    manifest: PluginManifest,
    list: McpToolList,
    names: readonly string[],
  ): void {
    const own = new Set((manifest[list] ?? []).map((tool) => toolName(manifest, tool)));
    const unknown = names.filter((name) => !own.has(name));
    if (unknown.length > 0) {
      throw new PluginError(
        'invalid_mcp_tools',
        `Ferramenta que o plugin não declara: ${unknown.join(', ')}.`,
      );
    }
  }

  /** Liga ou desliga o MCP do plugin e, se informado, cada ferramenta; o restante não muda. */
  async setMcp(
    id: string,
    choice: {
      enabled: boolean;
      disabledTools?: string[] | undefined;
      /** Ferramentas de alteração ligadas. */
      writeTools?: string[] | undefined;
    },
    actorId: string,
  ): Promise<void> {
    await this.deps.sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const [before] = await tx<
        {
          mcp_enabled: boolean;
          mcp_disabled_tools: string[];
          mcp_write_tools: string[];
          manifest: PluginManifest;
        }[]
      >`
        select p.mcp_enabled, p.mcp_disabled_tools, p.mcp_write_tools, k.manifest
        from plugins p
        join plugin_packages k on k.plugin_id = p.id and k.version = p.version
        where p.id = ${id} for update of p`;
      if (!before) throw new PluginError('plugin_not_found', 'Plugin não encontrado.');
      const disabled = choice.disabledTools ?? before.mcp_disabled_tools;
      const writeTools = choice.writeTools ?? before.mcp_write_tools;
      if (choice.disabledTools) this.assertOwnTools(before.manifest, 'mcpTools', disabled);
      if (choice.writeTools) this.assertOwnTools(before.manifest, 'mcpWriteTools', writeTools);
      const same = (a: string[], b: string[]) =>
        JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
      if (
        before.mcp_enabled === choice.enabled &&
        same(disabled, before.mcp_disabled_tools) &&
        same(writeTools, before.mcp_write_tools)
      ) {
        return;
      }
      await tx`
        update plugins set mcp_enabled = ${choice.enabled},
          mcp_disabled_tools = ${disabled}::text[],
          mcp_write_tools = ${writeTools}::text[], updated_at = now()
        where id = ${id}`;
      await recordAudit(tx, {
        actorId,
        action: choice.enabled ? 'plugin.mcp_enable' : 'plugin.mcp_disable',
        entityType: 'plugin',
        entityId: id,
        before: {
          mcpEnabled: before.mcp_enabled,
          disabledTools: before.mcp_disabled_tools,
          writeTools: before.mcp_write_tools,
        },
        after: { mcpEnabled: choice.enabled, disabledTools: disabled, writeTools },
      });
    });
  }

  async list(): Promise<PluginSummary[]> {
    const rows = await this.deps.sql<
      {
        id: string;
        version: string;
        status: PluginStatus;
        error: string | null;
        settings: Record<string, unknown>;
        mcp_enabled: boolean;
        mcp_disabled_tools: string[];
        mcp_write_tools: string[];
        manifest: PluginManifest;
        installed_at: Date;
        updated_at: Date;
      }[]
    >`
      select p.id, p.version, p.status, p.error, p.settings, p.mcp_enabled,
        p.mcp_disabled_tools, p.mcp_write_tools, k.manifest,
        p.installed_at,
        p.updated_at
      from plugins p
      join plugin_packages k on k.plugin_id = p.id and k.version = p.version
      order by p.id`;
    const grantRows = await this.deps.sql<{ plugin_id: string; scope: string }[]>`
      select plugin_id, scope from plugin_core_grants`;
    const grantsOf = (id: string) =>
      new Set(grantRows.filter((g) => g.plugin_id === id).map((g) => g.scope));
    return rows.map((r) => ({
      id: r.id,
      name: r.manifest.name,
      version: r.version,
      description: r.manifest.description ?? null,
      status: r.status,
      error: r.error,
      settings: r.settings,
      settingsSchema: r.manifest.settingsSchema ?? null,
      plantao365: r.manifest.plantao365 ?? null,
      requires: describeRequires(r.manifest, grantsOf(r.id)),
      mcpTools: describeMcpTools(
        r.manifest,
        'mcpTools',
        (name) => !r.mcp_disabled_tools.includes(name),
      ),
      mcpWriteTools: describeMcpTools(r.manifest, 'mcpWriteTools', (name) =>
        r.mcp_write_tools.includes(name),
      ),
      mcpEnabled: r.mcp_enabled,
      active: this.active.has(r.id),
      installedAt: r.installed_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    }));
  }

  async get(id: string): Promise<PluginSummary> {
    const plugin = (await this.list()).find((p) => p.id === id);
    if (!plugin) throw new PluginError('plugin_not_found', 'Plugin não encontrado.');
    return plugin;
  }

  // ---- sincronização entre réplicas ----

  /**
   * Cada réplica escuta `plugins_changed`; quem muda um plugin avisa as outras, que recarregam o
   * plugin a partir do banco. A réplica que originou ignora o próprio aviso (já aplicou).
   */
  async startSync(): Promise<{ stop(): Promise<void> }> {
    const { unlisten } = await this.deps.sql.listen(SYNC_CHANNEL, (payload) => {
      let msg: { id?: unknown; from?: unknown };
      try {
        msg = JSON.parse(payload) as typeof msg;
      } catch {
        return;
      }
      if (msg.from === this.instanceId || typeof msg.id !== 'string') return;
      void this.reload(msg.id);
    });
    return { stop: unlisten };
  }

  private async notifyChanged(id: string): Promise<void> {
    const payload = JSON.stringify({ id, from: this.instanceId });
    await this.deps.sql`select pg_notify(${SYNC_CHANNEL}, ${payload})`;
  }

  /** Recarrega o plugin conforme o banco (aviso de outra réplica). */
  reload(id: string): Promise<void> {
    return this.exclusive(async () => {
      await this.deactivate(id);
      const [row] = await this.deps.sql<{ status: PluginStatus }[]>`
        select status from plugins where id = ${id}`;
      if (row?.status !== 'enabled') return;
      // Não marca `failed`: a réplica de origem já gravou o status; aqui só registra a falha local.
      await this.activate(id).catch((err) =>
        this.deps.logger.error(
          { pluginId: id, err: errorMessage(err) },
          'Falha ao recarregar plugin',
        ),
      );
    });
  }

  // ---- ciclo de vida ----

  get appVersion(): string {
    return (this.deps.appVersion ??= readAppVersion());
  }

  /**
   * Lê o pacote sem instalar: compatibilidade (kernel e versão do app), acessos ao core pedidos e
   * permissões oferecidas. Alimenta a tela de revisão; só erro de formato lança.
   */
  async inspect(archive: Buffer): Promise<PluginReview> {
    const pkg = decodePackage(archive);
    const { manifest } = pkg;
    assertStyleCheck(pkg);
    const [installed] = await this.deps.sql<
      {
        version: string;
        mcp_enabled: boolean;
        mcp_disabled_tools: string[];
        mcp_write_tools: string[];
        manifest: PluginManifest;
      }[]
    >`
      select p.version, p.mcp_enabled, p.mcp_disabled_tools, p.mcp_write_tools, k.manifest
      from plugins p
      join plugin_packages k on k.plugin_id = p.id and k.version = p.version
      where p.id = ${manifest.id}`;
    const granted = new Set(
      (
        await this.deps.sql<{ scope: string }[]>`
          select scope from plugin_core_grants where plugin_id = ${manifest.id}`
      ).map((g) => g.scope),
    );
    const kernelOk = isKernelCompatible(manifest.kernelApi);
    const appOk = isAppCompatible(manifest, this.appVersion);
    return {
      plugin: {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description ?? null,
      },
      installedVersion: installed?.version ?? null,
      kernel: { required: manifest.kernelApi, current: KERNEL_API_VERSION, compatible: kernelOk },
      app: { required: manifest.plantao365 ?? null, current: this.appVersion, compatible: appOk },
      compatible: kernelOk && appOk,
      requires: describeRequires(manifest, granted),
      permissions: (manifest.permissions ?? []).map((p) => ({
        key: pluginPermissionKey(manifest.id, p),
        label: p.label,
        description: p.description,
      })),
      mcpTools: describeMcpTools(
        manifest,
        'mcpTools',
        (name) => !installed?.mcp_disabled_tools.includes(name),
        installed?.manifest,
      ),
      mcpWriteTools: describeMcpTools(
        manifest,
        'mcpWriteTools',
        (name) => installed?.mcp_write_tools.includes(name) ?? false,
        installed?.manifest,
      ),
      mcpEnabled: installed?.mcp_enabled ?? true,
    };
  }

  /** Quais plugins pedem cada acesso ao core e se o administrador o autorizou. */
  async coreAccessUsage(): Promise<CoreAccessUsage[]> {
    const plugins = await this.list();
    return (Object.keys(CORE_ACCESS) as CoreScope[]).map((scope) => ({
      scope,
      ...CORE_ACCESS[scope],
      plugins: plugins.flatMap((p) => {
        const access = p.requires.find((r) => r.scope === scope);
        return access
          ? [{ id: p.id, name: p.name, granted: access.granted, status: p.status }]
          : [];
      }),
    }));
  }

  /**
   * Valida formato e compatibilidade e grava o pacote. Reinstalar a mesma versão só é
   * aceito com o mesmo conteúdo. Se o plugin estiver habilitado, a nova versão é ativada na hora.
   */
  install(
    archive: Buffer,
    actorId: string | null,
    /**
     * Install pela loja: o pacote tem de ser o plugin e a versão escolhidos. Em `upgrade` (sem
     * `version`) o plugin já precisa estar instalado e o pacote ter versão maior que a instalada.
     */
    expected?: { id: string; version?: string; upgrade?: boolean },
    /**
     * Acessos ao core autorizados pelo administrador na revisão (o que ele desmarcou fica de fora).
     * Sem a lista (loja, CLI sem `--grant-all`): mantém só o já autorizado que o plugin ainda pede.
     */
    grants?: readonly string[],
    /** Escolha do MCP feita na revisão; sem ela, mantém a atual (plugin novo: disponível). */
    mcpEnabled?: boolean,
    /** Ferramentas MCP desmarcadas na revisão; sem a lista, mantém as já desligadas. */
    mcpDisabledTools?: string[],
    /** Ferramentas de alteração ligadas na revisão; sem a lista, mantém as já ligadas. */
    mcpWriteTools?: string[],
  ): Promise<PluginManifest> {
    return this.exclusive(async () => {
      const pkg = decodePackage(archive);
      const { manifest } = pkg;
      if (
        expected &&
        (manifest.id !== expected.id ||
          (expected.version !== undefined && manifest.version !== expected.version))
      ) {
        throw new PluginError(
          'invalid_package',
          expected.version === undefined
            ? `O pacote é do plugin ${manifest.id}, não de ${expected.id}.`
            : 'O pacote não é o plugin e a versão escolhidos no catálogo.',
        );
      }
      if (expected?.upgrade) {
        const [current] = await this.deps.sql<{ version: string }[]>`
          select version from plugins where id = ${manifest.id}`;
        if (!current) throw new PluginError('plugin_not_found', 'Plugin não encontrado.');
        if (compareVersions(manifest.version, current.version) <= 0) {
          throw new PluginError(
            'not_newer',
            `A versão ${manifest.version} não é mais nova que a instalada (${current.version}).`,
          );
        }
      }
      assertStyleCheck(pkg);
      if (!isKernelCompatible(manifest.kernelApi)) {
        const older = majorOf(manifest.kernelApi.slice(1)) < majorOf(KERNEL_API_VERSION);
        throw new PluginError(
          'incompatible_kernel',
          `O plugin exige o kernel ${manifest.kernelApi}; esta versão é ${KERNEL_API_VERSION}.` +
            (older
              ? ' Instale uma versão do plugin feita para o kernel atual (contrato de permissões).'
              : ''),
        );
      }
      if (!isAppCompatible(manifest, this.appVersion)) {
        throw new PluginError(
          'incompatible_app',
          `O plugin exige o Plantão365 ${manifest.plantao365}; esta versão é ${this.appVersion}.`,
        );
      }
      const requested = new Set((manifest.requires ?? []).map((r) => r.scope as string));
      const unknown = (grants ?? []).filter((g) => !isCoreScope(g) || !requested.has(g));
      if (unknown.length > 0) {
        throw new PluginError(
          'invalid_grants',
          `Acesso autorizado que o plugin não pede: ${unknown.join(', ')}.`,
        );
      }
      if (mcpDisabledTools) this.assertOwnTools(manifest, 'mcpTools', mcpDisabledTools);
      if (mcpWriteTools) this.assertOwnTools(manifest, 'mcpWriteTools', mcpWriteTools);
      const hash = sha256(archive);
      let grantsChanged = false;
      const status = await this.deps.sql.begin(async (txRaw) => {
        const tx = txRaw as unknown as Sql;
        const [existing] = await tx<{ sha256: string }[]>`
          select sha256 from plugin_packages
          where plugin_id = ${manifest.id} and version = ${manifest.version}`;
        if (existing && existing.sha256 !== hash) {
          throw new PluginError(
            'version_conflict',
            `A versão ${manifest.version} de ${manifest.id} já foi instalada com outro conteúdo.`,
          );
        }
        const [row] = await tx<{ status: PluginStatus; mcp_write_tools: string[] }[]>`
          insert into plugins (id, version) values (${manifest.id}, ${manifest.version})
          on conflict (id) do update set version = excluded.version, updated_at = now()
          returning status, mcp_write_tools`;
        // A que saiu do manifesto perde a escolha: se voltar em outra versão, volta desligada.
        const declared = (manifest.mcpWriteTools ?? []).map((tool) => toolName(manifest, tool));
        const writeTools =
          mcpWriteTools ?? row!.mcp_write_tools.filter((name) => declared.includes(name));
        await tx`
          update plugins set mcp_write_tools = ${writeTools}::text[] where id = ${manifest.id}`;
        if (mcpEnabled !== undefined) {
          await tx`update plugins set mcp_enabled = ${mcpEnabled} where id = ${manifest.id}`;
        }
        if (mcpDisabledTools) {
          await tx`
            update plugins set mcp_disabled_tools = ${mcpDisabledTools}::text[]
            where id = ${manifest.id}`;
        }
        if (!existing) {
          await tx`
            insert into plugin_packages (plugin_id, version, sha256, manifest, archive)
            values (${manifest.id}, ${manifest.version}, ${hash},
              ${tx.json(JSON.parse(JSON.stringify(manifest)))}, ${archive})`;
        }
        // Catálogo de permissões: entra o que o plugin declara e sai o que a versão removeu.
        await syncPluginPermissions(
          tx,
          manifest.id,
          (manifest.permissions ?? []).map((p) => ({
            key: pluginPermissionKey(manifest.id, p),
            label: p.label,
            description: p.description,
          })),
          row!.status !== 'disabled',
        );
        const before = new Set(
          (
            await tx<{ scope: string }[]>`
              select scope from plugin_core_grants where plugin_id = ${manifest.id}`
          ).map((g) => g.scope),
        );
        const next = [...new Set(grants ?? [...before].filter((scope) => requested.has(scope)))];
        await tx`
          delete from plugin_core_grants
          where plugin_id = ${manifest.id} and scope <> all(${next}::text[])`;
        if (next.length > 0) {
          await tx`
            insert into plugin_core_grants ${tx(
              next.map((scope) => ({ plugin_id: manifest.id, scope, granted_by: actorId })),
            )}
            on conflict (plugin_id, scope) do nothing`;
        }
        grantsChanged = next.length !== before.size || next.some((scope) => !before.has(scope));
        await recordAudit(tx, {
          actorId,
          action: 'plugin.install',
          entityType: 'plugin',
          entityId: manifest.id,
          after: {
            version: manifest.version,
            sha256: hash,
            grants: next,
            ...(mcpEnabled !== undefined && { mcpEnabled }),
            ...(mcpDisabledTools && { disabledTools: mcpDisabledTools }),
            ...(mcpWriteTools && { writeTools: mcpWriteTools }),
          },
        });
        return row!.status;
      });
      if (
        status === 'enabled' &&
        (grantsChanged || this.active.get(manifest.id)?.sha256 !== hash)
      ) {
        await this.deactivate(manifest.id);
        await this.activateOrFail(manifest.id);
      }
      await this.notifyChanged(manifest.id);
      return manifest;
    });
  }

  /**
   * Autoriza depois da instalação acessos ao core que o plugin instalado pede; não revoga nenhum.
   * Plugin habilitado é reativado para receber o recurso; um `failed` só volta a `enabled` com
   * `recover` (quem autoriza também pode habilitar).
   */
  authorize(
    id: string,
    scopes: readonly string[],
    actorId: string,
    recover = false,
  ): Promise<void> {
    return this.exclusive(async () => {
      const status = await this.deps.sql.begin(async (txRaw) => {
        const tx = txRaw as unknown as Sql;
        const [row] = await tx<{ status: PluginStatus; manifest: PluginManifest }[]>`
          select p.status, k.manifest from plugins p
          join plugin_packages k on k.plugin_id = p.id and k.version = p.version
          where p.id = ${id} for update of p`;
        if (!row) throw new PluginError('plugin_not_found', 'Plugin não encontrado.');
        const requested = new Set((row.manifest.requires ?? []).map((r) => r.scope as string));
        const unknown = scopes.filter((s) => !isCoreScope(s) || !requested.has(s));
        if (unknown.length > 0) {
          throw new PluginError(
            'invalid_grants',
            `Acesso autorizado que o plugin não pede: ${unknown.join(', ')}.`,
          );
        }
        await tx`
          insert into plugin_core_grants ${tx(
            [...new Set(scopes)].map((scope) => ({ plugin_id: id, scope, granted_by: actorId })),
          )}
          on conflict (plugin_id, scope) do nothing`;
        await recordAudit(tx, {
          actorId,
          action: 'plugin.grant',
          entityType: 'plugin',
          entityId: id,
          after: { grants: [...scopes] },
        });
        return row.status;
      });
      const restart = status === 'enabled' || (status === 'failed' && recover);
      if (!restart) return;
      try {
        await this.deactivate(id);
        await this.activateOrFail(id);
        if (status === 'failed') {
          await this.setStatus(id, 'enabled', null, actorId, 'plugin.enable');
        }
      } finally {
        await this.notifyChanged(id);
      }
    });
  }

  enable(id: string, actorId: string): Promise<void> {
    return this.exclusive(async () => {
      await this.requireExists(id);
      if (!this.active.has(id)) await this.activateOrFail(id);
      await this.setStatus(id, 'enabled', null, actorId, 'plugin.enable');
      await this.notifyChanged(id);
    });
  }

  disable(id: string, actorId: string): Promise<void> {
    return this.exclusive(async () => {
      await this.requireExists(id);
      await this.deactivate(id);
      await this.setStatus(id, 'disabled', null, actorId, 'plugin.disable');
      await this.notifyChanged(id);
    });
  }

  updateSettings(id: string, settings: Record<string, unknown>, actorId: string): Promise<void> {
    return this.exclusive(async () => {
      await this.requireExists(id);
      await this.deps.sql.begin(async (txRaw) => {
        const tx = txRaw as unknown as Sql;
        const [before] = await tx<
          { settings: Record<string, unknown>; manifest: PluginManifest }[]
        >`
          select p.settings, k.manifest from plugins p
          join plugin_packages k on k.plugin_id = p.id and k.version = p.version
          where p.id = ${id} for update of p`;
        const errors = validateSettings(before!.manifest.settingsSchema, settings);
        if (errors.length > 0) throw new PluginError('invalid_settings', errors.join(' '));
        await tx`
          update plugins set settings = ${tx.json(JSON.parse(JSON.stringify(settings)))},
            updated_at = now()
          where id = ${id}`;
        await recordAudit(tx, {
          actorId,
          action: 'plugin.settings',
          entityType: 'plugin',
          entityId: id,
          before: JSON.parse(JSON.stringify(before!.settings)),
          after: JSON.parse(JSON.stringify(settings)),
        });
      });
      if (this.active.has(id)) {
        await this.deactivate(id);
        await this.activateOrFail(id);
      }
      await this.notifyChanged(id);
    });
  }

  /** Remove o plugin. Por padrão mantém o schema (dados); `purge` reverte as migrações. */
  uninstall(id: string, actorId: string, purge = false): Promise<void> {
    return this.exclusive(async () => {
      await this.requireExists(id);
      await this.deactivate(id);
      if (purge) {
        const schema = pluginSchema(id);
        await this.deps.sql`drop schema if exists ${this.deps.sql(schema)} cascade`;
        await this.deps.sql`
          delete from schema_migrations where starts_with(name, ${`plugin:${id}/`})`;
      }
      await this.deps.sql.begin(async (txRaw) => {
        const tx = txRaw as unknown as Sql;
        await tx`delete from plugins where id = ${id}`;
        // Sem purge as permissões ficam inativas e os papéis mantêm os vínculos para a reinstalação.
        if (purge) await deletePluginPermissions(tx, id);
        else await setPluginPermissionsActive(tx, id, false);
        await recordAudit(tx, {
          actorId,
          action: 'plugin.uninstall',
          entityType: 'plugin',
          entityId: id,
          after: { purge },
        });
      });
      await this.notifyChanged(id);
    });
  }

  /** No boot: ativa os plugins habilitados; os que falharem ficam `failed`. */
  loadEnabled(): Promise<void> {
    return this.exclusive(async () => {
      const rows = await this.deps.sql<{ id: string }[]>`
        select id from plugins where status = 'enabled' order by id`;
      for (const { id } of rows) {
        await this.activateOrFail(id).catch(() => undefined);
      }
    });
  }

  stopAll(): Promise<void> {
    return this.exclusive(async () => {
      for (const id of [...this.active.keys()]) await this.deactivate(id);
    });
  }

  // ---- internos ----

  private async requireExists(id: string): Promise<void> {
    const [row] = await this.deps.sql`select 1 from plugins where id = ${id}`;
    if (!row) throw new PluginError('plugin_not_found', 'Plugin não encontrado.');
  }

  private async setStatus(
    id: string,
    status: PluginStatus,
    error: string | null,
    actorId: string | null,
    action?: string,
  ): Promise<void> {
    await this.deps.sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      await tx`
        update plugins set status = ${status}, error = ${error}, updated_at = now()
        where id = ${id}`;
      if (status === 'enabled' || status === 'disabled') {
        await setPluginPermissionsActive(tx, id, status === 'enabled');
      }
      if (action) {
        await recordAudit(tx, { actorId, action, entityType: 'plugin', entityId: id });
      }
    });
  }

  private async activateOrFail(id: string): Promise<void> {
    try {
      await this.activate(id);
    } catch (err) {
      const message = errorMessage(err);
      this.deps.logger.error({ pluginId: id, err: message }, 'Falha ao ativar plugin');
      await this.setStatus(id, 'failed', message, null);
      throw new PluginError('activation_failed', `Falha ao ativar o plugin: ${message}`);
    }
  }

  private async activate(id: string): Promise<void> {
    const { sql, logger: rootLogger } = this.deps;
    const [row] = await sql<PackageRow[]>`
      select k.version, k.sha256, k.manifest, k.archive, p.settings
      from plugins p
      join plugin_packages k on k.plugin_id = p.id and k.version = p.version
      where p.id = ${id}`;
    if (!row) throw new PluginError('plugin_not_found', 'Plugin não encontrado.');
    const { manifest } = row;
    row.grants = (
      await sql<{ scope: string }[]>`select scope from plugin_core_grants where plugin_id = ${id}`
    )
      .map((g) => g.scope)
      .filter(isCoreScope);
    const dir = await this.extract(id, row);
    const logger = rootLogger.child({ pluginId: id, pluginVersion: manifest.version });

    const migrationsDir = path.join(dir, 'migrations');
    if (existsSync(migrationsDir)) {
      await migrateUp(sql, await loadMigrations(migrationsDir), migrationScope(id));
    }

    const plugin: ActivePlugin = {
      manifest,
      sha256: row.sha256,
      definition: undefined,
      router: this.createRouter(logger),
      subscribers: new Map(),
      dir,
      jobs: [],
      rotationPrepare: [],
      swapGuards: [],
      scheduleGuards: [],
      guestReadPaths: (manifest.guestReadPaths ?? []).map((r) => guestPathRegex(id, r)),
    };
    const pendingJobs: PluginJob[] = [];
    try {
      if (manifest.server) {
        const url = `${pathToFileURL(path.join(dir, manifest.server.entry)).href}?v=${row.sha256}`;
        const mod = (await import(url)) as { default?: PluginDefinition };
        if (typeof mod.default?.setup !== 'function') {
          throw new Error(`${manifest.server.entry} deve exportar definePlugin({ setup })`);
        }
        plugin.definition = mod.default;
        await withTimeout(
          Promise.resolve(
            mod.default.setup(this.createContext(id, row, plugin, pendingJobs, logger)),
          ),
          this.deps.setupTimeoutMs ?? 10_000,
          'setup',
        );
      }
      plugin.jobs = pendingJobs.map((job) =>
        startLoop(job.run.bind(job), job.intervalMs, (err) =>
          logger.error({ job: job.name, err: errorMessage(err) }, 'Falha no job do plugin'),
        ),
      );
    } catch (err) {
      await Promise.resolve(plugin.definition?.teardown?.()).catch(() => undefined);
      throw err;
    }
    this.active.set(id, plugin);
    logger.info({}, 'Plugin ativado');
  }

  private async deactivate(id: string): Promise<void> {
    const plugin = this.active.get(id);
    if (!plugin) return;
    this.active.delete(id);
    await Promise.all(plugin.jobs.map((j) => j.stop()));
    try {
      await plugin.definition?.teardown?.();
    } catch (err) {
      this.deps.logger.warn({ pluginId: id, err: errorMessage(err) }, 'Falha no teardown');
    }
  }

  /** Extrai o pacote em `<pluginsDir>/<id>/<sha>`; o marcador `.complete` evita cache parcial. */
  private async extract(id: string, row: PackageRow): Promise<string> {
    const dir = path.join(this.deps.pluginsDir, id, row.sha256.slice(0, 16));
    if (existsSync(path.join(dir, '.complete'))) return dir;
    const { files } = decodePackage(row.archive);
    for (const [rel, content] of files) {
      const target = path.join(dir, rel);
      // decodePackage já recusa `..`; a checagem garante que nada escapa do diretório.
      if (!target.startsWith(dir + path.sep)) throw new Error(`Caminho inválido: ${rel}`);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, '.complete'), row.sha256);
    return dir;
  }

  private createRouter(logger: Logger): Hono<PluginEnv> {
    const router = new Hono<PluginEnv>();
    // O dispatcher repassa usuário e equipe resolvidos pelo core no `env` da requisição.
    router.use(async (c, next) => {
      const env = c.env as PluginEnv['Variables'] | undefined;
      c.set('user', env?.user ?? null);
      c.set('teamId', env?.teamId ?? null);
      await next();
    });
    router.onError((err, c) => {
      // Impacto em escala publicada sem confirmação: mesmo 409 das rotas do core.
      const confirmation = impactConfirmationResponse(err, c as never);
      if (confirmation) return confirmation;
      logger.error({ err: errorMessage(err), path: c.req.path }, 'Erro em rota do plugin');
      return c.json({ error: 'plugin_error', message: 'Erro interno no plugin.' }, 500);
    });
    return router;
  }

  private createContext(
    id: string,
    row: PackageRow,
    plugin: ActivePlugin,
    pendingJobs: PluginJob[],
    logger: Logger,
  ): PluginContext {
    const { sql } = this.deps;
    const schema = pluginSchema(id);
    const cipher = this.deps.secretCipher ?? unavailableCipher;
    const grants = new Set(
      row.grants.filter((g) => (row.manifest.requires ?? []).some((r) => r.scope === g)),
    );
    const need = (scope: 'crypto:encrypt' | 'crypto:decrypt') => {
      if (!grants.has(scope)) throw new SecretConfigError('crypto_not_granted');
    };
    return {
      id,
      version: row.version,
      settings: row.settings,
      router: plugin.router,
      db: sql,
      schema,
      withSchema: (fn) => runInPluginSchema(sql, schema, fn as never) as never,
      logger,
      core: createCoreContext(sql, [...grants], (transport) => {
        const current = this.activeEmailTransport();
        if (current && current[0] !== id) {
          throw new Error(`Já existe um transporte de e-mail ativo (plugin ${current[0]})`);
        }
        plugin.emailTransport = transport;
      }),
      audit: (tx, entry) =>
        recordAudit(tx, {
          actorId: entry.actorId,
          action: `${id}.${entry.action}`,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          before: entry.before as never,
          after: entry.after as never,
          reason: entry.reason ?? null,
        }),
      async enqueueEmail(tx, { to, dedupeKey, ...content }) {
        // Layout base do core: o plugin só passa texto, o HTML sai escapado e com o tema do app.
        const rendered = renderEmail(content);
        await enqueueEmail(tx as Sql, {
          to,
          ...rendered,
          ...(dedupeKey && { dedupeKey: `${id}:${dedupeKey}` }),
        });
      },
      events: {
        async publish(tx, name, payload, opts) {
          if (!/^[a-z0-9_.-]{1,80}$/.test(name))
            throw new Error(`Nome de evento inválido: ${name}`);
          await publishEvent(tx, `${id}.${name}` as never, payload as never, opts);
        },
        subscribe(type, handler) {
          plugin.subscribers.set(type, handler as PluginEventHandler);
        },
      },
      jobs: {
        register(job) {
          if (job.intervalMs < MIN_JOB_INTERVAL_MS) {
            throw new Error(`Job ${job.name}: intervalo mínimo de ${MIN_JOB_INTERVAL_MS} ms`);
          }
          pendingJobs.push(job);
        },
      },
      crypto: {
        available: this.deps.secretCipher !== undefined,
        get currentVersion() {
          return cipher.currentVersion;
        },
        encrypt: (plaintext, context) => {
          need('crypto:encrypt');
          return cipher.encrypt(plaintext, context);
        },
        decrypt: (blob, context) => {
          need('crypto:decrypt');
          return cipher.decrypt(blob, context);
        },
        versionOf: (blob) => cipher.versionOf(blob),
        mask: maskSecret,
      },
      auth: {
        requireAuth: () => requireAuth() as unknown as MiddlewareHandler<PluginEnv>,
        // Só as permissões que o próprio plugin declara no manifesto protegem rotas dele.
        requirePermission: (...keys) => {
          const declared = new Set(
            (row.manifest.permissions ?? []).map((p) => pluginPermissionKey(id, p)),
          );
          const foreign = keys.filter((k) => !declared.has(k));
          if (keys.length === 0 || foreign.length > 0) {
            throw new Error(
              `requirePermission: ${foreign.join(', ') || 'nenhuma permissão'} não declarada em ` +
                `permissions do manifesto (só vale <id>.recurso:ação do próprio plugin, ex.: ` +
                `${id}.recurso:ação)`,
            );
          }
          const guard: MiddlewareHandler<PluginEnv> = async (c, next) => {
            const user = c.get('user');
            if (!user) return c.json({ error: 'unauthenticated' }, 401);
            if (!keys.some((k) => user.permissions.includes(k))) return c.json(FORBIDDEN, 403);
            await next();
          };
          return guard;
        },
      },
      hooks: {
        rotation: { prepare: (hook) => void plugin.rotationPrepare.push(hook) },
        swaps: { beforeAction: (hook) => void plugin.swapGuards.push(hook) },
        schedules: { beforeDelete: (hook) => void plugin.scheduleGuards.push(hook) },
      },
      scheduleImpact: {
        run: async (tx, trigger, opts) => {
          const impact = await runScheduleImpact(
            tx as Sql,
            this.deps.scheduleImpactNotifier,
            {
              source: 'plugin',
              pluginId: id,
              actorId: trigger.actorId,
              teamId: trigger.teamId,
              dates: trigger.dates,
              ...(trigger.removed && { removed: true }),
            },
            { logger, confirmed: opts?.confirmed === true },
          );
          return impact;
        },
      },
    };
  }
}
