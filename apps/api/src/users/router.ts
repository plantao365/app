import { Hono, type Context } from 'hono';
import type { ZodType } from 'zod';
import { requireAuth, requirePermission, type AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import { compatRole } from '../permissions/index.js';
import { RolesError } from '../roles/index.js';
import { TeamsError } from '../teams/index.js';
import { getTeamParameters } from '../parameters/index.js';
import { requireTeam } from '../teams/middleware.js';
import type { FutureShiftsFinder } from './types.js';
import {
  PROTECTED_PROFILE_FIELDS,
  UsersError,
  canViewUser,
  createUser,
  createUserSchema,
  getProfile,
  listFutureShifts,
  listUsers,
  updateProfile,
  updateProfileSchema,
  updateUser,
  updateUserSchema,
} from './service.js';

export interface UsersRouterDeps {
  db: Sql;
  futureShiftsFinder?: FutureShiftsFinder;
  now?: () => Date;
  appBaseUrl?: string | undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Issue {
  path: string;
  message: string;
}

const invalid = (c: Context, message: string, issues?: Issue[]) =>
  c.json({ error: 'invalid_request', message, ...(issues ? { issues } : {}) }, 400);

async function readJson(c: Context): Promise<{ raw: unknown } | { response: Response }> {
  try {
    return { raw: await c.req.json() };
  } catch {
    return { response: invalid(c, 'Corpo da requisição inválido') };
  }
}

function parseWith<T>(
  c: Context,
  schema: ZodType<T>,
  raw: unknown,
): { data: T } | { response: Response } {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { data: parsed.data };
  const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  return { response: invalid(c, issues[0]?.message ?? 'Dados inválidos', issues) };
}

export function createUsersRouter({ db, futureShiftsFinder, now }: UsersRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();

  router.onError((err, c) => {
    if (err instanceof UsersError) {
      return c.json({ error: err.code, message: err.message, ...(err.details ?? {}) }, err.status);
    }
    if (err instanceof TeamsError) {
      return c.json({ error: err.code, message: err.message }, err.status);
    }
    if (err instanceof RolesError) {
      return c.json({ error: err.code, message: err.message, ...(err.details ?? {}) }, err.status);
    }
    throw err;
  });

  // Papel e rodízio refletem a equipe ativa (o middleware de equipe sobrescreve `user`).
  router.get('/me', requireAuth(), async (c) => {
    const user = c.get('user')!;
    const profile = await getProfile(db, user.id);
    return c.json({
      ...profile,
      role: compatRole(user.permissions),
      participatesInRotation: user.participatesInRotation,
    });
  });

  router.patch('/me', requirePermission('profile:edit'), async (c) => {
    const body = await readJson(c);
    if ('response' in body) return body.response;
    if (body.raw && typeof body.raw === 'object' && !Array.isArray(body.raw)) {
      const forbidden = PROTECTED_PROFILE_FIELDS.filter((f) => f in (body.raw as object));
      if (forbidden.length > 0) {
        return c.json(
          {
            error: 'protected_field',
            message: `Os campos ${forbidden.join(', ')} não podem ser alterados pelo próprio usuário`,
          },
          400,
        );
      }
    }
    const input = parseWith(c, updateProfileSchema, body.raw);
    if ('response' in input) return input.response;
    return c.json(await updateProfile(db, c.get('user')!.id, input.data));
  });

  const colleagues = requirePermission('member:view-colleagues');
  router.get('/users/colleagues', colleagues, requireTeam(), async (c) => {
    const me = c.get('user')!.id;
    const rows = await db<{ id: string; name: string }[]>`
      select u.id, u.name from users u
      join team_members m on m.user_id = u.id and m.team_id = ${c.get('teamId')}
        and m.status = 'accepted'
      where u.active and m.participates_in_rotation and u.id <> ${me}
      order by u.name, u.id`;
    return c.json(rows);
  });

  // Quem pode assumir plantão na equipe ativa: aceitos e, com includePendingMembers, pendentes.
  router.get('/users/assignable', requirePermission('schedule:edit'), requireTeam(), async (c) => {
    const teamId = c.get('teamId')!;
    const { includePendingMembers } = await getTeamParameters(db, teamId);
    const statuses = includePendingMembers ? ['accepted', 'pending'] : ['accepted'];
    const rows = await db<{ id: string; name: string; active: boolean }[]>`
      select u.id, u.name, u.active from users u
      join team_members m on m.user_id = u.id and m.team_id = ${teamId}
        and m.status in ${db(statuses)}
      where not u.is_master
      order by lower(u.name), u.id`;
    return c.json(rows);
  });

  // Qualquer usuário autenticado vê a foto dos colegas (escala no calendário).
  router.get('/users/:id/photo', requireAuth(), async (c) => {
    const id = c.req.param('id');
    const [row] = UUID.test(id)
      ? await db<{ photo: Buffer; type: string }[]>`
          select photo, photo_type as type from users where id = ${id} and photo is not null`
      : [];
    // 404 sem cache: a foto pode chegar no próximo login.
    if (!row) return c.json({ error: 'not_found', message: 'Foto não encontrada' }, 404);
    c.header('cache-control', 'private, max-age=3600');
    c.header('content-type', row.type);
    c.header('x-content-type-options', 'nosniff');
    return c.body(new Uint8Array(row.photo));
  });

  // Cartão de visita de quem está de plantão: nome, e-mail, telefone e crachá.
  router.get('/users/:id/contact', requirePermission('member:view-contact'), async (c) => {
    const id = c.req.param('id');
    const notFound = () => c.json({ error: 'not_found', message: 'Usuário não encontrado' }, 404);
    // Contato (e-mail, telefone, crachá) só de colega: Admin vê todos, os demais só quem
    // compartilha equipe aceita. 404 em vez de 403 para não revelar quem existe.
    if (!UUID.test(id) || !(await canViewUser(db, c.get('user')!, id))) return notFound();
    const [row] = await db<
      {
        id: string;
        name: string;
        email: string;
        phone: string | null;
        badgeNumber: string | null;
      }[]
    >`
      select id, name, email, phone, badge_number as "badgeNumber" from users where id = ${id} and active`;
    if (!row) return notFound();
    return c.json(row);
  });

  router.get('/users', requirePermission('member:view'), async (c) => c.json(await listUsers(db)));

  router.post('/users', requirePermission('member:create'), async (c) => {
    const body = await readJson(c);
    if ('response' in body) return body.response;
    const input = parseWith(c, createUserSchema, body.raw);
    if ('response' in input) return input.response;
    return c.json(await createUser(db, c.get('user')!, input.data), 201);
  });

  router.patch('/users/:id', requirePermission('member:edit'), async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) {
      return c.json({ error: 'not_found', message: 'Usuário não encontrado' }, 404);
    }
    const body = await readJson(c);
    if ('response' in body) return body.response;
    const input = parseWith(c, updateUserSchema, body.raw);
    if ('response' in input) return input.response;
    return c.json(
      await updateUser(db, c.get('user')!, id, input.data, {
        finder: futureShiftsFinder,
        now,
      }),
    );
  });

  router.get('/users/:id/future-shifts', requirePermission('member:view'), async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) {
      return c.json({ error: 'not_found', message: 'Usuário não encontrado' }, 404);
    }
    await getProfile(db, id);
    return c.json({
      shifts: await listFutureShifts(db, futureShiftsFinder, id, (now ?? (() => new Date()))()),
    });
  });

  return router;
}
