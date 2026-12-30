import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono, MiddlewareHandler } from 'hono';

/** Caminhos que pertencem à API: nunca caem no fallback da SPA. */
const API_PREFIXES = [
  '/api',
  '/auth',
  '/health',
  '/plugins-assets',
  '/mcp',
  '/oauth/authorize',
  '/oauth/register',
  '/oauth/token',
  '/.well-known',
];

const isApiPath = (path: string) =>
  API_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * CSP do documento da SPA. O front dos plugins roda same-origin (Module Federation carrega os
 * bundles de `/plugins-assets`), então `script-src 'self'` já os cobre e barra script injetado de
 * outra origem — contenção que os escopos de `ctx.core` não dão. `style-src 'unsafe-inline'` é
 * preciso para os estilos inline do React/Vite. Mantenha em sincronia com `apps/web/nginx.conf.template`.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
].join('; ');

const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Content-Security-Policy', CSP);
  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
};

/**
 * Serve o build do front (`apps/web/dist`) a partir da própria API (imagem única).
 * Arquivos em `/assets/` têm hash no nome (cache longo); o restante não é cacheado.
 * Rotas desconhecidas devolvem `index.html` (React Router), exceto `/api`, `/auth` e `/health`.
 * Deve ser montado depois de todas as rotas da API.
 */
export function mountWeb(app: Hono, dir: string): void {
  if (!existsSync(join(dir, 'index.html'))) {
    throw new Error(`WEB_DIST_DIR inválido: index.html não encontrado em ${dir}`);
  }
  const cacheControl: MiddlewareHandler = async (c, next) => {
    await next();
    if (c.res.status !== 200 && c.res.status !== 206) return;
    const immutable = c.req.path.startsWith('/assets/');
    c.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  };
  const skipApi =
    (handler: MiddlewareHandler): MiddlewareHandler =>
    (c, next) =>
      isApiPath(c.req.path) ? next() : handler(c, next);

  app.use('*', skipApi(securityHeaders));
  app.use('*', skipApi(cacheControl));
  app.use('*', skipApi(serveStatic({ root: dir })));
  const spaFallback = serveStatic({ root: dir, path: '/index.html' });
  // Asset inexistente é 404 de verdade, não o HTML da SPA.
  app.use('*', (c, next) => {
    const path = c.req.path;
    return isApiPath(path) || path.startsWith('/assets/') ? next() : spaFallback(c, next);
  });
}
