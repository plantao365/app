import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import {
  can,
  declarePermissions,
  FORBIDDEN,
  requirePermission,
  type AuthEnv,
} from '../auth/index.js';
import type { McpStatus } from '../parameters/index.js';
import { isKernelCompatible } from './package.js';
import type { PluginRegistry } from './registry.js';
import { describeCatalogPlugin, type PluginStore } from './store.js';
import { PluginError } from './types.js';

export interface PluginsRouterDeps {
  registry: PluginRegistry;
  /** Loja de plugins; sem ela, o catálogo responde 503 `store_disabled`. */
  store?: PluginStore;
  /** Token da CLI (`plantao-plugin install --token`); sem valor, só `plugin:install` instala. */
  installToken?: string;
  /** MCP e alterações ligados nesta instalação (a tela avisa quando não). */
  mcpStatus?: McpStatus;
}

const sameSecret = (a: string, b: string) => {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
};

const base64 = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);
const toolsSchema = z.array(z.string().max(150)).max(200);
// Sem assinatura do pacote (v1): o aceite do risco é obrigatório na própria API.
const installSchema = z.object({
  archive: base64,
  acceptRisk: z.literal(true),
  /** Acessos ao core autorizados na revisão; sem a lista, só se mantém o já autorizado. */
  grants: z.array(z.string().max(60)).max(20).optional(),
  mcpEnabled: z.boolean().optional(),
  mcpDisabledTools: toolsSchema.optional(),
  mcpWriteTools: toolsSchema.optional(),
});
const mcpSchema = z.object({
  enabled: z.boolean(),
  disabledTools: toolsSchema.optional(),
  writeTools: toolsSchema.optional(),
});
const inspectSchema = z.object({ archive: base64 });
const settingsSchema = z.object({ settings: z.record(z.string(), z.unknown()) });
const versionSchema = z.object({ version: z.string().min(1).max(50) });
const scopesSchema = z.array(z.string().max(60)).max(20);
const catalogInstallSchema = versionSchema.extend({
  grants: scopesSchema.optional(),
  mcpEnabled: z.boolean().optional(),
  mcpDisabledTools: toolsSchema.optional(),
  mcpWriteTools: toolsSchema.optional(),
});
const grantsSchema = z.object({ scopes: scopesSchema.min(1) });

const fail = (c: Context, err: unknown) => {
  if (err instanceof PluginError)
    return c.json({ error: err.code, message: err.message }, err.status);
  throw err;
};

/**
 * Administração (`/plugins`) e rotas dos plugins (`/extensions/<id>/...`). Montado sob /api,
 * depois de sessão, CSRF e equipe: as rotas do plugin já recebem o usuário resolvido.
 */
