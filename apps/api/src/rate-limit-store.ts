import type { Sql } from './db.js';
import type { Logger } from './logger.js';

/**
 * Estado dos limitadores por janela deslizante, namespaced por `bucket` (ex.: 'oauth_register',
 * 'auth_login', 'master_login') para vários limitadores dividirem o mesmo store sem colidir.
 * `now` é o instante em ms (Date.now), injetável nos testes.
 */
export interface RateLimitStore {
  /** Nº de hits de (bucket, key) dentro da janela até agora. */
  count(bucket: string, key: string, windowMs: number, now: number): Promise<number>;
  /** Registra um hit de (bucket, key) agora. */
  add(bucket: string, key: string, now: number): Promise<void>;
  /** Zera os hits de (bucket, key). */
  clear(bucket: string, key: string): Promise<void>;
}

/** Teto de chaves guardadas, para um flood de chaves distintas não inchar a memória. */
const DEFAULT_MAX_KEYS = 50_000;

/**
 * Store em memória por processo — padrão em dev/teste. NÃO compartilha entre réplicas: em produção
 * com múltiplas instâncias use `createPgRateLimitStore`, senão o limite vira ~R× o configurado.
 */
export function createMemoryRateLimitStore(maxKeys = DEFAULT_MAX_KEYS): RateLimitStore {
  const hits = new Map<string, number[]>();
  const id = (bucket: string, key: string) => `${bucket}\u0000${key}`;
  return {
    async count(bucket, key, windowMs, now) {
      const k = id(bucket, key);
      const limit = now - windowMs;
      const kept = (hits.get(k) ?? []).filter((t) => t > limit);
      if (kept.length) hits.set(k, kept);
      else hits.delete(k);
      return kept.length;
    },
    async add(bucket, key, now) {
      const k = id(bucket, key);
      // Map preserva ordem de inserção: ao estourar o teto de chaves, descarta a mais antiga.
      if (!hits.has(k) && hits.size >= maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      const arr = hits.get(k) ?? [];
      arr.push(now);
      hits.set(k, arr);
    },
    async clear(bucket, key) {
      hits.delete(id(bucket, key));
    },
  };
}

/** Maior janela usada pelos limitadores (1h); além disso a linha é lixo e pode ser podada. */
const MAX_WINDOW_MS = 60 * 60_000;
/** Probabilidade de uma poda global oportunista por `add`, para não acumular lixo sem job dedicado. */
const SWEEP_PROB = 0.02;

/**
 * Store compartilhado em Postgres (tabela `rate_limit_hits`), para o limite valer entre todas as
 * réplicas. Fail-open: se o banco falhar, libera (count→0, add/clear→noop) e loga — o limitador é
 * defesa em profundidade e não deve derrubar login/registro por indisponibilidade do banco.
 */
export function createPgRateLimitStore(db: Sql, logger: Logger): RateLimitStore {
  return {
    async count(bucket, key, windowMs, now) {
      try {
        const [row] = await db<{ n: number }[]>`
          select count(*)::int as n from rate_limit_hits
          where bucket = ${bucket} and client_ip = ${key} and hit_at > ${new Date(now - windowMs)}`;
        return row?.n ?? 0;
      } catch (err) {
        logger.warn({ err }, 'rate limit store: count falhou, liberando (fail-open)');
        return 0;
      }
    },
    async add(bucket, key, now) {
      try {
        await db`insert into rate_limit_hits (bucket, client_ip, hit_at)
          values (${bucket}, ${key}, ${new Date(now)})`;
        if (Math.random() < SWEEP_PROB) {
          await db`delete from rate_limit_hits where hit_at <= ${new Date(now - MAX_WINDOW_MS)}`;
        }
      } catch (err) {
        logger.warn({ err }, 'rate limit store: add falhou, ignorando (fail-open)');
      }
    },
    async clear(bucket, key) {
      try {
        await db`delete from rate_limit_hits where bucket = ${bucket} and client_ip = ${key}`;
      } catch (err) {
        logger.warn({ err }, 'rate limit store: clear falhou');
      }
    },
  };
}
