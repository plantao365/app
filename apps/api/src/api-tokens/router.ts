import { Hono } from 'hono';
import { requirePermission, requireSession, type AuthEnv } from '../auth/index.js';
import type { Sql } from '../db.js';
import {
  ApiTokensError,
  apiTokenInputSchema,
  apiTokenOptions,
  apiTokenUpdateSchema,
  createApiToken,
  listApiTokens,
  revokeApiToken,
  updateApiToken,
} from './service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApiTokensRouter({ db }: { db: Sql }): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();

  router.onError((err, c) => {
    if (err instanceof ApiTokensError) {
      return c.json({ error: err.code, message: err.message }, err.status);
    }
    throw err;
  });

  router.get('/api-tokens', requirePermission('api-token:view'), async (c) =>
    c.json(await listApiTokens(db, c.get('user')!)),
  );

  router.get(
    '/api-tokens/options',
    requirePermission('api-token:create', 'api-token:edit'),
    requireSession(),
    async (c) => c.json(await apiTokenOptions(db, c.get('user')!)),
  );

  router.post('/api-tokens', requirePermission('api-token:create'), requireSession(), async (c) => {
    const parsed = apiTokenInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Dados inválidos' },
        400,
      );
    }
    return c.json(await createApiToken(db, c.get('user')!, parsed.data), 201);
  });

  router.patch(
    '/api-tokens/:id',
    requirePermission('api-token:edit'),
    requireSession(),
    async (c) => {
      const id = c.req.param('id');
      const parsed = apiTokenUpdateSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json(
          {
            error: 'invalid_request',
            message: parsed.error.issues[0]?.message ?? 'Dados inválidos',
          },
          400,
        );
      }
      const token = UUID.test(id) && (await updateApiToken(db, c.get('user')!, id, parsed.data));
      if (!token) return c.json({ error: 'token_not_found', message: 'Token não encontrado' }, 404);
      return c.json(token);
    },
  );

  // O dono revoga o próprio com `api-token:edit`; o de outra pessoa exige `api-token:delete`.
  router.delete(
    '/api-tokens/:id',
    requirePermission('api-token:delete', 'api-token:edit'),
    requireSession(),
    async (c) => {
      const id = c.req.param('id');
      if (!UUID.test(id) || !(await revokeApiToken(db, c.get('user')!, id))) {
        return c.json({ error: 'token_not_found', message: 'Token não encontrado' }, 404);
      }
      return c.body(null, 204);
    },
  );

  return router;
}
