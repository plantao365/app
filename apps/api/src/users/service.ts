import type postgres from 'postgres';
import { addDays, TIME_ZONE } from '@plantao365/shared';
import { z } from 'zod';
import { recordAudit, type AuditJson } from '../audit/index.js';
import { publishEvent } from '../events/publisher.js';
import type { AuthUser } from '../auth/index.js';
import type { Sql } from '../db.js';
import {
  ADMIN_ROLE_ID,
  compatRole,
  permissionsOfRoles,
  permissionsOfUser,
  rolesGrant,
  TEAM_ADMIN_PERMISSION,
} from '../permissions/index.js';
import { assertCanAssignRole, assertCanChangeRoleFrom } from '../roles/index.js';
import { setTeamMemberTx } from '../teams/index.js';
import type {
  CreateUserInput,
  ProfileDto,
  FutureShiftDto,
  FutureShiftsFinder,
  UpdateProfileInput,
  UpdateUserInput,
  UserListItemDto,
} from './types.js';

type Tx = postgres.TransactionSql;

export class UsersError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const PHONE_PATTERN = /^\+?[\d\s()-]+$/;

const phoneSchema = z
  .string()
  .trim()
  .max(30, 'Telefone muito longo')
  .refine((v) => {
    const digits = v.replace(/\D/g, '').length;
    return PHONE_PATTERN.test(v) && digits >= 8 && digits <= 15;
  }, 'Telefone inválido');

const badgeSchema = z.string().trim().max(30, 'Crachá muito longo');

export const PROTECTED_PROFILE_FIELDS = [
  'name',
  'email',
  'role',
  'active',
  'participatesInRotation',
] as const;

export const updateProfileSchema = z
  .object({
    phone: phoneSchema.nullable().optional(),
    badgeNumber: badgeSchema.nullable().optional(),
    remindersEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) => v.phone !== undefined || v.badgeNumber !== undefined || v.remindersEnabled !== undefined,
    {
      message: 'Informe ao menos um campo para alterar',
    },
  );

// z.uuid() recusa o id da equipe principal (versão 0); basta o formato.
const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nameSchema = z.string().trim().min(1, 'Nome obrigatório').max(200);

export const createUserSchema = z
  .object({
    name: nameSchema,
    email: z.string().trim().toLowerCase().max(254).pipe(z.email('E-mail inválido')),
    teams: z
      .array(
        z
          .object({
            teamId: z.string().regex(UUID_FORMAT, 'Equipe inválida'),
            role: z.enum(['manager', 'member']).optional(),
            roleId: z.string().regex(UUID_FORMAT, 'Papel inválido').optional(),
            participatesInRotation: z.boolean().optional(),
            joinedAt: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de ingresso inválida')
              .optional(),
          })
          .strict()
          .refine((t) => t.role === undefined || t.roleId === undefined, {
            message: 'Informe role ou roleId, não os dois',
          }),
      )
      .max(100)
      .refine((t) => new Set(t.map((x) => x.teamId)).size === t.length, 'Equipe repetida')
      .optional(),
  })
  .strict();

export const updateUserSchema = z
  .object({
    name: nameSchema.optional(),
    active: z.boolean().optional(),
    roleId: z.string().regex(UUID_FORMAT, 'Papel inválido').nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Informe ao menos um campo para alterar',
  });

interface UserRow {
  id: string;
  oid: string | null;
  name: string;
  email: string;
  phone: string | null;
  badge_number: string | null;
  active: boolean;
  participates_in_rotation: boolean;
  reminders_enabled: boolean;
  is_master: boolean;
  role_id: string | null;
  created_at: Date;
}

const toProfile = async (db: Sql | Tx, r: UserRow): Promise<ProfileDto> => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  badgeNumber: r.badge_number,
  role: compatRole(await permissionsOfUser(db as Sql, r.id)),
  active: r.active,
  participatesInRotation: r.participates_in_rotation,
  remindersEnabled: r.reminders_enabled,
});

const toListItem = (r: UserRow, teamIds: string[]): UserListItemDto => ({
  id: r.id,
  name: r.name,
  email: r.email,
  active: r.active,
  createdAt: r.created_at.toISOString(),
  linked: r.oid !== null,
  roleId: r.role_id,
  teamIds,
});

