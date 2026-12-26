-- Ferramentas MCP que o administrador desligou, pelo nome completo (`<plugin>_<ferramenta>`).
alter table plugins add column mcp_disabled_tools text[] not null default '{}';
