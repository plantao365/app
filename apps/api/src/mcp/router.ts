import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import type { AuthUser } from '../auth/types.js';
import type { Sql } from '../db.js';
import type { Logger } from '../logger.js';
import { requireMcp, type McpStatus } from '../parameters/index.js';
import { pathParams, type PluginMcpTool } from '../plugins/index.js';
import { loadTokenUser, oauthUrls, supportedScopes, WRITE_SCOPE } from '../oauth/index.js';
import { permissionsOfUser } from '../permissions/index.js';
import { IMPACT_CONFIRM_PARAM, IMPACT_CONFIRMATION_ERROR } from '../schedule-impact/index.js';
import { resolveTeamAccess, TEAM_HEADER } from '../teams/index.js';
import { readAppVersion } from '../plugins/core-access.js';
import { READ_TOOLS, WRITE_TOOLS, type McpTool } from './tools.js';

/** Chama uma rota REST como o usuário do token. */
export type InternalRequest = (
  method: string,
  path: string,
  user: AuthUser,
  headers: Record<string, string>,
  body?: unknown,
) => Promise<Response>;

/** Dados pessoais que não saem para o provedor de IA. */
const PRIVATE_KEYS = new Set(['email', 'phone', 'badgeNumber', 'userBadgeNumber', 'photo']);
const CONTACT_KEYS = new Set(['email', 'phone']);
/** Texto livre que pode conter dado sensível (p.ex. saúde, LGPD): sai omitido, nunca o conteúdo. */
const FREE_TEXT_KEYS = new Set(['note', 'reason']);
const OMITTED = '[texto omitido]';

export const redact = (value: unknown, contacts = false): unknown => {
  if (Array.isArray(value)) return value.map((item) => redact(item, contacts));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PRIVATE_KEYS.has(key) || (contacts && CONTACT_KEYS.has(key)))
      .map(([key, item]) =>
        FREE_TEXT_KEYS.has(key) && typeof item === 'string' && item !== ''
          ? [key, OMITTED]
          : [key, redact(item, contacts)],
      ),
  );
};

const teamId = z
  .guid()
  .optional()
  .describe('Equipe (ver list_teams); sem valor, a equipe padrão do usuário');

/**
 * Acrescentados a toda ferramenta de alteração. Quem preenche é a IA: evitam engano, não provam que
 * a pessoa confirmou (ADR 0002).
 */
const confirmation = {
  confirm: z
    .boolean()
    .optional()
    .describe(
      'Envie true só depois de mostrar à pessoa o que vai mudar, perguntar se pode seguir e ela dizer que sim.',
    ),
  confirmImpact: z
    .boolean()
    .optional()
    .describe(
      'Envie true só se a chamada anterior avisou que a alteração atinge escala publicada e a pessoa aceitou.',
    ),
};

const reply = (text: string, isError = false) => ({
  content: [{ type: 'text' as const, text }],
  isError,
});

interface ImpactBody {
  error?: unknown;
  message?: unknown;
  scheduleImpact?: { dates?: unknown };
}

async function callTool(
  send: InternalRequest,
  user: AuthUser,
  tool: McpTool,
  args: Record<string, unknown>,
) {
  const { teamId: team, confirm, confirmImpact, ...rest } = args;
  if (tool.method && confirm !== true) {
    return reply(
      'Nada foi alterado. Mostre à pessoa o que vai mudar e pergunte se pode seguir. Se ela disser que sim, repita com confirm: true.',
      true,
    );
  }
  const inPath = pathParams(tool.path);
  // `.` e `..` mudariam o caminho despachado.
  if (inPath.some((key) => rest[key] === '.' || rest[key] === '..')) {
    return reply('Argumento inválido.', true);
  }
  const path = tool.path
    .split('/')
    .map((s) => (s.startsWith(':') ? encodeURIComponent(String(rest[s.slice(1)])) : s))
    .join('/');
  const params = Object.fromEntries(
    Object.entries(rest).filter(([key, value]) => value !== undefined && !inPath.includes(key)),
  );
  const query = new URLSearchParams();
  if (!tool.method) {
    for (const [key, value] of Object.entries(params)) query.set(key, String(value));
  } else if (confirmImpact === true) {
    query.set(IMPACT_CONFIRM_PARAM, 'true');
  }
  const res = await send(
    tool.method ?? 'GET',
    query.size ? `${path}?${query}` : path,
    user,
    team ? { [TEAM_HEADER]: String(team) } : {},
    tool.method && params,
  );
  if (res.status === 204) return reply('Alteração aplicada.');
  const body = (await res.json().catch(() => null)) as unknown;
  const impact = body as ImpactBody | null;
  if (impact?.error === IMPACT_CONFIRMATION_ERROR) {
    const dates = Array.isArray(impact.scheduleImpact?.dates) ? impact.scheduleImpact.dates : [];
    return reply(
      `Nada foi alterado. ${String(impact.message)} Datas: ${dates.join(', ')}. Mostre isso à pessoa e, se ela aceitar, repita com confirm: true e confirmImpact: true.`,
      true,
    );
  }
  return reply(JSON.stringify(redact(body, tool.sharesContactData)), !res.ok);
}

