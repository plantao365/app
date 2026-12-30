import { recordAudit } from '../audit/index.js';
import { publishEvent } from '../events/publisher.js';
import type { AuthUser } from '../auth/types.js';
import type { Sql } from '../db.js';
import { localIsoDate } from '../email/format.js';
import type { Logger } from '../logger.js';
import {
  runScheduleImpact,
  type ScheduleImpact,
  type ScheduleImpactNotifier,
} from '../schedule-impact/index.js';
import {
  compatRole,
  defaultRoleId,
  GUEST_ROLE_ID,
  MANAGER_ROLE_ID,
  MEMBER_ROLE_ID,
  memberRoleId,
  permissionsOfRoles,
  rolesGrant,
  TEAM_ADMIN_PERMISSION,
  type CorePermissionKey,
  type MemberRole,
  type Role,
} from '../permissions/index.js';
import { assertCanAssignRole, assertCanChangeRoleFrom } from '../roles/index.js';
import { getPreferences } from '../preferences/service.js';
import type { PreferencesDto } from '../preferences/types.js';

export interface TeamDto {
  id: string;
  name: string;
  dashboardUrl: string | null;
  avatar: string | null;
}

/** Equipe acessível ao usuário, com o papel dele nela (nome antigo, derivado das permissões). */
export interface AccessibleTeamDto extends TeamDto {
  role: Role;
  /** Tem vínculo aceito com a equipe; o web abre na primeira assim. */
  linked: boolean;
  participatesInRotation: boolean;
  /** Nomes de quem administra a equipe, em ordem alfabética. */
  managers: string[];
  /** Gestores para exibição, com os convidados que ainda não aceitaram (sem acesso de gestor). */
  managerProfiles: ManagerProfile[];
}

