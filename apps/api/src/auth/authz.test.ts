import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { declaredPermissions, requireAuth, requirePermission } from './authz.js';
import { csrfProtection } from './csrf.js';
import type { AuthEnv, AuthUser } from './types.js';

const user = (...permissions: string[]): AuthUser => ({
  id: 'u1',
  email: 'a@example.com',
  name: 'Ana',
  globalRoleId: null,
  permissions,
  phone: null,
  participatesInRotation: true,
  remindersEnabled: true,
  isMaster: false,
});

function build(current: AuthUser | null) {
  const app = new Hono<AuthEnv>();
  app.use(async (c, next) => {
    c.set('user', current);
    await next();
  });
  app.get('/auth-only', requireAuth(), (c) => c.json({ ok: true }));
  app.get('/one', requirePermission('audit:view'), (c) => c.json({ ok: true }));
  app.get('/any', requirePermission('swap:view-own', 'swap:view-team'), (c) =>
    c.json({ ok: true }),
  );
  return app;
}

describe('requireAuth / requirePermission', () => {
  it('responde 401 sem sessão', async () => {
    const app = build(null);
    for (const path of ['/auth-only', '/one', '/any']) {
      const res = await app.request(path);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'unauthenticated' });
    }
  });

  it('nega por padrão: sem a permissão, 403', async () => {
    const app = build(user('holiday:view'));
    for (const path of ['/one', '/any']) {
      const res = await app.request(path);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: 'forbidden' });
    }
    expect((await app.request('/auth-only')).status).toBe(200);
  });

  it('libera com a permissão; entre várias, basta uma', async () => {
    const app = build(user('audit:view', 'swap:view-team'));
    expect((await app.request('/one')).status).toBe(200);
    expect((await app.request('/any')).status).toBe(200);
  });

  it('marca no middleware o que a rota exige', () => {
    expect(declaredPermissions(requireAuth())).toEqual([]);
    expect(declaredPermissions(requirePermission('audit:view'))).toEqual(['audit:view']);
    expect(declaredPermissions(() => undefined)).toBeUndefined();
  });
});

describe('csrfProtection', () => {
  const app = new Hono();
  app.use(csrfProtection({ allowedOrigins: ['http://localhost:5173'] }));
  app.get('/x', (c) => c.json({ ok: true }));
  app.post('/x', (c) => c.json({ ok: true }));
  app.delete('/x', (c) => c.json({ ok: true }));

  const ok = { 'x-requested-with': 'plantao360' };

  it('blocks unsafe methods without the header', async () => {
    const res = await app.request('/x', { method: 'POST' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'csrf' });
    expect((await app.request('/x', { method: 'DELETE' })).status).toBe(403);
  });

  it('blocks a wrong header value', async () => {
    const res = await app.request('/x', { method: 'POST', headers: { 'x-requested-with': 'x' } });
    expect(res.status).toBe(403);
  });

  it('blocks a foreign Origin or Referer', async () => {
    const o = await app.request('/x', {
      method: 'POST',
      headers: { ...ok, origin: 'http://evil.example' },
    });
    expect(o.status).toBe(403);
    const r = await app.request('/x', {
      method: 'POST',
      headers: { ...ok, referer: 'http://evil.example/page' },
    });
    expect(r.status).toBe(403);
  });

  it('accepts the header with an allowed or absent Origin', async () => {
    const withOrigin = await app.request('/x', {
      method: 'POST',
      headers: { ...ok, origin: 'http://localhost:5173' },
    });
    expect(withOrigin.status).toBe(200);
    expect((await app.request('/x', { method: 'POST', headers: ok })).status).toBe(200);
  });

  it('lets safe methods through', async () => {
    expect((await app.request('/x')).status).toBe(200);
    expect((await app.request('/x', { headers: { origin: 'http://evil.example' } })).status).toBe(
      200,
    );
  });
});
