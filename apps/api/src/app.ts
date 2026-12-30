import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { HealthStatus } from '@plantao365/shared';
import { pingDb, type Sql } from './db.js';
import { createPgRateLimitStore } from './rate-limit-store.js';
import {
  createAuthRouter,
  csrfProtection,
  requirePermission,
  sessionMiddleware,
  type AuthEnv,
  type AuthOptions,
  type OidcProvider,
} from './auth/index.js';
import { createApiTokensRouter } from './api-tokens/index.js';
import { createAuditRouter } from './audit/index.js';
import { createMcpRouter } from './mcp/index.js';
import { createOAuthConsentRouter, createOAuthRouter } from './oauth/index.js';
import { createBalanceRouter } from './balance/index.js';
import { createOnPublished, createOnShiftChanged } from './notifications/schedule-events.js';
import {
  createPluginAssetsRouter,
  createPluginsRouter,
  type PluginRegistry,
  type PluginStore,
} from './plugins/index.js';
import { createParametersRouter, getMcpSettings } from './parameters/index.js';
import { createPreferencesRouter } from './preferences/index.js';
import { createHolidaysRouter, createOnShiftsRecalculated } from './holidays/index.js';
import {
  countPublishedShiftsOnDates,
  createSchedulesRouter,
  findPublishedShiftsForUser,
} from './schedules/index.js';
import {
  createScheduleImpactNotifier,
  impactConfirmationResponse,
} from './schedule-impact/index.js';
import { createOnSwapEvent } from './notifications/swap-events.js';
import { createRolesRouter } from './roles/index.js';
import { createSwapsRouter } from './swaps/index.js';
import { createSystemRouter, type ConfigWarning } from './system/index.js';
import { createTeamsRouter, teamMiddleware } from './teams/index.js';
import { createUnavailabilityRouter } from './unavailability/index.js';
import { createUsersRouter } from './users/index.js';
import { mountWeb } from './web.js';
import type { Logger } from './logger.js';

export interface AppDeps {
  logger: Logger;
  db?: Sql;
  authOptions?: AuthOptions;
  allowedOrigins?: string[];
  /** Pasta do build do front; quando definida, a API também serve a SPA (imagem única). */
  webDistDir?: string;
  /** Origens do front em outro domínio: habilita CORS com credenciais e as aceita no CSRF. */
  corsOrigins?: string[];
  /** IdP injetado (testes); por padrão usa o Entra ID conforme authOptions. */
  oidcProvider?: OidcProvider;
  /** Recursos desativados por falta de configuração; exibidos como banner ao gestor. */
  configWarnings?: ConfigWarning[];
  /** Kernel de plugins: administração em /api/plugins e rotas em /api/extensions/<id>. */
  plugins?: PluginRegistry;
  /** Token aceito pela CLI no install de plugins. */
  pluginInstallToken?: string;
  /** Loja de plugins (catálogo). */
  pluginStore?: PluginStore;
  /** Servidor MCP em /mcp, com OAuth (ADR 0002); `publicUrl` é a origem pública da API. */
  mcp?: { publicUrl: string };
  /** Proxies confiáveis à frente da API, para resolver o IP real nos limitadores por IP. */
  trustedProxyHops?: number;
}

