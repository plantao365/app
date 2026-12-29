import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import { API_TOKEN_PREFIX, hashToken, newToken, type AuthUser } from '../auth/index.js';
import type { Sql } from '../db.js';
import { resolveTeamAccess } from '../teams/index.js';

export const MAX_EXPIRES_DAYS = 365;

// Os ids fixos (equipe principal) não passam em z.uuid(); basta o formato.
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const days = z.number().int().min(1).max(MAX_EXPIRES_DAYS);

export const apiTokenInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome obrigatório').max(100, 'Nome muito longo'),
    teamIds: z.array(uuid).min(1, 'Escolha ao menos uma equipe').max(500),
    permissions: z.array(z.string().max(200)).min(1, 'Escolha ao menos uma permissão').max(1000),
    expiresInDays: days,
  })
  .strict();

export type ApiTokenInput = z.infer<typeof apiTokenInputSchema>;

/** Edição: `expiresInDays` omitido mantém o prazo; número conta a partir de hoje. */
export const apiTokenUpdateSchema = apiTokenInputSchema.extend({ expiresInDays: days.optional() });

export type ApiTokenUpdate = z.infer<typeof apiTokenUpdateSchema>;

export class ApiTokensError extends Error {
  constructor(
    readonly status: 403 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ApiTokenDto {
  id: string;
  name: string;
  /** Dono do token pessoal; null no token antigo (conta de serviço). */
  ownerId: string | null;
  ownerName: string | null;
  /** null = token antigo, que age pelo papel `roleName`. */
  permissions: string[] | null;
  roleName: string | null;
  teamIds: string[];
  teamNames: string[];
  hint: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface ApiTokenOptions {
  teams: { id: string; name: string; roleName: string; permissions: string[] }[];
  permissions: { key: string; resource: string; action: string; label: string }[];
}

/** Token não gerencia token: essas permissões nunca entram no escopo. */
const grantable = (key: string): boolean => !key.startsWith('api-token:');

/** Equipes e permissões que o ator pode pôr num token: só o que ele mesmo tem em cada uma. */
export async function apiTokenOptions(db: Sql, actor: AuthUser): Promise<ApiTokenOptions> {
  const access = await resolveTeamAccess(db, actor);
  const teams = access.teams
    .filter((t) => t.linked || actor.globalRoleId !== null)
    .map((t) => ({ ...t, permissions: t.permissions.filter(grantable) }))
    .filter((t) => t.permissions.length > 0);
  const roles = await db<{ id: string; name: string }[]>`select id, name from roles`;
  const keys = [...new Set(teams.flatMap((t) => t.permissions))];
  const permissions = await db<ApiTokenOptions['permissions']>`
    select key, resource, action, label from permissions
    where active and key = any(${keys}::text[])
    order by resource collate "C", action collate "C"`;
  return {
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      roleName: roles.find((r) => r.id === t.roleId)?.name ?? '',
      permissions: t.permissions,
    })),
    permissions: [...permissions],
  };
}

async function assertGrantable(db: Sql, actor: AuthUser, input: ApiTokenUpdate): Promise<void> {
  const { teams } = await apiTokenOptions(db, actor);
  const chosen = input.teamIds.map((id) => teams.find((t) => t.id === id));
  const held = new Set(chosen.flatMap((t) => t?.permissions ?? []));
  if (chosen.some((t) => !t) || input.permissions.some((p) => !held.has(p))) {
    throw new ApiTokensError(
      403,
      'privilege_escalation',
      'Você não pode conceder permissões que não possui',
    );
  }
}

const select = (sql: Sql, where: ReturnType<Sql>) => sql<ApiTokenDto[]>`
  select t.id, t.name,
    case when t.permissions is null then null else u.id end as "ownerId",
    case when t.permissions is null then null else u.name end as "ownerName",
    t.permissions,
    case when t.permissions is null then r.name end as "roleName",
    coalesce(t.team_ids, '{}')::text[] as "teamIds",
    coalesce((select array_agg(tm.name order by lower(tm.name)) from teams tm
      where tm.id = any(t.team_ids)), '{}') as "teamNames",
    t.hint, t.created_at::text as "createdAt", t.expires_at::text as "expiresAt",
    t.revoked_at::text as "revokedAt", t.last_used_at::text as "lastUsedAt"
  from api_tokens t join users u on u.id = t.user_id left join roles r on r.id = u.role_id
  ${where}
  order by t.created_at, t.id`;