export interface ManagerProfile {
  id: string;
  name: string;
  pending: boolean;
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined';

/** Equipe acessível e o acesso do usuário nela. */
export interface TeamAccess extends TeamDto {
  /** Papel do vínculo; sem vínculo, o global; sem nenhum, o papel padrão. */
  roleId: string;
  /** Permissões efetivas na equipe: papel do vínculo somado ao global. */
  permissions: string[];
  /** Tem vínculo aceito com a equipe. */
  linked: boolean;
  participatesInRotation: boolean;
  managers: string[];
  managerProfiles: ManagerProfile[];
}

export type AccessUser = Pick<
  AuthUser,
  'id' | 'globalRoleId' | 'participatesInRotation' | 'apiToken'
>;

export interface TeamInput {
  name: string;
  dashboardUrl?: string | null;
  avatar?: string | null;
}

export class TeamsError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Equipes acessíveis e permissões efetivas, lidas do banco a cada chamada (mudança de papel vale
 * na requisição seguinte). A equipe ativa é a pedida ou, sem ela, a primeira em que a pessoa tem
 * vínculo (ordem alfabética) e, sem nenhum vínculo, a primeira da lista. Todas as equipes são acessíveis (o seletor é livre); o que muda por equipe
 * é o papel: o do vínculo somado ao global e, sem nenhum, o papel padrão. O Admin global tem todas
 * as permissões em qualquer equipe.
 */
export async function resolveTeamAccess(
  db: Sql,
  user: AccessUser,
  requestedTeamId?: string,
): Promise<{
  teams: TeamAccess[];
  activeTeam: TeamAccess | undefined;
  activeRoleId: string;
  permissions: string[];
}> {
  const rows = await db<
    (TeamDto & {
      linkRoleId: string | null;
      participates: boolean | null;
      managers: string[];
      managerProfiles: ManagerProfile[];
    })[]
  >`
    select t.id, t.name, t.dashboard_url as "dashboardUrl", t.avatar,
      m.role_id as "linkRoleId", m.participates_in_rotation as participates,
      coalesce((select array_agg(u.name order by lower(u.name))
        from team_members tm join users u on u.id = tm.user_id
        where tm.team_id = t.id and tm.status = 'accepted'
          and ${rolesGrant(db, TEAM_ADMIN_PERMISSION, db`tm.role_id, u.role_id`)}), '{}') as managers,
      coalesce((select json_agg(
          json_build_object('id', u.id, 'name', u.name, 'pending', tm.status = 'pending')
          order by tm.status = 'pending', lower(u.name))
        from team_members tm join users u on u.id = tm.user_id
        where tm.team_id = t.id
          and ((tm.status = 'accepted'
              and ${rolesGrant(db, TEAM_ADMIN_PERMISSION, db`tm.role_id, u.role_id`)})
            or (tm.status = 'pending'
              and ${rolesGrant(db, TEAM_ADMIN_PERMISSION, db`tm.role_id`)}))), '[]') as "managerProfiles"
    from teams t
    left join team_members m on m.team_id = t.id and m.user_id = ${user.id}
      and m.status = 'accepted'
    order by lower(t.name), t.id`;

  // Token pessoal: só as equipes escolhidas, e nelas o que o dono ainda tem e o token pede.
  const scope = user.apiToken?.scope;
  const globalRoleId = scope ? scope.globalRoleId : user.globalRoleId;
  const limit = (keys: string[]) =>
    scope ? keys.filter((k) => scope.permissions.includes(k)) : keys;

  const cache = new Map<string, Promise<string[]>>();
  const permissionsOf = (roleIds: (string | null)[]) => {
    const ids = roleIds.filter((id): id is string => id !== null);
    const key = ids.join();
    if (!cache.has(key)) cache.set(key, permissionsOfRoles(db, ids));
    return cache.get(key)!;
  };
  // Sem vínculo e sem papel global, `permissionsOfRoles` responde com o papel padrão.
  const fallbackRoleId = globalRoleId ?? (await defaultRoleId(db));
  // Sem equipe no escopo, o token não pode nada.
  const unlinked = scope ? [] : await permissionsOf([globalRoleId]);

  const teams: TeamAccess[] = [];
  for (const { linkRoleId, participates, ...team } of rows) {
    if (scope && !scope.teamIds.includes(team.id)) continue;
    teams.push({
      ...team,
      roleId: linkRoleId ?? fallbackRoleId,
      permissions: limit(await permissionsOf([linkRoleId, globalRoleId])),
      linked: linkRoleId !== null,
      participatesInRotation: participates ?? user.participatesInRotation,
    });
  }
  // Sem pedido válido, a equipe ativa é a primeira em que a pessoa tem vínculo (senão, a primeira).
  const activeTeam =
    teams.find((t) => t.id === requestedTeamId) ?? teams.find((t) => t.linked) ?? teams[0];
  return {
    teams,
    activeTeam,
    activeRoleId: activeTeam?.roleId ?? fallbackRoleId,
    permissions: activeTeam?.permissions ?? unlinked,
  };
}

export async function listAccessibleTeams(db: Sql, user: AccessUser): Promise<AccessibleTeamDto[]> {
  const { teams } = await resolveTeamAccess(db, user);
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    dashboardUrl: t.dashboardUrl,
    avatar: t.avatar,
    role: compatRole(t.permissions),
    linked: t.linked,
    participatesInRotation: t.participatesInRotation,
    managers: t.managers,
    managerProfiles: t.managerProfiles,
  }));
}

/**
 * Subconsulta dos usuários com vínculo na equipe, para restringir registros por usuário à equipe
 * ativa. Sem equipe ativa não casa ninguém.
 */
export const teamUserIds = (sql: Sql, teamId: string | null) =>
  sql`select user_id from team_members where team_id = ${teamId} and status = 'accepted'`;

/** Nome antigo do papel do vínculo de alias `m`: 'manager' se ele administra a equipe. */
const memberRole = (sql: Sql) => sql`
  case when ${rolesGrant(sql, TEAM_ADMIN_PERMISSION, sql`m.role_id`)} then 'manager'
    else 'member' end`;

/**
 * Papel global (users.role_id) de quem muda de vínculo: com equipe aceita, o acesso vem dos
 * vínculos e o papel global fica vazio; ao sair da última (`leftTeam`), a pessoa vira Convidada —
 * sem equipe não deve manter leitura nem contatos entre equipes (auditoria de segurança #216).
 * Convite pendente, recusado ou cancelado não muda o papel global: senão um convidado ganharia
 * acesso sem aceitar. Admin e papéis personalizados não são tocados.
 */
async function syncGlobalRole(tx: Sql, userId: string, leftTeam = false): Promise<void> {
  const linked = tx`exists (
    select 1 from team_members where user_id = ${userId} and status = 'accepted')`;
  await tx`
    update users set updated_at = now(),
      role_id = case when ${linked} then null else ${GUEST_ROLE_ID}::uuid end
    where id = ${userId} and not is_master
      and (${linked} or ${leftTeam})
      and (role_id is null
        or role_id in (${GUEST_ROLE_ID}, ${MANAGER_ROLE_ID}, ${MEMBER_ROLE_ID}))`;
}