const INPUT_TYPES = {
  string: z.string(),
  integer: z.number().int(),
  boolean: z.boolean(),
  date: z.iso.date(),
};

const toMcpTool = ({ permission, input = [], ...tool }: PluginMcpTool): McpTool => ({
  ...tool,
  permissions: [permission],
  input: Object.fromEntries([
    ...pathParams(tool.path).map((name) => [name, z.string().min(1).max(200)] as const),
    ...input.map(({ name, type, required, description }) => {
      const field = required ? INPUT_TYPES[type] : INPUT_TYPES[type].optional();
      return [name, field.describe(description)] as const;
    }),
  ]),
});

export function createMcpRouter({
  db,
  logger,
  publicUrl,
  allowedOrigins,
  status,
  send,
  pluginTools = () => Promise.resolve([]),
}: {
  db: Sql;
  logger: Logger;
  publicUrl: string;
  /** Origens de navegador aceitas; requisição sem `Origin` (cliente de servidor) passa. */
  allowedOrigins: string[];
  /** Sem `writeEnabled`, nem o token com escopo de escrita altera. */
  status: McpStatus;
  send: InternalRequest;
  /** Ferramentas dos plugins ativos; relido a cada requisição (habilitar e desabilitar). */
  pluginTools?: () => Promise<PluginMcpTool[]>;
}): Hono {
  const { issuer, resource } = oauthUrls(publicUrl);
  const version = readAppVersion();
  const allowed = new Set([issuer, ...allowedOrigins]);
  const challenge = (writeEnabled: boolean) =>
    `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp", scope="${supportedScopes(writeEnabled).join(' ')}"`;
  const router = new Hono();

  router.all('/mcp', requireMcp(status), bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const { writeEnabled } = await status();
    const origin = c.req.header('origin');
    if (origin !== undefined && !allowed.has(origin)) return c.json({ error: 'forbidden' }, 403);

    const token = /^Bearer (.+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    const access = token ? await loadTokenUser(db, token, resource) : null;
    if (!access) {
      c.header('WWW-Authenticate', challenge(writeEnabled));
      return c.json({ error: 'invalid_token' }, 401);
    }
    const { user, scopes, clientName } = access;

    // Vínculos e, para quem não tem nenhum, o papel padrão da equipe ativa.
    const granted = new Set([
      ...(await permissionsOfUser(db, user.id)),
      ...(await resolveTeamAccess(db, user)).permissions,
    ]);
    const canWrite = writeEnabled && scopes.includes(WRITE_SCOPE);
    const tools = [...READ_TOOLS, ...WRITE_TOOLS, ...(await pluginTools()).map(toMcpTool)].filter(
      (tool) => canWrite || !tool.method,
    );
    const handler = createMcpHandler(
      () => {
        const server = new McpServer({ name: 'plantao365', version });
        for (const tool of tools) {
          if (!tool.permissions.some((p) => granted.has(p))) continue;
          server.registerTool(
            tool.name,
            {
              description: tool.description,
              inputSchema: z.object({ ...tool.input, ...(tool.method && confirmation), teamId }),
              annotations: tool.method
                ? { readOnlyHint: false, destructiveHint: tool.method === 'DELETE' }
                : { readOnlyHint: true },
            },
            async (args: Record<string, unknown>) => {
              logger.info({ userId: user.id, tool: tool.name }, 'mcp tool call');
              const result = await callTool(send, user, tool, args);
              if (tool.method && args.confirm === true) {
                // Fora da transação da rota: a alteração já valeu, a falha aqui não pode virar erro.
                await recordAudit(db, {
                  actorId: user.id,
                  action: 'mcp.tool_call',
                  entityType: 'mcp_tool',
                  entityId: tool.name,
                  after: { client: clientName, ok: !result.isError },
                }).catch((err: unknown) =>
                  logger.error({ err, tool: tool.name }, 'mcp tool call audit failed'),
                );
              }
              return result;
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