/** Quem revoga tokens alheios vê todos; os demais, só os próprios. */
export const listApiTokens = (db: Sql, actor: AuthUser): Promise<ApiTokenDto[]> =>
  select(
    db,
    actor.permissions.includes('api-token:delete') ? db`` : db`where t.user_id = ${actor.id}`,
  );

const auditOf = (input: ApiTokenUpdate) => ({
  name: input.name,
  teamIds: input.teamIds,
  permissions: input.permissions,
  ...(input.expiresInDays !== undefined && { expiresInDays: input.expiresInDays }),
});

/** Cria o token pessoal. O segredo só é devolvido aqui; o banco guarda o hash. */
export async function createApiToken(
  db: Sql,
  actor: AuthUser,
  input: ApiTokenInput,
): Promise<ApiTokenDto & { token: string }> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    await assertGrantable(tx, actor, input);
    const token = API_TOKEN_PREFIX + newToken();
    const [row] = await tx<{ id: string }[]>`
      insert into api_tokens
        (user_id, name, token_hash, created_by, expires_at, permissions, team_ids, hint)
      values (${actor.id}, ${input.name}, ${hashToken(token)}, ${actor.id},
        now() + ${input.expiresInDays}::int * interval '1 day',
        ${input.permissions}::text[], ${input.teamIds}::uuid[], ${token.slice(-4)})
      returning id`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'create',
      entityType: 'api_token',
      entityId: row!.id,
      after: auditOf(input),
    });
    const [dto] = await select(tx, tx`where t.id = ${row!.id}`);
    return { ...dto!, token };
  });
}

/**
 * Altera o token sem trocar o segredo. Só o dono edita: o token age em nome dele. Retorna null se
 * não existe, está revogado ou é de outra pessoa.
 */
export async function updateApiToken(
  db: Sql,
  actor: AuthUser,
  id: string,
  input: ApiTokenUpdate,
): Promise<ApiTokenDto | null> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const [before] = await tx<
      { userId: string; name: string; permissions: string[] | null; teamIds: string[] | null }[]
    >`
      select user_id as "userId", name, permissions, team_ids::text[] as "teamIds"
      from api_tokens where id = ${id} and revoked_at is null for update`;
    if (!before) return null;
    if (!before.permissions) {
      throw new ApiTokensError(
        409,
        'legacy_token',
        'Token antigo não pode ser editado: exclua e crie um novo',
      );
    }
    if (before.userId !== actor.id) return null;
    await assertGrantable(tx, actor, input);
    await tx`update api_tokens set name = ${input.name},
      permissions = ${input.permissions}::text[], team_ids = ${input.teamIds}::uuid[]
      where id = ${id}`;
    if (input.expiresInDays !== undefined) {
      await tx`update api_tokens
        set expires_at = now() + ${input.expiresInDays}::int * interval '1 day' where id = ${id}`;
    }
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'update',
      entityType: 'api_token',
      entityId: id,
      before: { name: before.name, teamIds: before.teamIds, permissions: before.permissions },
      after: auditOf(input),
    });
    const [dto] = await select(tx, tx`where t.id = ${id}`);
    return dto!;
  });
}

/**
 * Revoga o token (o dono, ou quem tem `api-token:delete`). No token antigo, desativa também a conta
 * de serviço; no pessoal, o dono segue intacto. Retorna false se não existe ou já revogado.
 */
export async function revokeApiToken(db: Sql, actor: AuthUser, id: string): Promise<boolean> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const anyOwner = actor.permissions.includes('api-token:delete');
    const [row] = await tx<{ userId: string; name: string; legacy: boolean }[]>`
      update api_tokens set revoked_at = now()
      where id = ${id} and revoked_at is null and (${anyOwner} or user_id = ${actor.id})
      returning user_id as "userId", name, permissions is null as legacy`;
    if (!row) return false;
    if (row.legacy) {
      // Sem papel, o papel deixa de contar como "em uso" pelo token revogado.
      await tx`update users set active = false, role_id = null, updated_at = now()
        where id = ${row.userId} and is_service`;
    }
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'revoke',
      entityType: 'api_token',
      entityId: id,
      before: { name: row.name },
    });
    return true;
  });
}
