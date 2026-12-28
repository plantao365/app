import { createHash } from 'node:crypto';
import { recordAudit } from '../audit/index.js';
import { hashToken, newToken } from '../auth/sessions.js';
import type { AuthUser } from '../auth/types.js';
import type { Sql } from '../db.js';

const READ_SCOPE = 'plantao:read';
export const WRITE_SCOPE = 'plantao:write';

/** Escopos que a instalação oferece; escrita só com as alterações via MCP permitidas. */
export const supportedScopes = (writeEnabled: boolean): string[] =>
  writeEnabled ? [READ_SCOPE, WRITE_SCOPE] : [READ_SCOPE];

/** Leitura vem sempre; escopo desconhecido é ignorado e a resposta do token diz o que valeu. */
export const requestedScopes = (scope: string | undefined, writeEnabled: boolean): string[] => {
  const asked = (scope ?? '').split(' ');
  return supportedScopes(writeEnabled).filter((s) => s === READ_SCOPE || asked.includes(s));
};

export const ACCESS_TTL_SECONDS = 3600;
const REFRESH_TTL_SECONDS = 30 * 24 * 3600;
const REQUEST_TTL_SECONDS = 600;
const CODE_TTL_SECONDS = 60;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** `https`, ou `http` só em loopback; sem fragmento. */
export function isAllowedRedirectUri(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.hash || url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
}

/** Comparação exata; em loopback a porta é livre (RFC 8252 §7.3). */
export function matchesRedirectUri(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  if (!isAllowedRedirectUri(requested)) return false;
  const want = new URL(requested);
  if (!LOOPBACK.has(want.hostname)) return false;
  want.port = '';
  return registered.some((uri) => {
    const have = new URL(uri);
    have.port = '';
    return have.href === want.href;
  });
}

export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
}

export async function registerClient(
  db: Sql,
  input: { name: string; redirectUris: string[] },
): Promise<OAuthClient> {
  const id = newToken();
  // Registro que nunca virou concessão em um dia é descartado (a rota é anônima).
  await db`delete from oauth_clients c
    where c.created_at < now() - interval '1 day'
      and not exists (select 1 from oauth_grants g where g.client_id = c.id)`;
  await db`insert into oauth_clients (id, name, redirect_uris)
    values (${id}, ${input.name}, ${input.redirectUris})`;
  return { id, ...input };
}

export async function getClient(db: Sql, id: string): Promise<OAuthClient | null> {
  const [row] = await db<OAuthClient[]>`
    select id, name, redirect_uris as "redirectUris" from oauth_clients where id = ${id}`;
  return row ?? null;
}

export async function createRequest(
  db: Sql,
  input: {
    clientId: string;
    redirectUri: string;
    state: string | null;
    codeChallenge: string;
    resource: string;
    scopes: string[];
  },
): Promise<string> {
  const id = newToken();
  await db`delete from oauth_requests where expires_at <= now()`;
  await db`insert into oauth_requests
      (id, client_id, redirect_uri, state, code_challenge, resource, scopes, expires_at)
    values (${id}, ${input.clientId}, ${input.redirectUri}, ${input.state},
      ${input.codeChallenge}, ${input.resource}, ${input.scopes},
      now() + ${REQUEST_TTL_SECONDS}::int * interval '1 second')`;
  return id;
}

export async function getPendingRequest(
  db: Sql,
  id: string,
): Promise<{ clientName: string; redirectUri: string; scopes: string[] } | null> {
  const [row] = await db<{ clientName: string; redirectUri: string; scopes: string[] }[]>`
    select c.name as "clientName", r.redirect_uri as "redirectUri", r.scopes
    from oauth_requests r join oauth_clients c on c.id = r.client_id
    where r.id = ${id} and r.code_hash is null and r.expires_at > now()`;
  return row ?? null;
}

/** Aprova ou nega o pedido e devolve a URL de retorno ao cliente; `null` se expirou. */
export async function decideRequest(
  db: Sql,
  input: {
    id: string;
    userId: string;
    approve: boolean;
    /** A pessoa marcou que o assistente pode alterar dados. */
    allowWrite: boolean;
    issuer: string;
  },
): Promise<string | null> {
  const code = newToken();
  // Conta de serviço (token de API) não concede acesso: a concessão sobreviveria à revogação.
  const [person] = await db`select 1 from users where id = ${input.userId} and not is_service`;
  if (!person) return null;
  const [row] = input.approve
    ? await db<{ redirectUri: string; state: string | null }[]>`
        update oauth_requests set user_id = ${input.userId}, code_hash = ${hashToken(code)},
          scopes = case when ${input.allowWrite} then scopes
            else array_remove(scopes, ${WRITE_SCOPE}) end,
          expires_at = now() + ${CODE_TTL_SECONDS}::int * interval '1 second'
        where id = ${input.id} and code_hash is null and expires_at > now()
        returning redirect_uri as "redirectUri", state`
    : await db<{ redirectUri: string; state: string | null }[]>`
        delete from oauth_requests
        where id = ${input.id} and code_hash is null and expires_at > now()
        returning redirect_uri as "redirectUri", state`;
  if (!row) return null;
  const url = new URL(row.redirectUri);
  if (input.approve) url.searchParams.set('code', code);
  else url.searchParams.set('error', 'access_denied');
  if (row.state !== null) url.searchParams.set('state', row.state);
  url.searchParams.set('iss', input.issuer);
  return url.href;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  scope: string;
}

