import type { MiddlewareHandler } from 'hono';
import type { Sql } from '../db.js';

export interface McpSettings {
  enabled: boolean;
  /** Só tem efeito com `enabled`. */
  writeEnabled: boolean;
}

/** Valor atual, relido do banco: a troca na tela vale na hora em todas as réplicas. */
export type McpStatus = () => Promise<McpSettings>;

/** Parâmetro global do MCP; desligado até o administrador ligar. */
export async function getMcpSettings(sql: Sql): Promise<McpSettings> {
  const [row] = await sql<McpSettings[]>`
    select mcp_enabled as enabled, mcp_write_enabled as "writeEnabled"
    from system_parameters where id`;
  return { enabled: row?.enabled ?? false, writeEnabled: row?.writeEnabled ?? false };
}

export async function saveMcpSettings(sql: Sql, next: McpSettings): Promise<void> {
  await sql`
    insert into system_parameters (id, mcp_enabled, mcp_write_enabled)
    values (true, ${next.enabled}, ${next.writeEnabled})
    on conflict (id) do update set mcp_enabled = excluded.mcp_enabled,
      mcp_write_enabled = excluded.mcp_write_enabled, updated_at = now()`;
}

/** Com o MCP desligado, a rota responde como se não existisse. */
export const requireMcp =
  (status: McpStatus): MiddlewareHandler =>
  async (c, next) => {
    if (!(await status()).enabled) return c.json({ error: 'not_found' }, 404);
    await next();
  };
