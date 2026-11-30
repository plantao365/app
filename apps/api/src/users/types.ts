import type { MemberRole, Role } from '../permissions/index.js';
import type { Sql } from '../db.js';

export interface ProfileDto {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  badgeNumber: string | null;
  role: Role;
  active: boolean;
  participatesInRotation: boolean;
  remindersEnabled: boolean;
}

export interface UserListItemDto {
  id: string;
  name: string;
  email: string;
  active: boolean;
  createdAt: string;
  linked: boolean;
  /** Papel global (`users.role_id`); o acesso por equipe vem dos vínculos. */
  roleId: string | null;
  /** Equipes às quais o usuário está vinculado. */
  teamIds: string[];
}

export interface UpdateProfileInput {
  phone?: string | null;
  badgeNumber?: string | null;
  remindersEnabled?: boolean;
}

export interface CreateUserInput {
  name: string;
  email: string;
  /** Equipes já vinculadas no cadastro (o gestor precisa gerenciá-las). */
  teams?: {
    teamId: string;
    role?: MemberRole;
    roleId?: string;
    participatesInRotation?: boolean;
    joinedAt?: string;
  }[];
}

export interface UpdateUserInput {
  name?: string;
  active?: boolean;
  /** Papel global; `null` remove. */
  roleId?: string | null;
}

export interface FutureShiftDto {
  shiftId: string;
  date: string;
  scheduleId: string;
  scheduleStart: string;
  scheduleEnd: string;
}

/** Injetado pelo app (findPublishedShiftsForUser de schedules) para evitar acoplamento circular. */
export type FutureShiftsFinder = (
  sql: Sql,
  args: { userId: string; start: string; end: string },
) => Promise<Array<{ date: string; userId: string | null }>>;
