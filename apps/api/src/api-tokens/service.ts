import { z } from 'zod';
import { recordAudit } from '../audit/index.js';
import { API_TOKEN_PREFIX, hashToken, newToken, type AuthUser } from '../auth/index.js';
import type { Sql } from '../db.js';
import { assertCanAssignRole } from '../roles/index.js';

// Os ids fixos dos papéis de sistema não passam em z.uuid(); basta o formato.
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const apiTokenInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome obrigatório').max(100, 'Nome muito longo'),
    roleId: uuid,
    /** Sem valor, o token não expira (vale até ser revogado). */
    expiresInDays: z.number().int().min(1).max(3650).optional(),
  })
  .strict();

export type ApiTokenInput = z.infer<typeof apiTokenInputSchema>;

export interface ApiTokenDto {
  id: string;
  name: string;
  roleId: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

const columns = (sql: Sql) => sql`
  t.id, t.name, u.role_id as "roleId", t.created_at::text as "createdAt",
  t.expires_at::text as "expiresAt", t.revoked_at::text as "revokedAt"`;

export const listApiTokens = (db: Sql): Promise<ApiTokenDto[]> =>
  db<ApiTokenDto[]>`select ${columns(db)} from api_tokens t join users u on u.id = t.user_id
    order by t.created_at, t.id`;

/** Cria a conta de serviço e o token. O segredo só é devolvido aqui; o banco guarda o hash. */
export async function createApiToken(
  db: Sql,
  actor: AuthUser,
  input: ApiTokenInput,
): Promise<ApiTokenDto & { token: string }> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    // Sem escalada: quem cria o token precisa poder atribuir o papel.
    await assertCanAssignRole(tx, actor, input.roleId);
    const [user] = await tx<{ id: string }[]>`
      insert into users (email, name, role_id, active, participates_in_rotation,
        reminders_enabled, is_master, is_service)
      values ('token-' || gen_random_uuid() || '@plantao365.invalid', ${input.name},
        ${input.roleId}, true, false, false, true, true)
      returning id`;
    const token = API_TOKEN_PREFIX + newToken();
    const [row] = await tx<{ id: string }[]>`
      insert into api_tokens (user_id, name, token_hash, created_by, expires_at)
      values (${user!.id}, ${input.name}, ${hashToken(token)}, ${actor.id},
        now() + ${input.expiresInDays ?? null}::int * interval '1 day')
      returning id`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'create',
      entityType: 'api_token',
      entityId: row!.id,
      after: { name: input.name, roleId: input.roleId },
    });
    const [dto] = await tx<ApiTokenDto[]>`
      select ${columns(tx)} from api_tokens t join users u on u.id = t.user_id
      where t.id = ${row!.id}`;
    return { ...dto!, token };
  });
}

/** Revoga o token e desativa a conta de serviço. Retorna false se não existe ou já revogado. */
export async function revokeApiToken(db: Sql, actor: AuthUser, id: string): Promise<boolean> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const [row] = await tx<{ userId: string; name: string }[]>`
      update api_tokens set revoked_at = now() where id = ${id} and revoked_at is null
      returning user_id as "userId", name`;
    if (!row) return false;
    // Sem papel, o papel deixa de contar como "em uso" pelo token revogado.
    await tx`update users set active = false, role_id = null, updated_at = now()
      where id = ${row.userId}`;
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
