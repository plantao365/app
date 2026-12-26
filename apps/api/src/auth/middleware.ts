import { createMiddleware } from 'hono/factory';
import type { Sql } from '../db.js';
import { loadApiTokenUser, loadSessionUser, readSessionToken } from './sessions.js';
import type { AuthEnv, SessionCookieOptions } from './types.js';

export interface SessionMiddlewareDeps {
  db: Sql;
  cookieOptions: SessionCookieOptions;
}

/**
 * Carrega o usuário em `c.var.user` (null quando não autenticado); não bloqueia. Com
 * `Authorization: Bearer` vale só o token de API; sem ele, o cookie de sessão.
 */
export function sessionMiddleware({ db }: SessionMiddlewareDeps) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const bearer = /^Bearer (.+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    if (bearer) {
      c.set('user', await loadApiTokenUser(db, bearer));
    } else {
      const token = readSessionToken(c);
      c.set('user', token ? await loadSessionUser(db, token) : null);
    }
    await next();
  });
}
