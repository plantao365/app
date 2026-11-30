import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Breadcrumb,
  EmptyState,
  FilterBar,
  normalizeSearch,
  PageHeader,
  Pagination,
  usePagination,
} from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { Avatar } from '../layout/Avatar';
import { useRoleOptions } from '../members/RoleSelect';
import { describeError, ROLE_OPTIONS } from '../members/types';
import type { Team } from './TeamContext';
import { TeamScope, membersCrumbs } from './TeamMembersPage';
import { teamMemberPath, teamMembersNewPath } from './paths';
import { InvitationStatusBadge } from './InvitationStatusBadge';
import { STATUS_OPTIONS, formatJoinedAt, roleLabel, sortTeamMembers } from './team-member-types';
import type { InvitationStatus, TeamMember } from './team-member-types';
import './teams.css';

type RotationFilter = '' | 'in' | 'out';
type StatusFilter = '' | InvitationStatus;

/** Membros de uma equipe: papel e rodízio são definidos por equipe, no formulário do membro. */
export function TeamMembersList() {
  return (
    <TeamScope tail="Membros">{(team) => <TeamMembersTable key={team.id} team={team} />}</TeamScope>
  );
}

function TeamMembersTable({ team }: { team: Team }) {
  const navigate = useNavigate();
  const [items, setItems] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  // Id do papel cadastrado ou, sem acesso à lista de papéis, 'manager'/'member'.
  const [role, setRole] = useState('');
  const [rotation, setRotation] = useState<RotationFilter>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const roles = useRoleOptions();
  const { can } = usePermissions();
  const canLink = can('team-member:edit');
  const action = can(['team-member:edit', 'team-member:delete']) ? 'Editar' : 'Ver';
  const roleOptions = roles ? roles.map((r) => ({ value: r.id, label: r.name })) : ROLE_OPTIONS;

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<TeamMember[]>(`/api/teams/${team.id}/members`, controller.signal)
      .then((list) => setItems(sortTeamMembers(list)))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(describeError(err, 'Não foi possível carregar os membros da equipe.'));
        }
      });
    return () => controller.abort();
  }, [team.id]);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return (items ?? []).filter(
      (m) =>
        (!term || normalizeSearch(`${m.name} ${m.email}`).includes(term)) &&
        (!role || m.roleId === role || m.role === role) &&
        (!rotation || (rotation === 'in') === m.participatesInRotation) &&
        (!status || m.status === status),
    );
  }, [items, search, role, rotation, status]);

  const pager = usePagination(visible, [search, role, rotation, status].join('|'));
  const clear = () => {
    setSearch('');
    setRole('');
    setRotation('');
    setStatus('');
  };

  const resend = async (m: TeamMember) => {
    setBusyId(m.id);
    try {
      const saved = await api.post<TeamMember>(
        `/api/teams/${team.id}/members/${m.id}/resend-invitation`,
        undefined,
        { successMessage: `Convite reenviado para ${m.name}.` },
      );
      setItems((prev) =>
        prev ? prev.map((x) => (x.id === m.id ? { ...x, status: saved.status } : x)) : prev,
      );
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      setBusyId(null);
    }
  };

  const cta = canLink ? (
    <Link to={teamMembersNewPath(team.id)} className="btn primary">
      Vincular membro
    </Link>
  ) : undefined;

  return (
    <section>
      <Breadcrumb crumbs={[...membersCrumbs(team).slice(0, 2), { label: 'Membros' }]} />
      <PageHeader
        title={`Membros de ${team.name}`}
        description="Papel e rodízio são definidos por equipe."
        action={items && items.length > 0 ? cta : undefined}
      />
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {items === null && !error && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {items?.length === 0 && (
        <EmptyState action={cta}>
          Nenhum membro vinculado. Vincule as pessoas que participam desta equipe.
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por nome ou e-mail"
            onClear={clear}
            clearable={Boolean(search || role || rotation || status)}
          >
            <select aria-label="Papel" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">Qualquer papel</option>
              {roleOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Rodízio"
              value={rotation}
              onChange={(e) => setRotation(e.target.value as RotationFilter)}
            >
              <option value="">Qualquer rodízio</option>
              <option value="in">No rodízio</option>
              <option value="out">Fora do rodízio</option>
            </select>
            <select
              aria-label="Convite"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusFilter)}
            >
              <option value="">Qualquer convite</option>
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FilterBar>
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label={`Membros de ${team.name}`}>
                <thead>
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">E-mail</th>
                    <th scope="col">Papel</th>
                    <th scope="col">Rodízio</th>
                    <th scope="col">Convite</th>
                    <th scope="col">Ingresso</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((m) => (
                    <tr
                      key={m.id}
                      className={m.active ? undefined : 'members-inactive'}
                      onClick={() => void navigate(teamMemberPath(team.id, m.id))}
                      style={{ cursor: 'pointer' }}
                    >
                      <th scope="row">
                        <span className="teams-name-cell">
                          <Avatar userId={m.id} name={m.name} />
                          <span>{m.name}</span>
                          {!m.active && <span className="teams-badge">Inativo</span>}
                        </span>
                      </th>
                      <td>{m.email}</td>
                      <td>{roleLabel(m, roles)}</td>
                      <td>{m.participatesInRotation ? 'Participa' : 'Fora do rodízio'}</td>
                      <td>
                        <InvitationStatusBadge status={m.status} />
                      </td>
                      <td>{formatJoinedAt(m.joinedAt)}</td>
                      <td className="ui-col-actions">
                        {canLink && m.status !== 'accepted' && (
                          <button
                            type="button"
                            className="btn sm"
                            disabled={busyId === m.id}
                            aria-label={`Reenviar convite para ${m.name}`}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              void resend(m);
                            }}
                          >
                            Reenviar convite
                          </button>
                        )}
                        <Link
                          to={teamMemberPath(team.id, m.id)}
                          className="btn sm"
                          aria-label={`${action} ${m.name}`}
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          {action}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            total={items.length}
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