/** Nome antigo do papel (`roleId`): 'manager' se ele concede a administração da equipe. */
async function roleNameOf(tx: Sql, roleId: string): Promise<MemberRole> {
  const [row] = await tx<{ admin: boolean }[]>`
    select ${rolesGrant(tx, TEAM_ADMIN_PERMISSION, tx`${roleId}::uuid`)} as admin`;
  return row?.admin ? 'manager' : 'member';
}

/** O usuário administraria a equipe com este papel no vínculo (somado ao papel global)? */
async function administersWith(tx: Sql, userId: string, roleId: string): Promise<boolean> {
  const [row] = await tx<{ administers: boolean }[]>`
    select ${rolesGrant(tx, TEAM_ADMIN_PERMISSION, tx`${roleId}::uuid, u.role_id`)} as administers
    from users u where u.id = ${userId}`;
  return row?.administers ?? false;
}

/** Bloqueia remover/rebaixar o último usuário ativo que administra a equipe. */
async function assertNotLastTeamAdmin(tx: Sql, teamId: string, userId: string): Promise<void> {
  const [other] = await tx`
    select 1 from team_members m join users u on u.id = m.user_id
    where m.team_id = ${teamId} and m.status = 'accepted' and u.active and m.user_id <> ${userId}
      and ${rolesGrant(tx, TEAM_ADMIN_PERMISSION, tx`m.role_id, u.role_id`)}
    limit 1`;
  if (!other) {
    throw new TeamsError(
      409,
      'last_manager',
      'Não é possível remover ou rebaixar o último gestor ativo da equipe',
    );
  }
}

export async function createTeam(db: Sql, actor: AuthUser, input: TeamInput): Promise<TeamDto> {
  const { name } = input;
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const [dup] = await tx`select 1 from teams where lower(name) = lower(${name})`;
    if (dup) throw new TeamsError(409, 'team_name_in_use', 'Já existe uma equipe com este nome');
    const [team] = await tx<TeamDto[]>`insert into teams (name, dashboard_url, avatar)
      values (${name}, ${input.dashboardUrl ?? null}, ${input.avatar ?? null})
      returning id, name, dashboard_url as "dashboardUrl", avatar`;
    if (!actor.isMaster) {
      await tx`
        insert into team_members (team_id, user_id, role_id, participates_in_rotation)
        values (${team!.id}, ${actor.id}, ${MANAGER_ROLE_ID}, ${actor.participatesInRotation})`;
      await syncGlobalRole(tx, actor.id);
    }
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'create',
      entityType: 'team',
      entityId: team!.id,
      after: { ...input },
    });
    return team!;
  });
}

const DEFAULT_TEAM_ID = '00000000-0000-0000-0000-000000000001';

/**
 * Exige a permissão na equipe alvo (que pode não ser a ativa): papel do vínculo somado ao global
 * ou, sem nenhum, o papel padrão. Sem ela, responde como equipe inexistente.
 */
async function assertCanManage(
  tx: Sql,
  actor: AuthUser,
  teamId: string,
  permission: CorePermissionKey,
): Promise<{
  name: string;
  dashboardUrl: string | null;
  avatar: string | null;
  /** Permissões do ator nesta equipe (papel do vínculo somado ao global). */
  permissions: readonly string[];
}> {
  const [team] = await tx<
    { name: string; dashboardUrl: string | null; avatar: string | null }[]
  >`select name, dashboard_url as "dashboardUrl", avatar from teams where id = ${teamId} for update`;
  if (!team) throw new TeamsError(404, 'team_not_found', 'Equipe não encontrada');
  const { teams } = await resolveTeamAccess(tx, actor);
  const permissions = teams.find((t) => t.id === teamId)?.permissions;
  if (!permissions?.includes(permission)) {
    throw new TeamsError(404, 'team_not_found', 'Equipe não encontrada');
  }
  return { ...team, permissions };
}

