-- Parâmetro global do servidor MCP (ADR 0002): desligado até o administrador ligar.
alter table system_parameters
  add column mcp_enabled boolean not null default false,
  add column mcp_write_enabled boolean not null default false;
