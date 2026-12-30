import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { requireAuth, requireSession } from '../auth/authz.js';
import type { AuthEnv } from '../auth/types.js';
import type { Sql } from '../db.js';
import { requireMcp, type McpStatus } from '../parameters/index.js';
import { perIpRateLimit } from '../rate-limit.js';
import type { RateLimitStore } from '../rate-limit-store.js';
import {
  ACCESS_TTL_SECONDS,
  createRequest,
  decideRequest,
  exchangeCode,
  getClient,
  getPendingRequest,
  isAllowedRedirectUri,
  listConnections,
  matchesRedirectUri,
  refreshTokens,
  registerClient,
  requestedScopes,
  revokeConnection,
  supportedScopes,
  type TokenPair,
} from './service.js';

export interface OAuthUrls {
  /** Issuer: origem pública da instalação. */
  issuer: string;
  /** URI canônica do servidor MCP (audiência dos tokens). */
  resource: string;
}

export const oauthUrls = (publicUrl: string): OAuthUrls => {
  const issuer = new URL(publicUrl).origin;
  return { issuer, resource: `${issuer}/mcp` };
};

const HOUR_MS = 3_600_000;
const MAX_REGISTRATIONS_PER_HOUR = 60;
/** Fluxo de autorização MCP: poucos por IP; o cap só barra flood anônimo (cria oauth_requests). */
const MAX_AUTHORIZE_PER_HOUR = 120;

const registration = z.object({
  client_name: z.string().trim().min(1).max(100).default('Cliente MCP'),
  redirect_uris: z.array(z.string().max(500).refine(isAllowedRedirectUri)).min(1).max(10),
});

const authorize = z.object({
  response_type: z.literal('code'),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2000).optional(),
});

const tokenRequest = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    code: z.string().min(1),
    client_id: z.string().min(1),
    redirect_uri: z.string().min(1),
    code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
    resource: z.string().optional(),
  }),
  z.object({
    grant_type: z.literal('refresh_token'),
    refresh_token: z.string().min(1),
    client_id: z.string().min(1),
    resource: z.string().optional(),
  }),
]);

/**
 * Rotas anônimas do OAuth e dos metadados. Montadas antes do CSRF e da sessão: são chamadas pelo
 * cliente MCP (de outra origem), que não tem cookie.
 */
