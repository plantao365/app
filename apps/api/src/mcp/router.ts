import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthUser } from '../auth/types.js';
import type { Sql } from '../db.js';
import type { Logger } from '../logger.js';
import type { PluginMcpTool } from '../plugins/index.js';
import { loadTokenUser, oauthUrls, SCOPE } from '../oauth/index.js';
import { permissionsOfUser } from '../permissions/index.js';
import { resolveTeamAccess, TEAM_HEADER } from '../teams/index.js';
import { readAppVersion } from '../plugins/core-access.js';
import { READ_TOOLS, type ReadTool } from './tools.js';

/** Executa um GET nas rotas REST como o usuário do token. */
export type InternalGet = (
  path: string,
  user: AuthUser,
  headers: Record<string, string>,
) => Promise<Response>;

/** Dados pessoais que não saem para o provedor de IA. */
const PRIVATE_KEYS = new Set(['email', 'phone', 'badgeNumber', 'userBadgeNumber', 'photo']);
const CONTACT_KEYS = new Set(['email', 'phone']);

export const redact = (value: unknown, contacts = false): unknown => {
  if (Array.isArray(value)) return value.map((item) => redact(item, contacts));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PRIVATE_KEYS.has(key) || (contacts && CONTACT_KEYS.has(key)))
      .map(([key, item]) => [key, redact(item, contacts)]),
  );
};

const teamId = z
  .guid()
  .optional()
  .describe('Equipe (ver list_teams); sem valor, a equipe padrão do usuário');

async function callTool(
  get: InternalGet,
  user: AuthUser,
  tool: ReadTool,
  args: Record<string, unknown>,
) {
  const { teamId: team, ...rest } = args;
  const query = new URLSearchParams();
  let path = tool.path;
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue;
    // `.` e `..` mudariam o caminho despachado.
    if (value === '.' || value === '..') {
      return { content: [{ type: 'text' as const, text: 'Argumento inválido.' }], isError: true };
    }
    if (path.includes(`:${key}`)) path = path.replace(`:${key}`, encodeURIComponent(String(value)));
    else query.set(key, String(value));
  }
  const url = query.size ? `${path}?${query}` : path;
  const res = await get(url, user, team ? { [TEAM_HEADER]: String(team) } : {});
  const body = (await res.json().catch(() => null)) as unknown;
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify(redact(body, tool.sharesContactData)) },
    ],
    isError: !res.ok,
  };
}

const toReadTool = ({ permission, path, ...tool }: PluginMcpTool): ReadTool => ({
  ...tool,
  path,
  permissions: [permission],
  input: Object.fromEntries(
    [...path.matchAll(/:([A-Za-z0-9_-]+)/g)].map((match) => [
      match[1]!,
      z.string().min(1).max(200),
    ]),
  ),
});

export function createMcpRouter({
  db,
  logger,
  publicUrl,
  allowedOrigins,
  internalGet,
  pluginTools = () => Promise.resolve([]),
}: {
  db: Sql;
  logger: Logger;
  publicUrl: string;
  /** Origens de navegador aceitas; requisição sem `Origin` (cliente de servidor) passa. */
  allowedOrigins: string[];
  internalGet: InternalGet;
  /** Ferramentas dos plugins ativos; relido a cada requisição (habilitar e desabilitar). */
  pluginTools?: () => Promise<PluginMcpTool[]>;
}): Hono {
  const { issuer, resource } = oauthUrls(publicUrl);
  const version = readAppVersion();
  const allowed = new Set([issuer, ...allowedOrigins]);
  const challenge = `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;
  const router = new Hono();

  router.all('/mcp', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const origin = c.req.header('origin');
    if (origin !== undefined && !allowed.has(origin)) return c.json({ error: 'forbidden' }, 403);

    const token = /^Bearer (.+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    const user = token ? await loadTokenUser(db, token, resource) : null;
    if (!user) {
      c.header('WWW-Authenticate', challenge);
      return c.json({ error: 'invalid_token' }, 401);
    }

    // Vínculos e, para quem não tem nenhum, o papel padrão da equipe ativa.
    const granted = new Set([
      ...(await permissionsOfUser(db, user.id)),
      ...(await resolveTeamAccess(db, user)).permissions,
    ]);
    const fromPlugins = (await pluginTools()).map(toReadTool);
    const handler = createMcpHandler(
      () => {
        const server = new McpServer({ name: 'plantao365', version });
        for (const tool of [...READ_TOOLS, ...fromPlugins]) {
          if (!tool.permissions.some((p) => granted.has(p))) continue;
          server.registerTool(
            tool.name,
            {
              description: tool.description,
              inputSchema: z.object({ ...tool.input, teamId }),
              annotations: { readOnlyHint: true },
            },
            async (args: Record<string, unknown>) => {
              logger.info({ userId: user.id, tool: tool.name }, 'mcp tool call');
              return callTool(internalGet, user, tool, args);
            },
          );
        }
        return server;
      },
      { onerror: (err) => logger.warn({ err: err.message }, 'mcp') },
    );
    return handler.fetch(c.req.raw);
  });

  return router;
}
