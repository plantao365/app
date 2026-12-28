-- Ferramentas MCP de alteração que o administrador ligou, pelo nome completo (`<plugin>_<ferramenta>`).
-- Guarda as ligadas, e não as desligadas: toda ferramenta de alteração nasce desligada.
alter table plugins add column mcp_write_tools text[] not null default '{}';