export function createOAuthRouter({
  db,
  publicUrl,
  appBaseUrl,
  status,
  now = Date.now,
  rateLimitStore,
  trustedProxyHops = 1,
}: {
  db: Sql;
  publicUrl: string;
  /** Onde o front está (tela de consentimento). */
  appBaseUrl: string;
  /** MCP ligado e se oferece o escopo de escrita. */
  status: McpStatus;
  now?: () => number;
  /** Store compartilhado dos limitadores (produção); sem valor, memória por processo. */
  rateLimitStore?: RateLimitStore;
  /** Proxies confiáveis à frente da API, para resolver o IP real nos limitadores. */
  trustedProxyHops?: number;
}): Hono {
  const { issuer, resource } = oauthUrls(publicUrl);
  const router = new Hono();
  // Por IP, não global: um cliente anônimo não trava o cadastro/autorização dos demais (#219).
  const store = rateLimitStore ? { store: rateLimitStore } : {};
  const registerLimit = perIpRateLimit(MAX_REGISTRATIONS_PER_HOUR, HOUR_MS, {
    now,
    bucket: 'oauth_register',
    trustedProxyHops,
    ...store,
  });
  const authorizeLimit = perIpRateLimit(MAX_AUTHORIZE_PER_HOUR, HOUR_MS, {
    now,
    bucket: 'oauth_authorize',
    trustedProxyHops,
    ...store,
  });

  const open = cors({ origin: '*', allowMethods: ['GET', 'POST', 'OPTIONS'] });
  router.use('/.well-known/*', open);
  router.use('/oauth/register', open);
  router.use('/oauth/token', open);
  const limit = bodyLimit({ maxSize: 16 * 1024 });

  // Caminho a caminho: `/oauth/consent` é tela do front e não passa por aqui.
  for (const path of [
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp',
    '/.well-known/oauth-authorization-server',
    '/oauth/register',
    '/oauth/authorize',
    '/oauth/token',
  ]) {
    router.use(path, requireMcp(status));
  }

  const protectedResource = async (c: Context) =>
    c.json({
      resource,
      authorization_servers: [issuer],
      scopes_supported: supportedScopes((await status()).writeEnabled),
      bearer_methods_supported: ['header'],
      resource_name: 'Plantão365',
    });
  router.get('/.well-known/oauth-protected-resource', protectedResource);
  router.get('/.well-known/oauth-protected-resource/mcp', protectedResource);

  router.get('/.well-known/oauth-authorization-server', async (c) =>
    c.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: supportedScopes((await status()).writeEnabled),
      authorization_response_iss_parameter_supported: true,
    }),
  );

  router.post('/oauth/register', registerLimit, limit, async (c) => {
    const body = registration.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_client_metadata' }, 400);
    const client = await registerClient(db, {
      name: body.data.client_name,
      redirectUris: body.data.redirect_uris,
    });
    return c.json(
      {
        client_id: client.id,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
      201,
    );
  });

  router.get('/oauth/authorize', authorizeLimit, async (c) => {
    const query = c.req.query();
    const client = query.client_id ? await getClient(db, query.client_id) : null;
    const redirectUri = query.redirect_uri;
    // Sem cliente e redirect confiáveis não há para onde devolver o erro: responde aqui.
    if (!client || !redirectUri || !matchesRedirectUri(client.redirectUris, redirectUri)) {
      return c.text('Pedido de autorização inválido.', 400);
    }
    const back = (error: string) => {
      const url = new URL(redirectUri);
      url.searchParams.set('error', error);
      url.searchParams.set('iss', issuer);
      if (query.state !== undefined) url.searchParams.set('state', query.state);
      return c.redirect(url.href, 302);
    };
    const params = authorize.safeParse(query);
    if (!params.success) return back('invalid_request');
    if (query.resource !== undefined && query.resource !== resource) return back('invalid_target');
    const id = await createRequest(db, {
      clientId: client.id,
      redirectUri,
      state: params.data.state ?? null,
      codeChallenge: params.data.code_challenge,
      resource,
      scopes: requestedScopes(query.scope, (await status()).writeEnabled),
    });
    const consent = new URL('/oauth/consent', appBaseUrl);
    consent.searchParams.set('request', id);
    return c.redirect(consent.href, 302);
  });

  router.post('/oauth/token', limit, async (c) => {
    c.header('Cache-Control', 'no-store');
    const body = tokenRequest.safeParse(await c.req.parseBody().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_request' }, 400);
    const data = body.data;
    if (data.resource !== undefined && data.resource !== resource) {
      return c.json({ error: 'invalid_target' }, 400);
    }
    const tokens: TokenPair | null =
      data.grant_type === 'authorization_code'
        ? await exchangeCode(db, {
            code: data.code,
            clientId: data.client_id,
            redirectUri: data.redirect_uri,
            verifier: data.code_verifier,
          })
        : await refreshTokens(db, {
            refreshToken: data.refresh_token,
            clientId: data.client_id,
          });
    if (!tokens) return c.json({ error: 'invalid_grant' }, 400);
    return c.json({
      access_token: tokens.accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: tokens.refreshToken,
      scope: tokens.scope,
    });
  });

  return router;
}

/** Consentimento e revogação, chamados pelo front (sob /api: sessão e CSRF). */
export function createOAuthConsentRouter({
  db,
  publicUrl,
  status,
}: {
  db: Sql;
  publicUrl: string;
  status: McpStatus;
}): Hono<AuthEnv> {
  const { issuer } = oauthUrls(publicUrl);
  const router = new Hono<AuthEnv>();
  const expired = (c: Context) =>
    c.json({ error: 'not_found', message: 'Pedido de autorização expirado ou inválido.' }, 404);

  for (const path of ['/oauth/requests/:id', '/me/connections', '/me/connections/:id']) {
    router.use(path, requireMcp(status));
  }

  router.get('/oauth/requests/:id', requireAuth(), requireSession(), async (c) => {
    const request = await getPendingRequest(db, c.req.param('id'));
    if (!request) return expired(c);
    return c.json({
      clientName: request.clientName,
      redirectHost: new URL(request.redirectUri).host,
      scopes: request.scopes,
    });
  });

  router.post('/oauth/requests/:id', requireAuth(), requireSession(), async (c) => {
    const body = z
      .object({ approve: z.boolean(), allowWrite: z.boolean().default(false) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: 'invalid_body', message: 'Informe a decisão.' }, 400);
    }
    const redirectTo = await decideRequest(db, {
      id: c.req.param('id'),
      userId: c.get('user')!.id,
      approve: body.data.approve,
      allowWrite: body.data.allowWrite,
      issuer,
    });
    return redirectTo ? c.json({ redirectTo }) : expired(c);
  });

  router.get('/me/connections', requireAuth(), async (c) =>
    c.json(await listConnections(db, c.get('user')!.id)),
  );

  router.delete('/me/connections/:id', requireAuth(), requireSession(), async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!id.success || !(await revokeConnection(db, id.data, c.get('user')!.id))) {
      return c.json({ error: 'not_found', message: 'Conexão não encontrada.' }, 404);
    }
    return c.json({ ok: true });
  });

  return router;
}
