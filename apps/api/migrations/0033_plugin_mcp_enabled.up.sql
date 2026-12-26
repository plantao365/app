-- Administrador escolhe se as ferramentas MCP do plugin ficam disponíveis (ADR 0002).
alter table plugins add column mcp_enabled boolean not null default true;
