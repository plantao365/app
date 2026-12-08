import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import { isStalePlanError, runInPluginSchema } from './schema-tx.js';

describe('isStalePlanError', () => {
  it('reconhece só o erro de plano preparado velho', () => {
    const stale = Object.assign(new Error('cached plan must not change result type'), {
      code: '0A000',
    });
    expect(isStalePlanError(stale)).toBe(true);
    expect(isStalePlanError(Object.assign(new Error('outro'), { code: '0A000' }))).toBe(false);
    expect(isStalePlanError(new Error('cached plan must not change result type'))).toBe(false);
    expect(isStalePlanError(null)).toBe(false);
  });
});

describe.skipIf(!TEST_DATABASE_URL)('runInPluginSchema', () => {
  let t: TestDb;
  let sql: Sql;

  beforeAll(async () => {
    t = await createTestDb({ migrate: false });
    sql = t.sql;
  });
  afterAll(async () => {
    await t.drop();
  });

  it('lê a tabela migrada na primeira chamada após ALTER TABLE', async () => {
    await sql.unsafe(
      'create schema plugin_demo; create table plugin_demo.cfg (id int primary key)',
    );
    const read = (tx: Sql) => tx`select * from cfg`;
    for (let i = 0; i < 6; i += 1) await runInPluginSchema(sql, 'plugin_demo', read);

    await sql.unsafe('alter table plugin_demo.cfg add column extra text');

    // Cada conexão do pool tem o plano velho: todas precisam passar na primeira chamada.
    const rows = await Promise.all(
      Array.from({ length: 6 }, () => runInPluginSchema(sql, 'plugin_demo', read)),
    );
    for (const r of rows) expect(r.columns.map((c) => c.name)).toEqual(['id', 'extra']);
  });

  it('não repete erros que não são de plano velho', async () => {
    let calls = 0;
    await expect(
      runInPluginSchema(sql, 'plugin_demo', async () => {
        calls += 1;
        throw new Error('falha de regra');
      }),
    ).rejects.toThrow('falha de regra');
    expect(calls).toBe(1);
  });
});