export async function updateTeam(
  db: Sql,
  actor: AuthUser,
  teamId: string,
  input: TeamInput,
): Promise<TeamDto> {
  const { name } = input;
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const before = await assertCanManage(tx, actor, teamId, 'team:edit');
    const [dup] = await tx`
      select 1 from teams where lower(name) = lower(${name}) and id <> ${teamId}`;
    if (dup) throw new TeamsError(409, 'team_name_in_use', 'Já existe uma equipe com este nome');
    const [team] = await tx<
      TeamDto[]
    >`update teams set name = ${name}, dashboard_url = ${input.dashboardUrl ?? null},
      avatar = ${input.avatar ?? null}
      where id = ${teamId} returning id, name, dashboard_url as "dashboardUrl", avatar`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'update',
      entityType: 'team',
      entityId: teamId,
      before: { name: before.name },
      after: { ...input },
    });
    return team!;
  });
}

export async function deleteTeam(db: Sql, actor: AuthUser, teamId: string): Promise<void> {
  await db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const before = await assertCanManage(tx, actor, teamId, 'team:delete');
    if (teamId === DEFAULT_TEAM_ID) {
      throw new TeamsError(409, 'team_protected', 'A equipe principal não pode ser excluída');
    }
    const [used] = await tx`select 1 from schedules where team_id = ${teamId} limit 1`;
    if (used) {
      throw new TeamsError(
        409,
        'team_has_schedules',
        'A equipe possui escalas e não pode ser excluída',
      );
    }
    // Guarda quem tinha vínculo aceito antes do cascade para reavaliar o papel global de cada um.
    const formerMembers = await tx<{ user_id: string }[]>`
      select user_id from team_members where team_id = ${teamId} and status = 'accepted'`;
    await tx`delete from teams where id = ${teamId}`;
    // Reavalia o papel global pelo mesmo caminho do desvínculo: quem fica sem equipe vira Membro
    // (papel padrão), nunca herda o papel da equipe excluída (senão seria escalada para global).
    for (const { user_id } of formerMembers) {
      await syncGlobalRole(tx, user_id, true);
    }
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'delete',
      entityType: 'team',
      entityId: teamId,
      before: { name: before.name },
    });
  });
}

export interface TeamMemberDto {
  id: string;
  name: string;
  email: string;
  active: boolean;
  /** Nome antigo, derivado das permissões do papel. */
  role: MemberRole;
  roleId: string;
  participatesInRotation: boolean;
  /** Convite: pendente, aceito ou recusado. Só quem aceitou entra em escala e trocas. */
  status: InvitationStatus;
  /** Primeira data (AAAA-MM-DD) em que a pessoa passa a valer na equipe; nulo = desde sempre. */
  joinedAt: string | null;
}

export async function listTeamMembers(
  db: Sql,
  actor: AuthUser,
  teamId: string,
): Promise<TeamMemberDto[]> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    await assertCanManage(tx, actor, teamId, 'team-member:view');
    return tx<TeamMemberDto[]>`
      select u.id, u.name, u.email, u.active, ${memberRole(tx)} as role, m.role_id as "roleId",
        m.participates_in_rotation as "participatesInRotation",
        m.status, m.joined_at::text as "joinedAt"
      from users u
      join team_members m on m.user_id = u.id and m.team_id = ${teamId}
      where not u.is_master
      order by lower(u.name), u.id`;
  });
}

export interface TeamMemberProfileDto extends TeamMemberDto {
  phone: string | null;
  badgeNumber: string | null;
  preferences: PreferencesDto;
  /** Exceções individuais (férias, folga, outro) em andamento ou futuras. */
  unavailabilities: {
    id: string;
    kind: string;
    startDate: string;
    endDate: string;
    note: string | null;
  }[];
}

/** Cartão do membro para o gestor da equipe: contatos, preferências e exceções do perfil. */
export async function getTeamMemberProfile(
  db: Sql,
  actor: AuthUser,
  teamId: string,
  userId: string,
): Promise<TeamMemberProfileDto> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    await assertCanManage(tx, actor, teamId, 'team-member:view');
    const [member] = await tx<Omit<TeamMemberProfileDto, 'preferences' | 'unavailabilities'>[]>`
      select u.id, u.name, u.email, u.phone, u.badge_number as "badgeNumber", u.active,
        ${memberRole(tx)} as role, m.role_id as "roleId",
        m.participates_in_rotation as "participatesInRotation",
        m.status, m.joined_at::text as "joinedAt"
      from users u
      join team_members m on m.user_id = u.id and m.team_id = ${teamId} and m.status = 'accepted'
      where u.id = ${userId} and not u.is_master`;
    if (!member) throw new TeamsError(404, 'member_not_found', 'Membro não encontrado na equipe');
    const unavailabilities = await tx<TeamMemberProfileDto['unavailabilities']>`
      select id, kind, start_date::text as "startDate", end_date::text as "endDate", note
      from unavailabilities
      where user_id = ${userId} and end_date >= ${localIsoDate(new Date())}::date
      order by start_date, end_date, id`;
    return { ...member, preferences: await getPreferences(tx, userId), unavailabilities };
  });
}