async function teamIdsOf(db: Sql | Tx, userId: string): Promise<string[]> {
  const rows = await (db as Sql)<{ team_id: string }[]>`
    select team_id from team_members where user_id = ${userId} order by team_id`;
  return rows.map((r) => r.team_id);
}

const snapshot = (p: ProfileDto): AuditJson => ({ ...p });

export async function getProfile(db: Sql, userId: string): Promise<ProfileDto> {
  const [row] = await db<UserRow[]>`select * from users where id = ${userId}`;
  if (!row) throw new UsersError(404, 'not_found', 'Usuário não encontrado');
  return toProfile(db, row);
}

export async function updateProfile(
  db: Sql,
  userId: string,
  input: UpdateProfileInput,
): Promise<ProfileDto> {
  return db.begin(async (tx) => {
    const [before] = await tx<UserRow[]>`select * from users where id = ${userId} for update`;
    if (!before) throw new UsersError(404, 'not_found', 'Usuário não encontrado');
    const phone = input.phone === undefined ? before.phone : input.phone;
    const badge = input.badgeNumber === undefined ? before.badge_number : input.badgeNumber || null;
    const reminders = input.remindersEnabled ?? before.reminders_enabled;
    const [after] = await tx<UserRow[]>`
      update users u
      set phone = ${phone}, badge_number = ${badge}, reminders_enabled = ${reminders}, updated_at = now()
      where u.id = ${userId} returning u.*`;
    const profile = await toProfile(tx, after!);
    await recordAudit(tx, {
      actorId: userId,
      action: 'update',
      entityType: 'user',
      entityId: userId,
      before: snapshot(await toProfile(tx, before)),
      after: snapshot(profile),
    });
    return profile;
  });
}

/** Todos os usuários cadastrados (exceto master); o vínculo com equipes é feito na equipe. */
export async function listUsers(db: Sql): Promise<UserListItemDto[]> {
  const rows = await db<UserRow[]>`
    select * from users where not is_master order by lower(name), email`;
  const links = await db<{ user_id: string; team_id: string }[]>`
    select user_id, team_id from team_members
    where user_id = any(${rows.map((r) => r.id)}::uuid[]) order by team_id`;
  return rows.map((r) =>
    toListItem(
      r,
      links.filter((l) => l.user_id === r.id).map((l) => l.team_id),
    ),
  );
}

/**
 * Quem o ator pode ver em detalhe (contato, preferências): o Admin global vê qualquer um; os demais
 * só quem compartilha uma equipe aceita — um colega —, nunca membros exclusivos de outras equipes.
 */
export async function canViewUser(sql: Sql, actor: AuthUser, targetId: string): Promise<boolean> {
  if (actor.globalRoleId === ADMIN_ROLE_ID) return true;
  const [row] = await sql`
    select 1 where exists (
      select 1 from team_members alvo
      join team_members meu on meu.team_id = alvo.team_id
        and meu.user_id = ${actor.id} and meu.status = 'accepted'
      where alvo.user_id = ${targetId} and alvo.status = 'accepted')`;
  return Boolean(row);
}

/**
 * Pré-cadastro: nome, e-mail e, opcionalmente, as equipes (com papel e rodízio). O vínculo vale
 * antes do primeiro acesso, então ao entrar a pessoa já vê o papel da equipe, não o de convidado.
 * Publica `user.invited` (o e-mail de convite sai pelo consumidor). Tudo na mesma transação: equipe inválida desfaz o cadastro.
 */
export async function createUser(
  db: Sql,
  actor: AuthUser,
  input: CreateUserInput,
): Promise<UserListItemDto> {
  const actorId = actor.id;
  return db.begin(async (tx) => {
    const [existing] = await tx<UserRow[]>`select id from users where email = ${input.email}`;
    if (existing) {
      throw new UsersError(409, 'email_in_use', 'Já existe um usuário com este e-mail');
    }
    const [row] = await tx<UserRow[]>`
      insert into users as u (name, email, participates_in_rotation)
      values (${input.name}, ${input.email}, false)
      returning u.*`;
    await recordAudit(tx, {
      actorId,
      action: 'create',
      entityType: 'user',
      entityId: row!.id,
      after: snapshot(await toProfile(tx, row!)),
    });
    const teams = [...(input.teams ?? [])].sort((a, b) => a.teamId.localeCompare(b.teamId));
    for (const t of teams) {
      await setTeamMemberTx(
        tx as unknown as Sql,
        actor,
        t.teamId,
        row!.id,
        {
          role: t.role,
          roleId: t.roleId,
          participatesInRotation: t.participatesInRotation,
          joinedAt: t.joinedAt,
        },
        { notify: false },
      );
    }
    await publishEvent(tx, 'user.invited', { userId: row!.id, actorId });
    return toListItem(row!, await teamIdsOf(tx, row!.id));
  });
}

