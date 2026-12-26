import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  EmptyState,
  FilterBar,
  normalizeSearch,
  PageHeader,
  Pagination,
  usePagination,
} from '@plantao365/web-sdk';
import { usePermissions } from '../auth/usePermissions';
import { useLoad } from '../plugins-admin/useLoad';
import type { Role } from '../roles-admin/types';
import { API_TOKENS_NEW_PATH, apiTokenPath } from './paths';
import { formatTokenDate, STATUS_LABEL, statusOf, type ApiToken } from './types';

/** Aba "Integrações" do perfil: tokens de API. O cadastro e a revogação ficam em rotas próprias. */
export function ApiTokensList() {
  const { can } = usePermissions();
  const { data: all, error } = useLoad<ApiToken[]>('/api/api-tokens');
  // Excluído = revogado: o registro fica só no banco, para a auditoria.
  const data = useMemo(() => all?.filter((t) => !t.revokedAt) ?? null, [all]);
  const { data: roles } = useLoad<Role[]>('/api/roles');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const cta = can('api-token:create') ? (
    <Link to={API_TOKENS_NEW_PATH} className="btn primary">
      Novo token
    </Link>
  ) : undefined;

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return (data ?? []).filter(
      (t) =>
        (!term || normalizeSearch(t.name).includes(term)) && (!status || statusOf(t) === status),
    );
  }, [data, search, status]);

  const pager = usePagination(visible, `${search}|${status}`);
  const clear = () => {
    setSearch('');
    setStatus('');
  };

  return (
    <section>
      <PageHeader
        title="Tokens de API"
        description="Chaves para o Terraform e outras automações acessarem a API."
        action={cta}
      />
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {data === null && !error && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {data?.length === 0 && <EmptyState action={cta}>Nenhum token cadastrado.</EmptyState>}
      {data && data.length > 0 && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por nome"
            onClear={clear}
            clearable={Boolean(search || status)}
          >
            <select
              aria-label="Situação"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Qualquer situação</option>
              {Object.entries(STATUS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </FilterBar>
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Tokens de API">
                <thead>
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">Papel</th>
                    <th scope="col">Criado em</th>
                    <th scope="col">Expira em</th>
                    <th scope="col">Situação</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((t) => (
                    <tr key={t.id}>
                      <td>{t.name}</td>
                      <td>{roles?.find((r) => r.id === t.roleId)?.name ?? '—'}</td>
                      <td>{formatTokenDate(t.createdAt)}</td>
                      <td>{t.expiresAt ? formatTokenDate(t.expiresAt) : 'Nunca'}</td>
                      <td>{STATUS_LABEL[statusOf(t)]}</td>
                      <td className="ui-col-actions">
                        <Link
                          to={apiTokenPath(t.id)}
                          className="btn sm"
                          aria-label={`Editar ${t.name}`}
                        >
                          Editar
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            total={data.length}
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
