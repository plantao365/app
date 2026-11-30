import { Hono } from 'hono';
import { requirePermission, type AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import {
  RolesError,
  createRole,
  deleteRole,
  getRole,
  listPermissions,
  listRoles,
  roleInputSchema,
  updateRole,
} from './service.js';

export interface RolesRouterDeps {
  db: Sql;
}

// Os ids fixos dos papéis de sistema não são UUID versão 4 válidos para z.uuid(); basta o formato.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new RolesError(404, 'role_not_found', 'Papel não encontrado');

export function createRolesRouter({ db }: RolesRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();

  router.onError((err, c) => {
    if (err instanceof RolesError) {
      return c.json({ error: err.code, message: err.message, ...(err.details ?? {}) }, err.status);
    }
    throw err;
  });

  const readInput = async (c: { req: { json: () => Promise<unknown> } }) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = roleInputSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new RolesError(400, 'invalid_request', issues[0]?.message ?? 'Dados inválidos', {
      issues,
    });
  };

  const readId = (raw: string): string => {
    if (!UUID.test(raw)) throw notFound();
    return raw;
  };

  router.get('/permissions', requirePermission('role:view'), async (c) =>
    c.json(await listPermissions(db)),
  );

  router.get('/roles', requirePermission('role:view'), async (c) => c.json(await listRoles(db)));

  router.post('/roles', requirePermission('role:create'), async (c) => {
    const input = await readInput(c);
    return c.json(await createRole(db, c.get('user')!, input), 201);
  });

  router.get('/roles/:id', requirePermission('role:view'), async (c) =>
    c.json(await getRole(db, readId(c.req.param('id')))),
  );

  router.put('/roles/:id', requirePermission('role:edit'), async (c) => {
    const id = readId(c.req.param('id'));
    const input = await readInput(c);
    return c.json(await updateRole(db, c.get('user')!, id, input));
  });

  router.delete('/roles/:id', requirePermission('role:delete'), async (c) => {
    await deleteRole(db, c.get('user')!, readId(c.req.param('id')));
    return c.body(null, 204);
  });

  return router;
}
