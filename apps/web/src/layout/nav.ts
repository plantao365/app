import type { PluginNavItem } from '@plantao365/web-sdk';
import { ACCESS } from '../auth/access';
import type { PermissionRequirement } from '../auth/permissions';

export type NavIcon =
  | 'calendar-check'
  | 'calendar-days'
  | 'repeat'
  | 'clock'
  | 'sliders'
  | 'settings'
  | 'users'
  | 'layers'
  | 'calendar-star'
  | 'plane'
  | 'shield'
  | 'key'
  | 'puzzle'
  | 'user';

export type NavGroup = 'schedule' | 'admin' | 'settings';

export interface NavItem {
  to: string;
  label: string;
  icon: NavIcon;
  /** Ícone de plugin: dados `d` de paths SVG, desenhados na mesma moldura dos nativos. */
  iconPaths?: string[];
  group: NavGroup;
  /** Permissão que mostra o item (uma lista vale como "ao menos uma"). */
  permission: PermissionRequirement;
}

export const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  schedule: 'Plantão',
  admin: 'Gestão',
  settings: 'Configuração',
};

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/my-schedule',
    label: 'Plantão',
    icon: 'calendar-check',
    group: 'schedule',
    permission: ACCESS.mySchedule,
  },
  {
    to: '/schedule',
    label: 'Calendário',
    icon: 'calendar-days',
    group: 'schedule',
    permission: ACCESS.calendar,
  },
  { to: '/swaps', label: 'Trocas', icon: 'repeat', group: 'schedule', permission: ACCESS.swaps },
  { to: '/balance', label: 'Saldo', icon: 'clock', group: 'schedule', permission: ACCESS.balance },
  {
    to: '/holidays',
    label: 'Feriados',
    icon: 'calendar-star',
    group: 'schedule',
    permission: ACCESS.holidays,
  },
  {
    to: '/schedule-admin',
    label: 'Escala',
    icon: 'sliders',
    group: 'admin',
    permission: ACCESS.scheduleAdmin,
  },
  { to: '/teams', label: 'Equipes', icon: 'layers', group: 'admin', permission: ACCESS.teams },
  { to: '/members', label: 'Membros', icon: 'users', group: 'admin', permission: ACCESS.members },
  {
    to: '/vacations',
    label: 'Férias',
    icon: 'plane',
    group: 'admin',
    permission: ACCESS.vacations,
  },
  { to: '/audit', label: 'Auditoria', icon: 'shield', group: 'admin', permission: ACCESS.audit },
  {
    to: '/settings',
    label: 'Parâmetros',
    icon: 'settings',
    group: 'settings',
    permission: ACCESS.parameters,
  },
  {
    to: '/plugins',
    label: 'Plugins',
    icon: 'puzzle',
    group: 'settings',
    permission: ACCESS.plugins,
  },
  { to: '/roles', label: 'Papéis', icon: 'shield', group: 'settings', permission: ACCESS.roles },
  {
    to: '/permissions',
    label: 'Permissões',
    icon: 'key',
    group: 'settings',
    permission: ACCESS.roles,
  },
];

/** Perfil não tem item no menu: abre pela foto/nome do usuário no rodapé. */
export const PROFILE_PATH = '/profile';

type Can = (requirement: PermissionRequirement) => boolean;

/** Itens visíveis: só os cuja permissão o usuário tem. A seção sem item visível some do menu. */
export const navItemsFor = (can: Can, extra: NavItem[] = []): NavItem[] =>
  [...NAV_ITEMS, ...extra].filter((item) => can(item.permission));

/** Rota inicial: a primeira tela do menu que o usuário pode abrir; sem nenhuma, a página inicial. */
export const firstAllowedPath = (can: Can): string => navItemsFor(can)[0]?.to ?? '/home';

/** Itens de menu declarados pelos plugins, em `/ext/<id>/<path>`. */
export const pluginNavItems = (
  plugins: { id: string; module: { nav?: PluginNavItem[] } | null }[],
): NavItem[] =>
  plugins.flatMap((p) =>
    (p.module?.nav ?? []).map((item) => ({
      to: `/ext/${p.id}${item.path ? `/${item.path}` : ''}`,
      label: item.label,
      icon: 'layers' as const,
      ...(item.icon && { iconPaths: item.icon }),
      group: item.group,
      permission: (item.permission ?? 'plugin:use') as PermissionRequirement,
    })),
  );