export interface TeamMemberInput {
  role?: MemberRole | undefined;
  /** Papel do vínculo (cadastro de papéis); não combina com `role`. */
  roleId?: string | undefined;
  participatesInRotation?: boolean | undefined;
  /** Data de ingresso (AAAA-MM-DD); omitida no convite = hoje. */
  joinedAt?: string | null | undefined;
}

/**
 * Gestor vincula um usuário (não master) a uma equipe que ele gerencia, ou altera papel/rodízio
 * de quem já está nela. Sem valores, o novo vínculo é membro que participa do rodízio.
 */
export async function setTeamMember(
  db: Sql,
  actor: AuthUser,
  teamId: string,
  userId: string,
  input: TeamMemberInput = {},
  impact?: { notifier?: ScheduleImpactNotifier | undefined; confirmed?: boolean; logger?: Logger },
): Promise<TeamMemberDto & { scheduleImpact?: ScheduleImpact }> {
  return db.begin(async (txRaw) =>
    setTeamMemberTx(txRaw as unknown as Sql, actor, teamId, userId, input, impact && { impact }),
  );
}

/** Versão de {@link setTeamMember} para uso dentro de uma transação já aberta. */
export async function setTeamMemberTx(
  tx: Sql,
  actor: AuthUser,
  teamId: string,
  userId: string,
  input: TeamMemberInput = {},
  opts: {
    notify?: boolean;
    /** Avisa escala publicada quando o membro sai do rodízio (409 sem `confirmed`). */
    impact?: {
      notifier?: ScheduleImpactNotifier | undefined;
      confirmed?: boolean;
      logger?: Logger;
    };
  } = {},
): Promise<TeamMemberDto & { scheduleImpact?: ScheduleImpact }> {
  const notify = opts.notify ?? true;
  let scheduleImpact: ScheduleImpact | null = null;
  const { permissions: actorPermissions } = await assertCanManage(
    tx,
    actor,
    teamId,
    'team-member:edit',
  );
  const [user] = await tx<{ name: string; email: string; active: boolean }[]>`
      select name, email, active from users where id = ${userId} and not is_master for update`;
  if (!user) throw new TeamsError(404, 'user_not_found', 'Usuário não encontrado');
  const [before] = await tx<
    {
      role: MemberRole;
      roleId: string;
      participatesInRotation: boolean;
      status: InvitationStatus;
      joinedAt: string | null;
    }[]
  >`
      select ${memberRole(tx)} as role, m.role_id as "roleId",
        m.participates_in_rotation as "participatesInRotation", m.status,
        m.joined_at::text as "joinedAt"
      from team_members m where m.team_id = ${teamId} and m.user_id = ${userId} for update`;
  // Sem mudança de papel, o vínculo existente mantém o dele.
  const legacyRole = input.role ?? before?.role ?? 'member';
  const roleId =
    input.roleId ??
    (!before || legacyRole !== before.role ? memberRoleId(legacyRole) : before.roleId);
  if (!before || roleId !== before.roleId) {
    // A permissão vale na equipe do vínculo, não na ativa da requisição.
    const holder = { ...actor, permissions: actorPermissions };
    if (before) await assertCanChangeRoleFrom(tx, holder, before.roleId);
    await assertCanAssignRole(tx, holder, roleId);
  }
  const role: MemberRole = input.roleId ? await roleNameOf(tx, roleId) : legacyRole;
  const participates = input.participatesInRotation ?? before?.participatesInRotation ?? true;
  const joinedAt =
    input.joinedAt === undefined
      ? before
        ? before.joinedAt
        : localIsoDate(new Date())
      : input.joinedAt;
  // Só vínculo aceito administra: convite pendente ou recusado pode ser alterado ou cancelado.
  if (
    before?.status === 'accepted' &&
    roleId !== before.roleId &&
    (await administersWith(tx, userId, before.roleId)) &&
    !(await administersWith(tx, userId, roleId))
  ) {
    await assertNotLastTeamAdmin(tx, teamId, userId);
  }
  let status: InvitationStatus = before?.status ?? 'pending';
  if (!before) {
    // Convite: o vínculo só vale depois que a pessoa aceita. Quem se vincula sozinho já aceita.
    status = actor.id === userId ? 'accepted' : 'pending';
    await tx`
        insert into team_members
          (team_id, user_id, role_id, participates_in_rotation, status, joined_at, responded_at)
        values (${teamId}, ${userId}, ${roleId}, ${participates}, ${status}, ${joinedAt},
          ${status === 'accepted' ? new Date() : null})`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'team.add_member',
      entityType: 'team',
      entityId: teamId,
      after: {
        userId,
        email: user.email,
        role,
        roleId,
        participatesInRotation: participates,
        status,
        joinedAt,
      },
    });
    if (notify && status === 'pending') {
      await publishEvent(tx, 'team.member_invited', {
        teamId,
        userId,
        role,
        participatesInRotation: participates,
        actorId: actor.id,
      });
    }
  } else if (
    before.roleId !== roleId ||
    before.role !== role ||
    before.participatesInRotation !== participates ||
    before.joinedAt !== joinedAt
  ) {
    await tx`
        update team_members set role_id = ${roleId}, participates_in_rotation = ${participates},
          joined_at = ${joinedAt}
        where team_id = ${teamId} and user_id = ${userId}`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'team.update_member',
      entityType: 'team',
      entityId: teamId,
      before: {
        userId,
        role: before.role,
        roleId: before.roleId,
        participatesInRotation: before.participatesInRotation,
        joinedAt: before.joinedAt,
      },
      after: { userId, role, roleId, participatesInRotation: participates, joinedAt },
    });
    if (before.status === 'accepted' && before.participatesInRotation && !participates) {
      scheduleImpact = await runScheduleImpact(
        tx,
        opts.impact?.notifier,
        { source: 'member_rotation', actorId: actor.id, teamId, userId },
        { logger: opts.impact?.logger, confirmed: opts.impact?.confirmed ?? false },
      );
    }
    if (notify && before.status === 'accepted') {
      await publishEvent(tx, 'team.member_updated', {
        teamId,
        userId,
        role,
        participatesInRotation: participates,
        actorId: actor.id,
      });
    }
  }
  await syncGlobalRole(tx, userId);
  return {
    id: userId,
    name: user.name,
    email: user.email,
    active: user.active,
    role,
    roleId,
    participatesInRotation: participates,
    status,
    joinedAt,
    ...(scheduleImpact && { scheduleImpact }),
  };
}

