import { createMiddleware } from 'hono/factory';
import type { AuthEnv } from '../auth/types.js';
import type { Sql } from '../db.js';
import { resolveTeamAccess } from './service.js';

export const TEAM_HEADER = 'X-Team-Id';

/**
 * Resolve a equipe ativa da requisição em `c.var.teamId`. O front envia `X-Team-Id`; sem o
 * header usa a primeira equipe em que o usuário tem vínculo (ordem alfabética). Todas as equipes
 * são acessíveis; equipe inexistente responde 403. Também aplica ao `user` as permissões efetivas e o rodízio dele na equipe ativa.
 * Montar depois do sessionMiddleware.
 */
export function teamMiddleware({ db }: { db: Sql }) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) {
      c.set('teamId', null);
      return next();
    }
    const requested = c.req.header(TEAM_HEADER);
    const { activeTeam, permissions } = await resolveTeamAccess(db, user, requested);
    if (requested && activeTeam?.id !== requested) {
      return c.json({ error: 'team_forbidden', message: 'Sem acesso a esta equipe' }, 403);
    }
    c.set('teamId', activeTeam?.id ?? null);
    // Permissões e rodízio valem por equipe: a partir daqui `user` reflete a equipe ativa.
    c.set('user', {
      ...user,
      permissions,
      participatesInRotation: activeTeam?.participatesInRotation ?? user.participatesInRotation,
    });
    await next();
  });
}

/** Exige equipe ativa; usuário sem nenhuma equipe recebe 409 `no_team`. */
export const requireTeam = () =>
  createMiddleware<AuthEnv>(async (c, next) => {
    if (!c.get('teamId')) {
      return c.json({ error: 'no_team', message: 'Você não pertence a nenhuma equipe' }, 409);
    }
    await next();
  });
