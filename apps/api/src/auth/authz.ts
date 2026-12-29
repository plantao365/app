import type { MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { CorePermissionKey } from '../permissions/index.js';
import type { AuthEnv, AuthUser } from './types.js';

/** Marca no middleware o que a rota exige; o teste de rotas falha se alguma de /api não tiver. */
const DECLARED = Symbol('permissions');

export const declarePermissions = <M extends MiddlewareHandler<AuthEnv>>(
  keys: readonly CorePermissionKey[],
  middleware: M,
): M => Object.assign(middleware, { [DECLARED]: keys });

/** Permissões declaradas pelo middleware ([] = só autenticado); undefined se ele não declara. */
export const declaredPermissions = (handler: unknown): readonly CorePermissionKey[] | undefined =>
  (handler as { [DECLARED]?: readonly CorePermissionKey[] })[DECLARED];

/** Permissão efetiva na equipe ativa. */
export const can = (user: AuthUser, key: CorePermissionKey): boolean =>
  user.permissions.includes(key);

export const FORBIDDEN = {
  error: 'forbidden',
  message: 'Você não tem permissão para esta ação',
} as const;

/** Rota "só autenticado": exige sessão válida e nenhuma permissão; sem usuário responde 401. */
export const requireAuth = () =>
  declarePermissions(
    [],
    createMiddleware<AuthEnv>(async (c, next) => {
      if (!c.get('user')) return c.json({ error: 'unauthenticated' }, 401);
      await next();
    }),
  );

/** Ação pessoal que um token de API não faz pelo dono (criar token, aceitar convite, consentir). */
export const requireSession = () =>
  createMiddleware<AuthEnv>(async (c, next) => {
    if (c.get('user')?.apiToken) return c.json(FORBIDDEN, 403);
    await next();
  });

/**
 * Exige sessão e ao menos uma das permissões na equipe ativa (negado por padrão). Quando há mais
 * de uma ("as minhas" ou "as da equipe"), o handler decide o alcance sobre cada registro.
 */
export const requirePermission = (...keys: [CorePermissionKey, ...CorePermissionKey[]]) =>
  declarePermissions(
    keys,
    createMiddleware<AuthEnv>(async (c, next) => {
      const user = c.get('user');
      if (!user) return c.json({ error: 'unauthenticated' }, 401);
      if (!keys.some((key) => can(user, key))) return c.json(FORBIDDEN, 403);
      await next();
    }),
  );