/** Reenvia o convite de quem recusou (ou ainda não respondeu): volta a pendente e avisa por e-mail. */
export async function resendInvitation(
  db: Sql,
  actor: AuthUser,
  teamId: string,
  userId: string,
): Promise<TeamMemberDto> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const { permissions } = await assertCanManage(tx, actor, teamId, 'team-member:edit');
    const [row] = await tx<TeamMemberDto[]>`
      select u.id, u.name, u.email, u.active, ${memberRole(tx)} as role, m.role_id as "roleId",
        m.participates_in_rotation as "participatesInRotation", m.status,
        m.joined_at::text as "joinedAt"
      from team_members m join users u on u.id = m.user_id
      where m.team_id = ${teamId} and m.user_id = ${userId} and not u.is_master for update of m`;
    if (!row) throw new TeamsError(404, 'member_not_found', 'Membro não encontrado na equipe');
    if (row.status === 'accepted') {
      throw new TeamsError(409, 'invitation_accepted', 'O convite já foi aceito');
    }
    // Reenviar volta a oferecer o papel: quem reenvia precisa poder atribuí-lo.
    await assertCanAssignRole(tx, { ...actor, permissions: [...permissions] }, row.roleId);
    await tx`update team_members set status = 'pending', invited_at = now(), responded_at = null
      where team_id = ${teamId} and user_id = ${userId}`;
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'team.resend_invite',
      entityType: 'team',
      entityId: teamId,
      before: { userId, status: row.status },
      after: { userId, status: 'pending' },
    });
    await publishEvent(tx, 'team.member_invited', {
      teamId,
      userId,
      role: row.role,
      participatesInRotation: row.participatesInRotation,
      actorId: actor.id,
    });
    return { ...row, status: 'pending' };
  });
}