async function issueTokens(db: Sql, grantId: string, scopes: string[]): Promise<TokenPair> {
  const accessToken = newToken();
  const refreshToken = newToken();
  await db`insert into oauth_tokens (hash, grant_id, kind, expires_at) values
    (${hashToken(accessToken)}, ${grantId}, 'access',
      now() + ${ACCESS_TTL_SECONDS}::int * interval '1 second'),
    (${hashToken(refreshToken)}, ${grantId}, 'refresh',
      now() + ${REFRESH_TTL_SECONDS}::int * interval '1 second')`;
  return { accessToken, refreshToken, scope: scopes.join(' ') };
}

const s256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

/** Troca o código (uso único) por tokens; `null` = `invalid_grant`. */
export async function exchangeCode(
  db: Sql,
  input: { code: string; clientId: string; redirectUri: string; verifier: string },
): Promise<TokenPair | null> {
  return db.begin(async (tx) => {
    const [row] = await tx<
      {
        clientId: string;
        redirectUri: string;
        challenge: string;
        resource: string;
        userId: string;
        scopes: string[];
      }[]
    >`
      delete from oauth_requests where code_hash = ${hashToken(input.code)} and expires_at > now()
      returning client_id as "clientId", redirect_uri as "redirectUri",
        code_challenge as challenge, resource, user_id as "userId", scopes`;
    if (
      !row ||
      row.clientId !== input.clientId ||
      row.redirectUri !== input.redirectUri ||
      row.challenge !== s256(input.verifier)
    ) {
      return null;
    }
    const [grant] = await tx<{ id: string }[]>`
      insert into oauth_grants (client_id, user_id, resource, scopes)
      values (${row.clientId}, ${row.userId}, ${row.resource}, ${row.scopes}) returning id`;
    await recordAudit(tx, {
      actorId: row.userId,
      action: 'oauth.grant',
      entityType: 'oauth_grant',
      entityId: grant!.id,
      after: { clientId: row.clientId, scope: row.scopes.join(' ') },
    });
    return issueTokens(tx as unknown as Sql, grant!.id, row.scopes);
  });
}

/** Rotação do refresh; reuso de um já trocado revoga a concessão. `null` = `invalid_grant`. */
export async function refreshTokens(
  db: Sql,
  input: { refreshToken: string; clientId: string },
): Promise<TokenPair | null> {
  const hash = hashToken(input.refreshToken);
  return db.begin(async (tx) => {
    const [row] = await tx<{ grantId: string; used: boolean; scopes: string[] }[]>`
      select t.grant_id as "grantId", t.used_at is not null as used, g.scopes
      from oauth_tokens t join oauth_grants g on g.id = t.grant_id
      where t.hash = ${hash} and t.kind = 'refresh' and t.expires_at > now()
        and g.client_id = ${input.clientId}
      for update of t`;
    if (!row) return null;
    if (row.used) {
      await tx`delete from oauth_grants where id = ${row.grantId}`;
      return null;
    }
    await tx`update oauth_tokens set used_at = now() where hash = ${hash}`;
    await tx`delete from oauth_tokens where grant_id = ${row.grantId} and expires_at <= now()`;
    return issueTokens(tx as unknown as Sql, row.grantId, row.scopes);
  });
}

export interface TokenAccess {
  user: AuthUser;
  scopes: string[];
  clientName: string;
}

/** Usuário ativo dono do token de acesso emitido para `resource`, com o que ele concedeu. */
export async function loadTokenUser(
  db: Sql,
  token: string,
  resource: string,
): Promise<TokenAccess | null> {
  const [row] = await db<
    {
      id: string;
      email: string;
      name: string;
      roleId: string | null;
      isMaster: boolean;
      phone: string | null;
      participatesInRotation: boolean;
      remindersEnabled: boolean;
      scopes: string[];
      clientName: string;
    }[]
  >`
    select u.id, u.email, u.name, u.role_id as "roleId", u.is_master as "isMaster", u.phone,
      u.participates_in_rotation as "participatesInRotation",
      u.reminders_enabled as "remindersEnabled", g.scopes, c.name as "clientName"
    from oauth_tokens t
    join oauth_grants g on g.id = t.grant_id
    join oauth_clients c on c.id = g.client_id
    join users u on u.id = g.user_id
    where t.hash = ${hashToken(token)} and t.kind = 'access' and t.expires_at > now()
      and g.resource = ${resource} and u.active`;
  if (!row) return null;
  const { roleId, scopes, clientName, ...user } = row;
  return { user: { ...user, globalRoleId: roleId, permissions: [] }, scopes, clientName };
}

export interface Connection {
  id: string;
  clientName: string;
  createdAt: string;
  scopes: string[];
}

export function listConnections(db: Sql, userId: string): Promise<Connection[]> {
  return db<Connection[]>`
    select g.id, c.name as "clientName", g.created_at as "createdAt", g.scopes
    from oauth_grants g join oauth_clients c on c.id = g.client_id
    where g.user_id = ${userId}
      and exists (select 1 from oauth_tokens t where t.grant_id = g.id and t.expires_at > now())
    order by g.created_at desc`;
}

export async function revokeConnection(db: Sql, id: string, userId: string): Promise<boolean> {
  return db.begin(async (tx) => {
    const rows = await tx`delete from oauth_grants where id = ${id} and user_id = ${userId}
      returning id`;
    if (rows.length === 0) return false;
    await recordAudit(tx, {
      actorId: userId,
      action: 'oauth.revoke',
      entityType: 'oauth_grant',
      entityId: id,
    });
    return true;
  });
}
