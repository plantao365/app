import type { PermissionKey } from './permissions';

/**
 * Permissões que abrem cada área do app. Uma lista vale como "ao menos uma". Usadas pelo menu
 * (`layout/nav.ts`), pelas rotas (`App.tsx`) e pelas abas, para os três nunca discordarem.
 */
export const ACCESS = {
  calendar: ['schedule:view'],
  mySchedule: ['schedule:view-own'],
  swaps: ['swap:view-own', 'swap:view-team'],
  balance: ['balance:view-own', 'balance:view-team'],
  profile: ['profile:edit', 'preference:view-own', 'unavailability:view-own'],
  scheduleAdmin: [
    'schedule:view-draft',
    'schedule:create',
    'schedule:edit',
    'schedule:publish',
    'schedule:delete',
    'work-hours:edit',
    'shift-exception:edit',
    'shift-exception:delete',
  ],
  scheduleAdminSchedules: [
    'schedule:view-draft',
    'schedule:create',
    'schedule:edit',
    'schedule:publish',
    'schedule:delete',
  ],
  scheduleEditor: ['schedule:view-draft', 'schedule:edit', 'schedule:publish', 'schedule:delete'],
  workHoursEdit: ['work-hours:edit'],
  shiftExceptions: ['shift-exception:edit', 'shift-exception:delete'],
  teams: ['team:create', 'team:edit', 'team:delete', 'team-member:view'],
  members: ['member:view'],
  holidays: ['holiday:view'],
  vacations: ['unavailability:view-team'],
  vacationForm: [
    'unavailability:create-team',
    'unavailability:edit-team',
    'collective-vacation:create',
    'collective-vacation:edit',
  ],
  ownUnavailabilityForm: ['unavailability:create-own', 'unavailability:edit-own'],
  audit: ['audit:view'],
  parameters: ['parameter:view', 'parameter:edit'],
  parameterEdit: ['parameter:edit'],
  plugins: ['plugin:view'],
  pluginInstall: ['plugin:install'],
  roles: ['role:view'],
  roleCreate: ['role:create'],
} as const satisfies Record<string, readonly PermissionKey[]>;
