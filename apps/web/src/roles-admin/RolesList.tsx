import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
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
import { ROLES_NEW_PATH, rolePath } from './paths';
import { usageLabel, type Role } from './types';
import './roles-admin.css';

type Kind = '' | 'system' | 'custom';

/** Papéis cadastrados: busca por nome ou descrição, tipo e uso. O cadastro fica no formulário. */
export function RolesList() {
  const navigate = useNavigate();
  const { can } = usePermissions();
  const { data, error } = useLoad<Role[]>('/api/roles');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<Kind>('');

  const cta = can('role:create') ? (
    <Link to={ROLES_NEW_PATH} className="btn primary">
      Novo papel
    </Link>
  ) : undefined;

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return (data ?? []).filter(
      (r) =>
        (!term || normalizeSearch(`${r.name} ${r.description}`).includes(term)) &&
        (!kind || (kind === 'system') === (r.systemKey !== null)),
    );
  }, [data, search, kind]);

  const pager = usePagination(visible, `${search}|${kind}`);
  const clear = () => {
    setSearch('');
    setKind('');
  };

  return (
    <section>
      <PageHeader
        title="Papéis"
        description="Agrupamentos de permissões atribuídos aos membros de cada equipe."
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
      {data?.length === 0 && <EmptyState action={cta}>Nenhum papel cadastrado.</EmptyState>}
      {data && data.length > 0 && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por nome ou descrição"
            onClear={clear}
            clearable={Boolean(search || kind)}
          >
            <select
              aria-label="Tipo"
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind)}
            >
              <option value="">Qualquer tipo</option>
              <option value="system">Papéis de sistema</option>
              <option value="custom">Papéis cadastrados</option>
            </select>
          </FilterBar>
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Papéis">
                <thead>
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Permissões</th>
                    <th scope="col">Em uso</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => void navigate(rolePath(r.id))}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        {r.name}
                        {r.systemKey && <span className="roles-badge">Sistema</span>}
                        {r.isDefault && <span className="roles-badge">Padrão</span>}
                      </td>
                      <td>{r.description || <span className="muted">—</span>}</td>
                      <td>{r.permissions.length}</td>
                      <td>{usageLabel(r.usageCount)}</td>
                      <td className="ui-col-actions">
                        <Link
                          to={rolePath(r.id)}
                          className="btn sm"
                          aria-label={`Editar ${r.name}`}
                          onClick={(ev) => ev.stopPropagation()}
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
