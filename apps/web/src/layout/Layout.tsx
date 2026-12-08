import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { APP_NAME } from '@plantao365/shared';
import { useAuth } from '../auth/AuthContext';
import { ACCESS } from '../auth/access';
import { usePermissions } from '../auth/usePermissions';
import { TeamProvider, useTeam } from '../team/TeamContext';
import { effectiveTheme, setTheme, type Theme } from '../theme';
import { Avatar } from './Avatar';
import { ConfigWarningsBanner } from './ConfigWarningsBanner';
import { BrandMark, Icon } from './icons';
import { VersionInfo } from './VersionInfo';
import { PROFILE_PATH, navGroupsFor, navItemsFor, pluginNavItems, type NavGroup } from './nav';
import { PluginProvider, usePlugins } from '../plugins/PluginContext';

const COLLAPSED_KEY = 'plantao365-nav-collapsed';

/** Seções recolhidas do menu, lembradas neste navegador. */
function useCollapsedGroups() {
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const toggle = (group: NavGroup) => {
    const next = collapsed.includes(group)
      ? collapsed.filter((g) => g !== group)
      : [...collapsed, group];
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento (modo privado): vale só nesta sessão.
    }
  };
  return [collapsed, toggle] as const;
}

function ThemeToggle() {
  const [theme, setCurrent] = useState<Theme>(effectiveTheme);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={next === 'light' ? 'Usar tema claro' : 'Usar tema escuro'}
      title={next === 'light' ? 'Tema claro' : 'Tema escuro'}
      onClick={() => {
        setTheme(next);
        setCurrent(next);
      }}
    >
      <Icon name={theme === 'dark' ? 'sun-mode' : 'moon'} />
    </button>
  );
}

/** Só escolhe a equipe exibida; o cadastro (CRUD) fica na página Equipes. */
function TeamSwitcher() {
  const { teams, activeTeam, select } = useTeam();

  if (teams.length === 0) return null;
  if (teams.length === 1 && activeTeam) {
    return (
      <div className="team-switch">
        <span className="team-label">Equipe</span>
        <span className="team-single">{activeTeam.name}</span>
      </div>
    );
  }

  return (
    <div className="team-switch">
      <label className="team-label" htmlFor="team-select">
        Equipe
      </label>
      <div className="team-row">
        <select
          id="team-select"
          value={activeTeam?.id ?? ''}
          onChange={(e) => select(e.target.value)}
        >
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function Layout() {
  return (
    <TeamProvider>
      <PluginProvider>
        <LayoutShell />
      </PluginProvider>
    </TeamProvider>
  );
}

function LayoutShell() {
  const { user, logout } = useAuth();
  const { activeTeam, loading } = useTeam();
  const { can, activeRole } = usePermissions();
  const { plugins, navGroups } = usePlugins();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [collapsed, toggleGroup] = useCollapsedGroups();

  // Esc fecha o drawer no mobile.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!user) return null;
  // Sem as permissões da equipe ativa (carga inicial ou troca de equipe) não há menu: nenhum item
  // proibido pisca na tela.
  const items = loading ? [] : navItemsFor(can, pluginNavItems(plugins, navGroups));
  const roleLabel = loading ? '' : user.isMaster ? 'Master' : (activeRole?.name ?? 'Convidado');
  const hasProfile = can(ACCESS.profile);
  const current = pathname.startsWith(PROFILE_PATH)
    ? { label: 'Perfil' }
    : items.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));

  return (
    <>
      {!loading && can('system-warning:view') && <ConfigWarningsBanner />}
      <div className="app">
        <a className="skip-link" href="#conteudo">
          Ir para o conteúdo
        </a>
        <aside id="sidebar" className={open ? 'sidebar open' : 'sidebar'}>
          <div className="sidebar-head">
            <Link to="/home" className="brand" onClick={() => setOpen(false)}>
              <BrandMark />
              {APP_NAME}
            </Link>
            <button
              type="button"
              className="icon-btn sidebar-close"
              aria-label="Fechar menu"
              onClick={() => setOpen(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          {loading ? (
            <div className="sidebar-nav" aria-busy="true" />
          ) : (
            <nav
              aria-label="Principal"
              className="sidebar-nav"
              // Só navegar fecha o drawer no mobile; recolher seção mantém aberto.
              onClick={(e) => (e.target as Element).closest('a') && setOpen(false)}
            >
              {navGroupsFor(navGroups).map(({ id: group, label: groupLabel }) => {
                const groupItems = items.filter((item) => item.group === group);
                if (groupItems.length === 0) return null;
                const expanded = !collapsed.includes(group);
                return (
                  <div key={group} className="nav-group">
                    <button
                      type="button"
                      className="nav-group-toggle"
                      aria-expanded={expanded}
                      aria-controls={`nav-${group}`}
                      onClick={() => toggleGroup(group)}
                    >
                      {groupLabel}
                      <Icon name="chevron" size={14} />
                    </button>
                    <ul id={`nav-${group}`} hidden={!expanded}>
                      {groupItems.map((item) => (
                        <li key={item.to}>
                          <NavLink to={item.to}>
                            <Icon name={item.icon} paths={item.iconPaths} />
                            {item.label}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </nav>
          )}
          <TeamSwitcher />
          <div className="sidebar-foot">
            <NavLink
              to={hasProfile ? PROFILE_PATH : (items[0]?.to ?? '/home')}
              className="who-link"
              title={hasProfile ? 'Meu perfil' : user.email}
              onClick={() => setOpen(false)}
            >
              <Avatar userId={user.id} name={user.name} />
              <span className="who">
                <span className="who-name">{user.name}</span>
                <span className="who-role">{roleLabel}</span>
              </span>
            </NavLink>
            <ThemeToggle />
            <button type="button" className="btn sm" onClick={() => void logout()}>
              Sair
            </button>
          </div>
          {!loading && can('system-version:view') && <VersionInfo />}
        </aside>
        {open && <div className="scrim" aria-hidden="true" onClick={() => setOpen(false)} />}
        <div className="main-col">
          <header className="topbar">
            <button
              type="button"
              className="icon-btn menu-toggle"
              aria-label="Abrir menu"
              aria-expanded={open}
              aria-controls="sidebar"
              onClick={() => setOpen((v) => !v)}
            >
              <Icon name="menu" />
            </button>
            <span className="crumb">
              <span className="crumb-root">{APP_NAME}</span>
              {current && (
                <>
                  <span className="crumb-sep" aria-hidden="true">
                    /
                  </span>
                  <span className="crumb-current">{current.label}</span>
                </>
              )}
            </span>
          </header>
          <main id="conteudo" className="content" tabIndex={-1}>
            {loading ? null : <Outlet key={activeTeam?.id ?? 'none'} />}
          </main>
        </div>
      </div>
    </>
  );
}