const FUTURE_HORIZON_DAYS = 3650;

/** Data local (fuso do sistema) de um instante, no formato AAAA-MM-DD. */
const localToday = (now: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/** Plantões publicados de hoje em diante atribuídos ao usuário (Req 3.2). */
export async function listFutureShifts(
  db: Sql | Tx,
  finder: FutureShiftsFinder | undefined,
  userId: string,
  now: Date,
): Promise<FutureShiftDto[]> {
  if (!finder) return [];
  const start = localToday(now);
  const found = await finder(db as Sql, {
    userId,
    start,
    end: addDays(start, FUTURE_HORIZON_DAYS),
  });
  const dates = found.map((f) => f.date);
  if (dates.length === 0) return [];
  const rows = await db<
    { id: string; date: string; schedule_id: string; start_date: string; end_date: string }[]
  >`
    select s.id, s.date::text as date, sc.id as schedule_id,
      sc.start_date::text as start_date, sc.end_date::text as end_date
    from shifts s join schedules sc on sc.id = s.schedule_id
    where sc.status = 'published' and s.user_id = ${userId} and s.date = any(${dates}::date[])
    order by s.date, sc.start_date`;
  return rows.map((r) => ({
    shiftId: r.id,
    date: r.date,
    scheduleId: r.schedule_id,
    scheduleStart: r.start_date,
    scheduleEnd: r.end_date,
  }));
}

/**
 * Bloqueia deixar o sistema sem nenhum Admin ativo (papel global; o master conta enquanto estiver
 * configurado). A trava serializa desativações simultâneas de dois Admins.
 */
export async function assertNotLastAdmin(
  tx: Sql,
  userId: string,
  message = 'Não é possível desativar o último Admin ativo',
): Promise<void> {
  // Conta de serviço não conta: o sistema precisa de um Admin humano.
  const admins = () =>
    tx`users u join roles r on r.id = u.role_id and r.system_key = 'admin' and not u.is_service`;
  const [target] = await tx`select 1 from ${admins()} where u.id = ${userId}`;
  if (!target) return;
  await tx`select pg_advisory_xact_lock(hashtext('users:last-admin'))`;
  const [other] = await tx`
    select 1 from ${admins()} where u.active and u.id <> ${userId} limit 1`;
  if (!other) {
    throw new UsersError(409, 'last_admin', message);
  }
}

/** Bloqueia desativar o último usuário ativo que administra alguma equipe. */
async function assertNotSoleTeamAdmin(tx: Sql, userId: string): Promise<void> {
  // Serializa com outras mudanças de gestão das equipes do usuário.
  await tx`
    select id from teams
    where id in (select team_id from team_members where user_id = ${userId})
    order by id for update`;
  const [sole] = await tx`
    select 1 from team_members m join users u on u.id = m.user_id
    where m.user_id = ${userId} and m.status = 'accepted'
      and ${rolesGrant(tx, TEAM_ADMIN_PERMISSION, tx`m.role_id, u.role_id`)}
      and not exists (
        select 1 from team_members o join users ou on ou.id = o.user_id
        where o.team_id = m.team_id and o.status = 'accepted' and ou.active
          and o.user_id <> ${userId}
          and ${rolesGrant(tx, TEAM_ADMIN_PERMISSION, tx`o.role_id, ou.role_id`)})
    limit 1`;
  if (sole) {
    throw new UsersError(
      409,
      'last_manager',
      'Não é possível desativar o último gestor ativo de uma equipe',
    );
  }
}

/** Bloqueia a desativação enquanto houver plantões futuros publicados (Req 3.2). */
export async function assertCanDeactivate(
  tx: Tx,
  userId: string,
  finder?: FutureShiftsFinder,
  now: Date = new Date(),
): Promise<void> {
  const shifts = await listFutureShifts(tx, finder, userId, now);
  if (shifts.length > 0) {
    throw new UsersError(
      409,
      'has_future_published_shifts',
      'O membro possui plantões futuros publicados; reatribua-os antes de desativar',
      { shifts },
    );
  }
}

export async function updateUser(
  db: Sql,
  actor: AuthUser,
  userId: string,
  input: UpdateUserInput,
  opts: { finder?: FutureShiftsFinder; now?: () => Date } = {},
): Promise<UserListItemDto> {
  const actorId = actor.id;
  return db.begin(async (tx) => {
    const sql = tx as unknown as Sql;
    const [before] = await tx<UserRow[]>`select * from users where id = ${userId} for update`;
    if (!before || before.is_master) {
      throw new UsersError(404, 'not_found', 'Usuário não encontrado');
    }
    const active = input.active ?? before.active;
    const deactivating = before.active && !active;
    const nameChanged = input.name !== undefined && input.name !== before.name;
    if ((before.active !== active || nameChanged) && actor.globalRoleId !== ADMIN_ROLE_ID) {
      // Ativar/desativar ou renomear é escopado (o id vem de uma listagem global): não-Admin nunca
      // mexe em Admin, e só em quem compartilha equipe aceita com o ator — ou em quem ainda não tem
      // equipe nenhuma (usuário recém-criado), nunca em membros exclusivos de outras equipes.
      await assertCanChangeRoleFrom(sql, actor, before.role_id);
      const [reachable] = await tx`
        select 1 where
          exists (
            select 1 from team_members alvo
            join team_members meu on meu.team_id = alvo.team_id
              and meu.user_id = ${actor.id} and meu.status = 'accepted'
            where alvo.user_id = ${userId} and alvo.status = 'accepted')
          or not exists (
            select 1 from team_members where user_id = ${userId} and status = 'accepted')`;
      if (!reachable) {
        throw new UsersError(403, 'out_of_scope', 'Você só altera usuários das suas equipes.');
      }
    }
    if (deactivating) {
      await assertNotLastAdmin(sql, userId);
      await assertNotSoleTeamAdmin(sql, userId);
      await assertCanDeactivate(tx, userId, opts.finder, (opts.now ?? (() => new Date()))());
    }

    const roleId = input.roleId === undefined ? before.role_id : input.roleId;
    const roleChanged = roleId !== before.role_id;
    if (roleChanged) {
      await assertCanChangeRoleFrom(sql, actor, before.role_id);
      if (roleId !== null) {
        // Promover a si mesmo vale só pelas permissões do próprio papel global (não as da equipe ativa):
        // senão um gestor de equipe se daria um papel global, que vale em todas as equipes (auto-escalada).
        const authority =
          actor.id === userId
            ? {
                ...actor,
                permissions: actor.globalRoleId
                  ? await permissionsOfRoles(sql, [actor.globalRoleId])
                  : [],
              }
            : actor;
        await assertCanAssignRole(sql, authority, roleId);
      }
      await assertNotLastAdmin(sql, userId, 'Não é possível remover o papel do último Admin ativo');
    }

    const [after] = await tx<UserRow[]>`
      update users u set
        name = ${input.name ?? before.name},
        active = ${active},
        role_id = ${roleId}::uuid,
        updated_at = now()
      where u.id = ${userId} returning u.*`;
    if (deactivating) await tx`delete from sessions where user_id = ${userId}`;
    if (deactivating || (!before.active && active)) {
      await publishEvent(tx, deactivating ? 'user.deactivated' : 'user.activated', {
        userId,
        actorId,
      });
    }
    if (roleChanged) {
      await recordAudit(tx, {
        actorId,
        action: 'assign_role',
        entityType: 'user',
        entityId: userId,
        before: { roleId: before.role_id },
        after: { roleId },
      });
    }
    // Só a troca de papel já tem registro próprio.
    if (input.name !== undefined || input.active !== undefined) {
      await recordAudit(tx, {
        actorId,
        action: 'update',
        entityType: 'user',
        entityId: userId,
        before: snapshot(await toProfile(tx, before)),
        after: snapshot(await toProfile(tx, after!)),
      });
    }
    return toListItem(after!, await teamIdsOf(tx, after!.id));
  });
}
