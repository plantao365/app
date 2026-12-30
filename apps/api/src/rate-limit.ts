import type { MiddlewareHandler } from 'hono';
import { createMemoryRateLimitStore, type RateLimitStore } from './rate-limit-store.js';

/**
 * IP real do cliente a partir do X-Forwarded-For, contando `trustedProxyHops` proxies confiáveis à
 * frente da API (cada um anexa um IP ao fim do XFF): 1 pega o último (só o nginx), 2 pega o
 * penúltimo (ex.: ALB+nginx), e assim por diante. Se o XFF for mais curto que o esperado, cai no
 * mais à esquerda (fail-safe) — nunca devolve o IP de um proxy. Sem XFF, 'unknown'.
 */
export function clientIp(xff: string | undefined, trustedProxyHops = 1): string {
  const parts =
    xff
      ?.split(',')
      .map((p) => p.trim())
      .filter(Boolean) ?? [];
  if (parts.length === 0) return 'unknown';
  return parts[parts.length - trustedProxyHops] ?? parts[0]!;
}

export interface PerIpRateLimitOptions {
  now?: () => number;
  /** Store do estado; padrão: memória por processo (só dev/teste, não compartilha entre réplicas). */
  store?: RateLimitStore;
  /** Namespacing do store entre limitadores distintos. */
  bucket?: string;
  /** Proxies confiáveis na cadeia, para resolver o IP real do cliente (ver `clientIp`). */
  trustedProxyHops?: number;
}

/**
 * Limite de requisições por IP numa janela deslizante, para rotas anônimas (pré-sessão): barra
 * flood anônimo sem travar todo mundo com um contador global. Devolve 429 ao estourar. O estado
 * vive no `store` injetado — compartilhado entre réplicas em produção (Postgres); o padrão é
 * memória por processo, usado só em dev/teste.
 */
export function perIpRateLimit(
  max: number,
  windowMs: number,
  {
    now = Date.now,
    store = createMemoryRateLimitStore(),
    bucket = 'default',
    trustedProxyHops = 1,
  }: PerIpRateLimitOptions = {},
): MiddlewareHandler {
  return async (c, next) => {
    const key = clientIp(c.req.header('x-forwarded-for'), trustedProxyHops);
    if ((await store.count(bucket, key, windowMs, now())) >= max) {
      return c.json({ error: 'too_many_requests' }, 429);
    }
    await store.add(bucket, key, now());
    await next();
  };
}