export function createApp({
  logger,
  db,
  authOptions,
  allowedOrigins,
  webDistDir,
  corsOrigins = [],
  oidcProvider,
  configWarnings = [],
  plugins,
  pluginInstallToken,
  pluginStore,
  mcp,
  trustedProxyHops = 1,
}: AppDeps): Hono {
  const app = new Hono();

  app.use(async (c, next) => {
    const requestId = c.req.header('x-request-id') ?? randomUUID();
    const started = performance.now();
    c.header('x-request-id', requestId);
    await next();
    logger.info(
      {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Math.round(performance.now() - started),
      },
      'request',
    );
  });

  app.onError((err, c) => {
    const confirmation = impactConfirmationResponse(err, c);
    if (confirmation) return confirmation;
    logger.error({ err, method: c.req.method, path: c.req.path }, 'unhandled error');
    return c.json({ error: 'internal_error' }, 500);
  });

  if (db && authOptions) {
    // Para `mountApi`, que é içada e não herda o estreitamento de tipo.
    const sql = db;
    const options = authOptions;
    // Store compartilhado dos limitadores por IP: o limite vale entre todas as réplicas.
    const rateLimitStore = createPgRateLimitStore(sql, logger);
    const csrfOrigins = [
      ...(allowedOrigins ?? [new URL(authOptions.appBaseUrl).origin]),
      ...corsOrigins,
    ];
    if (corsOrigins.length > 0) {
      app.use(
        cors({
          origin: corsOrigins,
          credentials: true,
          allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowHeaders: ['Content-Type', 'Accept', 'X-Requested-With'],
          maxAge: 600,
        }),
      );
    }
    const scheduleImpactNotifier = createScheduleImpactNotifier();
    const mcpStatus = mcp && (() => getMcpSettings(sql));
    if (mcp && mcpStatus) {
      // Antes do CSRF e da sessão: o cliente MCP não tem cookie e autentica por Bearer.
      const { publicUrl } = mcp;
      app.route(
        '/',
        createOAuthRouter({
          db,
          publicUrl,
          appBaseUrl: authOptions.appBaseUrl,
          status: mcpStatus,
          rateLimitStore,
          trustedProxyHops,
        }),
      );
      // Rotas REST só para o despacho das ferramentas: o usuário vem do token, nunca da requisição.
      const internal = new Hono<AuthEnv>();
      internal.onError((err, c) => {
        const confirmation = impactConfirmationResponse(err, c);
        if (confirmation) return confirmation;
        logger.error({ err, path: c.req.path }, 'unhandled error (mcp)');
        return c.json({ error: 'internal_error' }, 500);
      });
      internal.use(async (c, next) => {
        c.set('user', (c.env as AuthEnv['Variables']).user);
        await next();
      });
      internal.use('/api/*', teamMiddleware({ db }));
      // Férias coletivas afetam a equipe toda e ficam fora do MCP, mas dividem rota com as do membro.
      internal.use('/api/*', async (c, next) => {
        const user = c.get('user')!;
        const permissions = user.permissions.filter((p) => !p.startsWith('collective-vacation:'));
        c.set('user', { ...user, permissions });
        await next();
      });
      // Rotas dos plugins (e as de administração, que nenhuma ferramenta alcança).
      if (plugins) internal.route('/api', createPluginsRouter({ registry: plugins }));
      mountApi(internal);
      app.route(
        '/',
        createMcpRouter({
          db,
          logger,
          publicUrl,
          allowedOrigins: csrfOrigins,
          ...(plugins && { pluginTools: () => plugins.mcpTools() }),
          status: mcpStatus,
          send: async (method, path, user, headers, body) =>
            internal.request(
              path,
              body === undefined
                ? { method, headers }
                : {
                    method,
                    headers: { ...headers, 'content-type': 'application/json' },
                    body: JSON.stringify(body),
                  },
              { user },
            ),
        }),
      );
    }
    app.use(csrfProtection({ allowedOrigins: csrfOrigins }));
    app.route(
      '/',
      createAuthRouter({
        db,
        logger,
        options: authOptions,
        rateLimitStore,
        trustedProxyHops,
        ...(oidcProvider && { provider: oidcProvider }),
      }),
    );
    app.use(sessionMiddleware({ db, cookieOptions: { secure: authOptions.cookieSecure } }));
    app.use('/api/*', teamMiddleware({ db }));
    // Antes dos demais: o router de escalas registra `use('*', requireAuth())` sob /api, o que
    // barraria o install por token da CLI (sem sessão) em /api/plugins.
    if (plugins) {
      app.route(
        '/api',
        createPluginsRouter({
          registry: plugins,
          ...(pluginStore && { store: pluginStore }),
          ...(pluginInstallToken && { installToken: pluginInstallToken }),
          ...(mcpStatus && { mcpStatus }),
        }),
      );
      app.route('/', createPluginAssetsRouter({ registry: plugins }));
    }
    if (mcp && mcpStatus) {
      const { publicUrl } = mcp;
      app.route('/api', createOAuthConsentRouter({ db, publicUrl, status: mcpStatus }));
    }
    mountApi(app as unknown as Hono<AuthEnv>);

    // Rotas REST de domínio: montadas no app público e, com MCP, no app interno.
    function mountApi(app: Hono<AuthEnv>) {
      const { appBaseUrl } = options;
      app.route('/api', createTeamsRouter({ db: sql, scheduleImpactNotifier, logger }));
      app.route(
        '/api',
        createSystemRouter({
          warnings: configWarnings,
          emailByPlugin: plugins && (() => plugins.hasEmailTransport()),
        }),
      );
      app.route('/api', createRolesRouter({ db: sql }));
      app.route('/api', createApiTokensRouter({ db: sql }));
      app.route('/api', createAuditRouter({ db: sql, guard: requirePermission('audit:view') }));
      app.route(
        '/api',
        createUsersRouter({
          db: sql,
          futureShiftsFinder: findPublishedShiftsForUser,
          appBaseUrl: appBaseUrl,
        }),
      );
      const notifyDeps = { db: sql, appBaseUrl: appBaseUrl, logger };
      app.route(
        '/api',
        createHolidaysRouter({
          db: sql,
          impactChecker: (sql, dates) => countPublishedShiftsOnDates(sql, dates),
          onShiftsRecalculated: createOnShiftsRecalculated(notifyDeps),
          scheduleImpactNotifier,
          logger,
        }),
      );
      app.route(
        '/api',
        createUnavailabilityRouter({
          db: sql,
          logger,
          conflictChecker: async (sql, args) => {
            const rows = await findPublishedShiftsForUser(sql, args);
            return rows.flatMap((r) => (r.userId ? [{ date: r.date, userId: r.userId }] : []));
          },
          collectiveImpactChecker: (sql, dates, teamId) =>
            countPublishedShiftsOnDates(sql, dates, teamId),
          scheduleImpactNotifier,
        }),
      );
      app.route(
        '/api',
        createSchedulesRouter({
          db: sql,
          onPublished: createOnPublished(notifyDeps),
          onShiftChanged: createOnShiftChanged(notifyDeps),
          scheduleImpactNotifier,
          ...(plugins && {
            rotationAdjusters: plugins.rotationAdjusters,
            scheduleGuard: plugins.scheduleGuard,
          }),
          logger,
        }),
      );
      app.route(
        '/api',
        createSwapsRouter({
          db: sql,
          onSwapEvent: createOnSwapEvent(notifyDeps),
          ...(plugins && { swapGuard: plugins.swapGuard }),
        }),
      );
      app.route('/api', createPreferencesRouter({ db: sql }));
      app.route('/api', createParametersRouter({ db: sql }));
      app.route('/api', createBalanceRouter({ db: sql }));
    }
  }

  app.get('/health', (c) => {
    const body: HealthStatus = { status: 'ok' };
    return c.json(body);
  });

  app.get('/health/ready', async (c) => {
    if (!db) return c.json({ status: 'ok', db: 'disabled' });
    const ok = await pingDb(db);
    return c.json({ status: ok ? 'ok' : 'unavailable', db: ok ? 'up' : 'down' }, ok ? 200 : 503);
  });

  if (webDistDir) mountWeb(app, webDistDir);

  return app;
}
