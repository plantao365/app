-- Parâmetro global do servidor MCP (ADR 0002). Nulo = segue MCP_ENABLED / MCP_WRITE_ENABLED.
alter table system_parameters
  add column mcp_enabled boolean,
  add column mcp_write_enabled boolean;
