import type { AuthUser } from '../auth/AuthContext';
import { CORE_PERMISSIONS } from '../auth/permissions';

export type TestRole = 'admin' | 'manager' | 'member' | 'guest';

const GUEST = [
  'schedule:view',
  'work-hours:view',
  'team:view',
  'team:view-all',
  'holiday:view',
] as const;

const MEMBER = [
  'schedule:view',
  'schedule:view-own',
  'work-hours:view',
  'work-hours:view-weekday-times',
  'shift-exception:view',
  'swap:view-own',
  'swap:create',
  'swap:respond',
  'swap:cancel',
  'balance:view-own',
  'team:view',
  'member:view-colleagues',
  'member:view-contact',
  'profile:edit',
  'holiday:view',
  'unavailability:view-own',
  'unavailability:create-own',
  'unavailability:edit-own',
  'unavailability:delete-own',
  'preference:view-own',
  'preference:edit-own',
  'plugin:use',
] as const;

const MANAGER = [
  ...MEMBER,
  'schedule:view-draft',
  'schedule:create',
  'schedule:edit',
  'schedule:publish',
  'schedule:delete',
  'work-hours:edit',
  'shift-exception:edit',
  'shift-exception:delete',
  'swap:view-team',
  'swap:approve',
  'balance:view-team',
  'balance-adjustment:create',
  'balance-adjustment:delete',
  'team:create',
  'team:edit',
  'team:delete',
  'team-member:view',
  'team-member:edit',
  'team-member:delete',
  'member:view',
  'member:create',
  'member:edit',
  'holiday:create',
  'holiday:edit',
  'holiday:delete',
  'holiday:recalculate',
  'unavailability:view-team',
  'unavailability:create-team',
  'unavailability:edit-team',
  'unavailability:delete-team',
  'collective-vacation:create',
  'collective-vacation:edit',
  'collective-vacation:delete',
  'preference:view-team',
  'audit:view',
  'plugin:view',
  'plugin:install',
  'plugin:enable',
  'plugin:edit',
  'plugin:delete',
  'system-warning:view',
] as const;

/** Permissões dos papéis iniciais (matriz de docs/permissions.md); o Admin tem todas. */
export function permissionsFor(role: TestRole): string[] {
  if (role === 'admin') return [...CORE_PERMISSIONS];
  return [...{ manager: MANAGER, member: MEMBER, guest: GUEST }[role]];
}

const ROLE_NAMES: Record<TestRole, string> = {
  admin: 'Admin',
  manager: 'Gestor',
  member: 'Membro',
  guest: 'Convidado',
};

/** Resposta de `/auth/me`: papel e permissões da equipe ativa. */
export function meFor(role: TestRole, overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: '1',
    email: 'a@b.c',
    name: 'Ana Souza',
    phone: null,
    participatesInRotation: true,
    remindersEnabled: true,
    isMaster: false,
    activeRole: { id: `role-${role}`, name: ROLE_NAMES[role] },
    permissions: permissionsFor(role),
    ...overrides,
  };
}
