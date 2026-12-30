import type { MiddlewareHandler } from 'hono';

/** Teto de chaves (IPs) guardadas, para um flood de IPs distintos não inchar a memória. */
const MAX_KEYS = 50_000;

/**
 * IP real do cliente: atrás do nginx é o último de X-Forwarded-For (ele anexa o do cliente ao fim).
 * shortcut: assume 1 proxy (nginx); atrás de ALB+nginx o último XFF é o ALB, não o cliente, e o
 * limite por-IP degenera em global. Resolver por contagem de hops confiáveis quando houver >1 proxy.
 */
const clientIp = (xff: string | undefined): string => xff?.split(',').pop()?.trim() || 'unknown';

/**
 * Limite de requisições por IP numa janela deslizante, em memória, para rotas anônimas (pré-sessão):
 * barra flood anônimo sem travar todo mundo com um contador global. Devolve 429 ao estourar.
 * shortcut: estado em memória por processo; com múltiplas réplicas o limite não é global (vira ~R×
 * o cap). Ao escalar horizontalmente, migrar para store compartilhado (Redis/Postgres) ou rate limit
 * na borda (WAF no ALB). Ver issue de melhoria de rate limit distribuído.
 */
export function perIpRateLimit(
  max: number,
  windowMs: number,
  now: () => number = Date.now,
): MiddlewareHandler {
  const hits = new Map<string, number[]>();
  return async (c, next) => {
    const key = clientIp(c.req.header('x-forwarded-for'));
    const limit = now() - windowMs;
    const kept = (hits.get(key) ?? []).filter((t) => t > limit);
    if (kept.length >= max) {
      hits.set(key, kept);
      return c.json({ error: 'too_many_requests' }, 429);
    }
    // Map preserva ordem de inserção: ao estourar o teto de chaves, descarta a mais antiga.
    if (!hits.has(key) && hits.size >= MAX_KEYS) {
      const oldest = hits.keys().next().value;
      if (oldest !== undefined) hits.delete(oldest);
    }
    kept.push(now());
    hits.set(key, kept);
    await next();
  };
}
