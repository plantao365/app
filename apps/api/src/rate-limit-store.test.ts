import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from './logger.js';
import {
  createMemoryRateLimitStore,
  createPgRateLimitStore,
  type RateLimitStore,
} from './rate-limit-store.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from './test-utils.js';

const silent = createLogger({ level: 'silent' });

describe('createMemoryRateLimitStore', () => {
  it('conta hits na janela, por bucket e key separados', async () => {
    const s = createMemoryRateLimitStore();
    await s.add('a', '1.1.1.1', 1000);
    await s.add('a', '1.1.1.1', 1000);
    expect(await s.count('a', '1.1.1.1', 1000, 1000)).toBe(2);
    expect(await s.count('a', '2.2.2.2', 1000, 1000)).toBe(0); // outra key
    expect(await s.count('b', '1.1.1.1', 1000, 1000)).toBe(0); // outro bucket
  });

  it('expira hits fora da janela', async () => {
    const s = createMemoryRateLimitStore();
    await s.add('a', 'k', 1000);
    expect(await s.count('a', 'k', 1000, 1500)).toBe(1);
    expect(await s.count('a', 'k', 1000, 2001)).toBe(0); // janela passou
  });

  it('clear zera a key', async () => {
    const s = createMemoryRateLimitStore();
    await s.add('a', 'k', 1000);
    await s.clear('a', 'k');
    expect(await s.count('a', 'k', 1000, 1000)).toBe(0);
  });

  it('evita inchar: descarta a key mais antiga ao estourar o teto', async () => {
    const s = createMemoryRateLimitStore(2);
    await s.add('a', 'k1', 1000);
    await s.add('a', 'k2', 1000);
    await s.add('a', 'k3', 1000); // estoura o teto 2: descarta k1
    expect(await s.count('a', 'k1', 10_000, 1000)).toBe(0);
    expect(await s.count('a', 'k3', 10_000, 1000)).toBe(1);
  });
});

describe.skipIf(!TEST_DATABASE_URL)('createPgRateLimitStore', () => {
  let t: TestDb;
  let store: RateLimitStore;

  beforeAll(async () => {
    t = await createTestDb();
    store = createPgRateLimitStore(t.sql, silent);
  });
  afterAll(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.sql`delete from rate_limit_hits`;
  });

  it('conta hits na janela e expira os vencidos', async () => {
    await store.add('login', '1.1.1.1', 1000);
    await store.add('login', '1.1.1.1', 1200);
    expect(await store.count('login', '1.1.1.1', 1000, 1500)).toBe(2);
    expect(await store.count('login', '1.1.1.1', 1000, 2201)).toBe(0); // ambos fora da janela
  });

  it('separa por bucket e key; clear zera', async () => {
    await store.add('login', '1.1.1.1', 1000);
    await store.add('register', '1.1.1.1', 1000);
    expect(await store.count('login', '1.1.1.1', 10_000, 1000)).toBe(1);
    expect(await store.count('register', '2.2.2.2', 10_000, 1000)).toBe(0);
    await store.clear('login', '1.1.1.1');
    expect(await store.count('login', '1.1.1.1', 10_000, 1000)).toBe(0);
    expect(await store.count('register', '1.1.1.1', 10_000, 1000)).toBe(1);
  });

  it('é compartilhado: duas instâncias (réplicas) veem o mesmo contador', async () => {
    const a = createPgRateLimitStore(t.sql, silent);
    const b = createPgRateLimitStore(t.sql, silent);
    await a.add('login', '9.9.9.9', 1000);
    await b.add('login', '9.9.9.9', 1000);
    expect(await a.count('login', '9.9.9.9', 10_000, 1000)).toBe(2);
    expect(await b.count('login', '9.9.9.9', 10_000, 1000)).toBe(2);
  });
});
