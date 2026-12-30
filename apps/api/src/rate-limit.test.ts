import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { perIpRateLimit } from './rate-limit.js';

describe('perIpRateLimit', () => {
  const build = (max: number, windowMs: number, now: () => number) => {
    const app = new Hono();
    app.use('/x', perIpRateLimit(max, windowMs, now));
    app.get('/x', (c) => c.text('ok'));
    return app;
  };
  const get = (app: Hono, ip?: string) =>
    app.request('/x', { headers: ip ? { 'x-forwarded-for': ip } : {} });

  it('bloqueia (429) ao estourar o limite por IP, sem travar outro IP', async () => {
    const app = build(2, 1000, () => 1000);
    expect((await get(app, '1.1.1.1')).status).toBe(200);
    expect((await get(app, '1.1.1.1')).status).toBe(200);
    expect((await get(app, '1.1.1.1')).status).toBe(429); // 3ª do mesmo IP
    expect((await get(app, '2.2.2.2')).status).toBe(200); // outro IP, livre
  });

  it('libera de novo quando a janela desliza', async () => {
    let clock = 1000;
    const app = build(1, 1000, () => clock);
    expect((await get(app, '9.9.9.9')).status).toBe(200);
    expect((await get(app, '9.9.9.9')).status).toBe(429);
    clock = 2001; // passou a janela
    expect((await get(app, '9.9.9.9')).status).toBe(200);
  });

  it('conta pelo último X-Forwarded-For (IP real que o nginx anexa)', async () => {
    const app = build(1, 1000, () => 1000);
    expect((await get(app, '6.6.6.6, 7.7.7.7')).status).toBe(200);
    expect((await get(app, '0.0.0.0, 7.7.7.7')).status).toBe(429); // mesmo IP real 7.7.7.7
  });
});