export interface InvitationDto {
  teamId: string;
  teamName: string;
  role: MemberRole;
  /** Nome do papel oferecido no convite. */
  roleName: string;
  participatesInRotation: boolean;
  joinedAt: string | null;
  invitedAt: string;
  /** Nomes dos gestores da equipe, em ordem alfabética. */
  managers: string[];
}

/** Convites pendentes do usuário logado. */
export async function listInvitations(db: Sql, userId: string): Promise<InvitationDto[]> {
  return db<InvitationDto[]>`
    select t.id as "teamId", t.name as "teamName", ${memberRole(db)} as role,
      (select name from roles where id = m.role_id) as "roleName",
      m.participates_in_rotation as "participatesInRotation",
      m.joined_at::text as "joinedAt", m.invited_at::text as "invitedAt",
      coalesce((select array_agg(u.name order by lower(u.name))
        from team_members tm join users u on u.id = tm.user_id
        where tm.team_id = t.id and tm.status = 'accepted'
          and ${rolesGrant(db, TEAM_ADMIN_PERMISSION, db`tm.role_id, u.role_id`)}), '{}') as managers
    from team_members m join teams t on t.id = m.team_id
    where m.user_id = ${userId} and m.status = 'pending'
    order by m.invited_at, t.id`;
}

/** O próprio usuário aceita ou recusa um convite pendente. */
export async function respondInvitation(
  db: Sql,
  user: AuthUser,
  teamId: string,
  accept: boolean,
): Promise<{ teamId: string; status: InvitationStatus }> {
  return db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    const [row] = await tx<{ status: InvitationStatus }[]>`
      select status from team_members
      where team_id = ${teamId} and user_id = ${user.id} for update`;
    if (!row) throw new TeamsError(404, 'invitation_not_found', 'Convite não encontrado');
    if (row.status !== 'pending') {
      throw new TeamsError(409, 'invitation_answered', 'Este convite já foi respondido');
    }
    const status: InvitationStatus = accept ? 'accepted' : 'declined';
    await tx`update team_members set status = ${status}, responded_at = now()
      where team_id = ${teamId} and user_id = ${user.id}`;
    await syncGlobalRole(tx, user.id);
    await recordAudit(tx, {
      actorId: user.id,
      action: accept ? 'team.accept_invite' : 'team.decline_invite',
      entityType: 'team',
      entityId: teamId,
      before: { userId: user.id, status: 'pending' },
      after: { userId: user.id, status },
    });
    if (accept) {
      await publishEvent(tx, 'team.invite_accepted', { teamId, userId: user.id });
    }
    return { teamId, status };
  });
}

/** Desvincula o usuário da equipe; bloqueia se ele ainda tem plantões nas escalas dela. */
export async function unlinkTeamMember(
  db: Sql,
  actor: AuthUser,
  teamId: string,
  userId: string,
): Promise<void> {
  await db.begin(async (txRaw) => {
    const tx = txRaw as unknown as Sql;
    await assertCanManage(tx, actor, teamId, 'team-member:delete');
    const [link] = await tx<
      { role: MemberRole; roleId: string; participates: boolean; status: InvitationStatus }[]
    >`
      select ${memberRole(tx)} as role, m.role_id as "roleId",
        m.participates_in_rotation as participates, m.status
      from team_members m where m.team_id = ${teamId} and m.user_id = ${userId} for update`;
    if (!link) throw new TeamsError(404, 'member_not_found', 'Membro não encontrado na equipe');
    if (link.status === 'accepted' && (await administersWith(tx, userId, link.roleId))) {
      await assertNotLastTeamAdmin(tx, teamId, userId);
    }
    const [shift] = await tx`
      select 1 from shifts s join schedules sc on sc.id = s.schedule_id
      where sc.team_id = ${teamId} and s.user_id = ${userId} limit 1`;
    if (shift) {
      throw new TeamsError(
        409,
        'member_has_shifts',
        'O membro possui plantões nas escalas desta equipe e não pode ser desvinculado',
      );
    }
    await tx`delete from team_members where team_id = ${teamId} and user_id = ${userId}`;
    await syncGlobalRole(tx, userId, link.status === 'accepted');
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'team.remove_member',
      entityType: 'team',
      entityId: teamId,
      before: { userId },
    });
    await publishEvent(tx, 'team.member_removed', {
      teamId,
      userId,
      role: link.role,
      participatesInRotation: link.participates,
      actorId: actor.id,
    });
  });
}
