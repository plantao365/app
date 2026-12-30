import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { clientIp, perIpRateLimit, type PerIpRateLimitOptions } from './rate-limit.js';
import { createMemoryRateLimitStore } from './rate-limit-store.js';

describe('clientIp', () => {
  it('pega o último XFF com 1 proxy (padrão)', () => {
    expect(clientIp('1.1.1.1')).toBe('1.1.1.1');
    expect(clientIp('9.9.9.9, 10.0.0.1')).toBe('10.0.0.1');
  });

  it('pega o penúltimo com 2 hops (ex.: ALB+nginx), o IP real do cliente', () => {
    // cliente, alb -> nginx anexa o alb ao fim; com 2 proxies o cliente é o antepenúltimo lido
    expect(clientIp('1.2.3.4, 10.0.0.1', 2)).toBe('1.2.3.4');
    expect(clientIp('1.2.3.4, 10.0.0.1, 10.0.0.2', 2)).toBe('10.0.0.1');
  });

  it('cai no mais à esquerda quando faltam hops (fail-safe, nunca um proxy)', () => {
    expect(clientIp('1.2.3.4', 2)).toBe('1.2.3.4');
    expect(clientIp('1.2.3.4, 10.0.0.1', 3)).toBe('1.2.3.4');
  });

  it('normaliza espaços e vazios; sem XFF vira unknown', () => {
    expect(clientIp('  1.1.1.1 ,  2.2.2.2  ')).toBe('2.2.2.2');
    expect(clientIp('1.1.1.1, , ')).toBe('1.1.1.1');
    expect(clientIp(undefined)).toBe('unknown');
    expect(clientIp('')).toBe('unknown');
  });

  it('funciona com IPv6', () => {
    expect(clientIp('2001:db8::1, 10.0.0.1', 2)).toBe('2001:db8::1');
  });
});

describe('perIpRateLimit', () => {
  const build = (max: number, windowMs: number, opts?: PerIpRateLimitOptions) => {
    const app = new Hono();
    app.use('/x', perIpRateLimit(max, windowMs, opts));
    app.get('/x', (c) => c.text('ok'));
    return app;
  };
  const get = (app: Hono, ip?: string) =>
    app.request('/x', { headers: ip ? { 'x-forwarded-for': ip } : {} });

  it('bloqueia (429) ao estourar o limite por IP, sem travar outro IP', async () => {
    const app = build(2, 1000, { now: () => 1000 });
    expect((await get(app, '1.1.1.1')).status).toBe(200);
    expect((await get(app, '1.1.1.1')).status).toBe(200);
    expect((await get(app, '1.1.1.1')).status).toBe(429); // 3ª do mesmo IP
    expect((await get(app, '2.2.2.2')).status).toBe(200); // outro IP, livre
  });

  it('libera de novo quando a janela desliza', async () => {
    let clock = 1000;
    const app = build(1, 1000, { now: () => clock });
    expect((await get(app, '9.9.9.9')).status).toBe(200);
    expect((await get(app, '9.9.9.9')).status).toBe(429);
    clock = 2001; // passou a janela
    expect((await get(app, '9.9.9.9')).status).toBe(200);
  });

  it('resolve o IP por hops confiáveis (atrás de 2 proxies)', async () => {
    const app = build(1, 1000, { now: () => 1000, trustedProxyHops: 2 });
    // mesmo cliente (1.2.3.4), proxies finais diferentes: cai no mesmo bucket
    expect((await get(app, '1.2.3.4, 10.0.0.1')).status).toBe(200);
    expect((await get(app, '1.2.3.4, 10.0.0.2')).status).toBe(429);
  });

  it('com store compartilhado, o limite vale entre instâncias (prova o fix de réplicas)', async () => {
    const store = createMemoryRateLimitStore();
    const opts = { now: () => 1000, store, bucket: 'shared' };
    const a = build(1, 1000, opts); // réplica A
    const b = build(1, 1000, opts); // réplica B
    expect((await get(a, '5.5.5.5')).status).toBe(200); // consome o único na A
    expect((await get(b, '5.5.5.5')).status).toBe(429); // B vê o estado compartilhado
  });
});
