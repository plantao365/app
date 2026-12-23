import { usePermissions } from '../auth/usePermissions';
import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTeam } from '../team/TeamContext';
import { TeamAvatar } from '../team/TeamAvatar';
import { TEAMS_NEW_PATH, teamMembersPath, teamPath } from '../team/paths';
import {
  EmptyState,
  FilterBar,
  normalizeSearch,
  PageHeader,
  Pagination,
  usePagination,
} from '@plantao365/web-sdk';
import '../team/teams.css';

type DashboardFilter = '' | 'with' | 'without';

/** Relógio ao lado de quem ainda não aceitou o convite. */
function PendingIcon() {
  return (
    <span
      className="teams-pending"
      role="img"
      aria-label="Convite pendente"
      title="Convite pendente"
    >
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor">
        <circle cx="8" cy="8" r="6.25" strokeWidth="1.5" />
        <path d="M8 4.5V8l2.25 1.5" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** Listagem das equipes; cadastro, edição e exclusão ficam no formulário. */
export function TeamsPage() {
  const { teams, activeTeam, loading } = useTeam();
  const [search, setSearch] = useState('');
  const [dashboard, setDashboard] = useState<DashboardFilter>('');

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return teams.filter(
      (t) =>
        (!term ||
          normalizeSearch(
            `${t.name} ${[...(t.managers ?? []), ...(t.pendingManagers ?? [])].join(' ')}`,
          ).includes(term)) &&
        (!dashboard || (dashboard === 'with') === Boolean(t.dashboardUrl)),
    );
  }, [teams, search, dashboard]);

  const pager = usePagination(visible, [search, dashboard].join('|'));
  const clear = () => {
    setSearch('');
    setDashboard('');
  };

  const { can } = usePermissions();
  const canEdit = can('team:edit');
  const cta = can('team:create') ? (
    <Link to={TEAMS_NEW_PATH} className="btn primary">
      Nova equipe
    </Link>
  ) : undefined;

  return (
    <section>
      <PageHeader
        title="Equipes"
        description="Dados, dashboard e membros de cada equipe."
        action={teams.length > 0 ? cta : undefined}
      />
      {loading && teams.length === 0 && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {!loading && teams.length === 0 && (
        <EmptyState action={cta}>Nenhuma equipe cadastrada. Crie a primeira equipe.</EmptyState>
      )}
      {teams.length > 0 && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por equipe ou gestor"
            onClear={clear}
            clearable={Boolean(search || dashboard)}
          >
            <select
              aria-label="Dashboard"
              value={dashboard}
              onChange={(e) => setDashboard(e.target.value as DashboardFilter)}
            >
              <option value="">Com ou sem dashboard</option>
              <option value="with">Com dashboard</option>
              <option value="without">Sem dashboard</option>
            </select>
          </FilterBar>
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Equipes">
                <thead>
                  <tr>
                    <th scope="col">Equipe</th>
                    <th scope="col">Gestor</th>
                    <th scope="col">Dashboard</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((t) => (
                    <tr key={t.id}>
                      <th scope="row">
                        <span className="teams-name-cell">
                          <TeamAvatar name={t.name} avatar={t.avatar} />
                          <span>{t.name}</span>
                          {t.id === activeTeam?.id && (
                            <span className="teams-badge">Em exibição</span>
                          )}
                        </span>
                      </th>
                      <td>
                        {t.managers?.length || t.pendingManagers?.length ? (
                          <>
                            {t.managers?.join(', ')}
                            {t.pendingManagers?.map((name, i) => (
                              <Fragment key={i}>
                                {(i > 0 || Boolean(t.managers?.length)) && ', '}
                                {name}
                                <PendingIcon />
                              </Fragment>
                            ))}
                          </>
                        ) : (
                          <span className="muted">Sem gestor</span>
                        )}
                      </td>
                      <td>
                        {t.dashboardUrl ? (
                          <a
                            href={t.dashboardUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Abrir dashboard de ${t.name}`}
                          >
                            Abrir dashboard
                          </a>
                        ) : (
                          <span className="muted">Sem dashboard</span>
                        )}
                      </td>
                      <td className="ui-col-actions">
                        {can('team-member:view') && (
                          <Link
                            to={teamMembersPath(t.id)}
                            className="btn sm"
                            aria-label={`Membros de ${t.name}`}
                          >
                            Membros
                          </Link>
                        )}{' '}
                        {canEdit && (
                          <Link
                            to={teamPath(t.id)}
                            className="btn sm"
                            aria-label={`Editar ${t.name}`}
                          >
                            Editar
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            total={teams.length}
            filtered={visible.length}
            page={pager.page}
            pages={pager.pages}
            pageSize={pager.pageSize}
            onPage={pager.setPage}
            onPageSize={pager.setPageSize}
          />
        </>
      )}
    </section>
  );
}