export function createPluginsRouter({
  registry,
  store,
  installToken,
  mcpStatus = () => Promise.resolve({ enabled: false, writeEnabled: false }),
}: PluginsRouterDeps): Hono<AuthEnv> {
  const mcpFlags = async () => {
    const { enabled, writeEnabled } = await mcpStatus();
    return { mcpServer: enabled, mcpWrite: writeEnabled };
  };
  const router = new Hono<AuthEnv>();

  // Instalar e mudar plugins executa código no servidor: cada ação tem sua permissão.
  const view = requirePermission('plugin:view');
  const install = requirePermission('plugin:install');
  const enable = requirePermission('plugin:enable');

  /** Install: `plugin:install` ou `Authorization: Bearer <PLUGIN_INSTALL_TOKEN>` (CLI). */
  const canInstall = declarePermissions(['plugin:install'], async (c, next) => {
    const auth = c.req.header('authorization');
    if (auth?.startsWith('Bearer ')) {
      if (!installToken || !sameSecret(auth.slice(7), installToken)) {
        return c.json({ error: 'unauthenticated' }, 401);
      }
      return next();
    }
    return install(c, next);
  });

  /**
   * Rotas dos plugins: sem `plugin:use`, só a leitura que o manifesto libera em `guestReadPaths`.
   * Requisição anônima segue adiante: quem exige sessão é a rota do próprio plugin.
   */
  const pluginAccess = declarePermissions(['plugin:use'], async (c, next) => {
    const user = c.get('user');
    if (!user || can(user, 'plugin:use')) return next();
    const reading = c.req.method === 'GET' || c.req.method === 'HEAD';
    if (reading && registry.guestReadPaths().some((re) => re.test(c.req.path))) return next();
    return c.json(FORBIDDEN, 403);
  });

  const requireStore = () => {
    if (!store) throw new PluginError('store_disabled', 'A loja de plugins não está configurada.');
    return store;
  };
  const invalidBody = (c: Context, message: string) =>
    c.json({ error: 'invalid_body', message }, 400);

  router.get('/plugins/manifest', requirePermission('plugin:use'), (c) =>
    c.json({ plugins: registry.activeManifests() }),
  );

  router.get('/plugins', view, async (c) => c.json({ plugins: await registry.list() }));

  // Plugins por acesso ao core: alimenta a tela de permissões (quem vê papéis) e a de plugins.
  router.get('/plugins/core-access', requirePermission('plugin:view', 'role:view'), async (c) =>
    c.json({ access: await registry.coreAccessUsage() }),
  );

  /** Revisão antes de instalar: compatibilidade e acessos pedidos, sem gravar nada. */
  router.post(
    '/plugins/inspect',
    install,
    bodyLimit({
      maxSize: 15 * 1024 * 1024,
      onError: (c) => c.json({ error: 'payload_too_large', message: 'Pacote grande demais.' }, 413),
    }),
    async (c) => {
      const body = inspectSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return invalidBody(c, 'Envie archive em base64.');
      try {
        const review = await registry.inspect(Buffer.from(body.data.archive, 'base64'));
        return c.json({ review, ...(await mcpFlags()) });
      } catch (err) {
        return fail(c, err);
      }
    },
  );

  // Rotas fixas antes de `/plugins/:id`.
  router.get('/plugins/catalog', view, async (c) => {
    try {
      const catalog = await requireStore().catalog();
      const installed = new Map((await registry.list()).map((p) => [p.id, p.version]));
      return c.json({
        plugins: catalog.plugins.map((p) =>
          describeCatalogPlugin(p, installed.get(p.id) ?? null, (range) =>
            isKernelCompatible(range),
          ),
        ),
      });
    } catch (err) {
      return fail(c, err);
    }
  });

  /** Revisão de uma versão da loja antes de instalar ou atualizar; nada é gravado. */
  router.post('/plugins/catalog/:id/inspect', install, async (c) => {
    const body = versionSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalidBody(c, 'Informe a versão.');
    try {
      const { archive } = await requireStore().download(c.req.param('id'), body.data.version);
      return c.json({ review: await registry.inspect(archive), ...(await mcpFlags()) });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.post('/plugins/catalog/:id/install', install, async (c) => {
    const body = catalogInstallSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalidBody(c, 'Informe a versão.');
    const id = c.req.param('id');
    try {
      const { archive } = await requireStore().download(id, body.data.version);
      const manifest = await registry.install(
        archive,
        c.get('user')!.id,
        { id, version: body.data.version },
        body.data.grants,
        body.data.mcpEnabled,
        body.data.mcpDisabledTools,
        body.data.mcpWriteTools,
      );
      return c.json(
        { plugin: manifest, message: `Plugin ${manifest.name} ${manifest.version} instalado.` },
        201,
      );
    } catch (err) {
      return fail(c, err);
    }
  });

  router.get('/plugins/:id', view, async (c) => {
    try {
      return c.json({ plugin: await registry.get(c.req.param('id')), ...(await mcpFlags()) });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.post(
    '/plugins',
    canInstall,
    bodyLimit({
      maxSize: 15 * 1024 * 1024,
      onError: (c) => c.json({ error: 'payload_too_large', message: 'Pacote grande demais.' }, 413),
    }),
    async (c) => {
      const body = installSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) {
        return c.json(
          {
            error: 'invalid_body',
            message: 'Envie archive em base64 e acceptRisk: true (aceite do risco da instalação).',
          },
          400,
        );
      }
      try {
        const manifest = await registry.install(
          Buffer.from(body.data.archive, 'base64'),
          // Via token da CLI não há usuário: a auditoria fica sem ator (sistema).
          c.get('user')?.id ?? null,
          undefined,
          body.data.grants,
          body.data.mcpEnabled,
          body.data.mcpDisabledTools,
          body.data.mcpWriteTools,
        );
        return c.json(
          { plugin: manifest, message: `Plugin ${manifest.name} ${manifest.version} instalado.` },
          201,
        );
      } catch (err) {
        return fail(c, err);
      }
    },
  );

  /** Atualiza um plugin instalado com um pacote de versão maior; mantém status e configuração. */
  router.post(
    '/plugins/:id/update',
    install,
    bodyLimit({
      maxSize: 15 * 1024 * 1024,
      onError: (c) => c.json({ error: 'payload_too_large', message: 'Pacote grande demais.' }, 413),
    }),
    async (c) => {
      const body = installSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) {
        return invalidBody(c, 'Envie archive em base64 e acceptRisk: true (aceite do risco).');
      }
      const id = c.req.param('id');
      try {
        const manifest = await registry.install(
          Buffer.from(body.data.archive, 'base64'),
          c.get('user')!.id,
          { id, upgrade: true },
          body.data.grants,
          body.data.mcpEnabled,
          body.data.mcpDisabledTools,
          body.data.mcpWriteTools,
        );
        return c.json({
          plugin: manifest,
          message: `Plugin ${manifest.name} atualizado para ${manifest.version}.`,
        });
      } catch (err) {
        return fail(c, err);
      }
    },
  );

  /** Autoriza acessos ao core pendentes sem reenviar o pacote. */
  router.post('/plugins/:id/grants', install, async (c) => {
    const body = grantsSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalidBody(c, 'Informe os acessos a autorizar.');
    const user = c.get('user')!;
    try {
      await registry.authorize(
        c.req.param('id'),
        body.data.scopes,
        user.id,
        can(user, 'plugin:enable'),
      );
      return c.json({ message: 'Acesso autorizado.' });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.post('/plugins/:id/enable', enable, async (c) => {
    try {
      await registry.enable(c.req.param('id'), c.get('user')!.id);
      return c.json({ message: 'Plugin habilitado.' });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.post('/plugins/:id/disable', enable, async (c) => {
    try {
      await registry.disable(c.req.param('id'), c.get('user')!.id);
      return c.json({ message: 'Plugin desabilitado.' });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.put('/plugins/:id/mcp', enable, async (c) => {
    const body = mcpSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalidBody(c, 'Informe enabled.');
    try {
      await registry.setMcp(c.req.param('id'), body.data, c.get('user')!.id);
      return c.json({
        message: body.data.enabled ? 'MCP do plugin ativado.' : 'MCP do plugin desativado.',
      });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.put('/plugins/:id/settings', requirePermission('plugin:edit'), async (c) => {
    const body = settingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: 'invalid_body', message: 'Configuração inválida.' }, 400);
    }
    try {
      await registry.updateSettings(c.req.param('id'), body.data.settings, c.get('user')!.id);
      return c.json({ message: 'Configuração do plugin salva.' });
    } catch (err) {
      return fail(c, err);
    }
  });

  router.delete('/plugins/:id', requirePermission('plugin:delete'), async (c) => {
    try {
      const purge = c.req.query('purge') === 'true';
      await registry.uninstall(c.req.param('id'), c.get('user')!.id, purge);
      return c.json({
        message: purge ? 'Plugin removido com os dados.' : 'Plugin removido; dados mantidos.',
      });
    } catch (err) {
      return fail(c, err);
    }
  });

  const dispatch = (c: Context<AuthEnv>) => {
    const id = c.req.param('pluginId')!;
    const plugin = registry.routerFor(id);
    if (!plugin) return c.json({ error: 'plugin_not_found' }, 404);
    const url = new URL(c.req.url);
    const prefix = `/extensions/${id}`;
    url.pathname = url.pathname.slice(url.pathname.indexOf(prefix) + prefix.length) || '/';
    const user = c.get('user');
    return plugin.fetch(new Request(url, c.req.raw), {
      // Só o que o contrato expõe: o plugin decide por `permissions` (efetivas na equipe ativa).
      user: user && {
        id: user.id,
        email: user.email,
        name: user.name,
        isMaster: user.isMaster,
        permissions: user.permissions,
      },
      teamId: c.get('teamId'),
    });
  };
  router.all('/extensions/:pluginId', pluginAccess, dispatch);
  router.all('/extensions/:pluginId/*', pluginAccess, dispatch);

  return router;
}
