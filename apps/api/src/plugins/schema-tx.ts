import type { Sql } from '../db.js';

/**
 * Plano preparado do postgres.js que ficou velho porque uma migração mudou a tabela
 * (`select *` após `ALTER TABLE ... ADD COLUMN`). Fora de transação o driver refaz sozinho; dentro
 * de `sql.begin` não, e a primeira chamada de cada conexão do pool falha.
 */
export const isStalePlanError = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  (err as { code?: unknown }).code === '0A000' &&
  /cached plan must not change result type/i.test(String((err as { message?: unknown }).message));

/**
 * Transação com `search_path` no schema do plugin. Repete uma vez se o plano preparado ficou
 * velho: a transação foi desfeita, e o novo `parse` já enxerga o schema migrado.
 */
export async function runInPluginSchema<T>(
  sql: Sql,
  schema: string,
  fn: (tx: Sql) => Promise<T>,
): Promise<T> {
  const attempt = () =>
    sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      await tx`select set_config('search_path', ${`"${schema}", public`}, true)`;
      return fn(tx);
    }) as Promise<T>;
  try {
    return await attempt();
  } catch (err) {
    if (!isStalePlanError(err)) throw err;
    return attempt();
  }
}
