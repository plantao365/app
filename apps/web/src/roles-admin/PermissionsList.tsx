import { useMemo, useState } from 'react';
import {
  FilterBar,
  normalizeSearch,
  PageHeader,
  Pagination,
  usePagination,
} from '@plantao365/web-sdk';
import { useLoad } from '../plugins-admin/useLoad';
import { flattenCatalog, sourceLabel, type PermissionGroup, type Role } from './types';
import './roles-admin.css';

/** Catálogo de permissões (somente leitura): recurso, ação, origem e os papéis que a usam. */
export function PermissionsList() {
  const catalog = useLoad<PermissionGroup[]>('/api/permissions');
  const roles = useLoad<Role[]>('/api/roles');
  const [search, setSearch] = useState('');
  const [resource, setResource] = useState('');
  const [source, setSource] = useState('');

  const items = useMemo(() => flattenCatalog(catalog.data ?? []), [catalog.data]);
  const resources = useMemo(() => [...new Set(items.map((p) => p.resource))].sort(), [items]);
  const sources = useMemo(() => [...new Set(items.map((p) => p.source))], [items]);

  const rolesOf = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const r of roles.data ?? []) {
      for (const key of r.permissions) map.set(key, [...(map.get(key) ?? []), r.name]);
    }
    return map;
  }, [roles.data]);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return items.filter(
      (p) =>
        (!term || normalizeSearch(`${p.key} ${p.label} ${p.description}`).includes(term)) &&
        (!resource || p.resource === resource) &&
        (!source || p.source === source),
    );
  }, [items, search, resource, source]);

  const pager = usePagination(visible, `${search}|${resource}|${source}`);
  const clear = () => {
    setSearch('');
    setResource('');
    setSource('');
  };
  const error = catalog.error ?? roles.error;
  const loading = (catalog.data === null || roles.data === null) && !error;

  return (
    <section>
      <PageHeader
        title="Permissões"
        description="Catálogo das permissões do sistema e dos plugins, e os papéis que as concedem."
      />
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {!error && catalog.data && roles.data && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por permissão ou descrição"
            onClear={clear}
            clearable={Boolean(search || resource || source)}
          >
            <select
              aria-label="Recurso"
              value={resource}
              onChange={(e) => setResource(e.target.value)}
            >
              <option value="">Qualquer recurso</option>
              {resources.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <select aria-label="Origem" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">Qualquer origem</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
            </select>
          </FilterBar>
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Permissões">
                <thead>
                  <tr>
                    <th scope="col">Recurso</th>
                    <th scope="col">Ação</th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Origem</th>
                    <th scope="col">Papéis</th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((p) => (
                    <tr key={p.key}>
                      <td>{p.resource}</td>
                      <td>
                        {p.action}
                        <span className="muted block">{p.key}</span>
                      </td>
                      <td>{p.description || p.label}</td>
                      <td>{sourceLabel(p.source)}</td>
                      <td>
                        {(rolesOf.get(p.key) ?? []).join(', ') || <span className="muted">—</span>}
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
