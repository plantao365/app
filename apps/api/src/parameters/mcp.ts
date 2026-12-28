import type { MiddlewareHandler } from 'hono';
import type { Sql } from '../db.js';

export interface McpSettings {
  enabled: boolean;
  /** Só tem efeito com `enabled`. */
  writeEnabled: boolean;
}

/** Valor atual, relido do banco: a troca na tela vale na hora em todas as réplicas. */
export type McpStatus = () => Promise<McpSettings>;

/** Parâmetro global do MCP; o que nunca foi salvo na tela segue o ambiente (`defaults`). */
export async function getMcpSettings(sql: Sql, defaults: McpSettings): Promise<McpSettings> {
  const [row] = await sql<{ enabled: boolean | null; writeEnabled: boolean | null }[]>`
    select mcp_enabled as enabled, mcp_write_enabled as "writeEnabled"
    from system_parameters where id`;
  return {
    enabled: row?.enabled ?? defaults.enabled,
    writeEnabled: row?.writeEnabled ?? defaults.writeEnabled,
  };
}

export async function saveMcpSettings(sql: Sql, next: Partial<McpSettings>): Promise<void> {
  await sql`
    insert into system_parameters (id, mcp_enabled, mcp_write_enabled)
    values (true, ${next.enabled ?? null}, ${next.writeEnabled ?? null})
    on conflict (id) do update set
      mcp_enabled = coalesce(excluded.mcp_enabled, system_parameters.mcp_enabled),
      mcp_write_enabled = coalesce(excluded.mcp_write_enabled, system_parameters.mcp_write_enabled),
      updated_at = now()`;
}

/** Com o MCP desligado, a rota responde como se não existisse. */
export const requireMcp =
  (status: McpStatus): MiddlewareHandler =>
  async (c, next) => {
    if (!(await status()).enabled) return c.json({ error: 'not_found' }, 404);
    await next();
  };
