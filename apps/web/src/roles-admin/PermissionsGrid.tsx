import { useEffect, useMemo, useRef, useState } from 'react';
import { FilterBar, normalizeSearch, Pagination, usePagination } from '@plantao365/web-sdk';
import { flattenCatalog, sourceLabel, type PermissionGroup } from './types';
import './roles-admin.css';

/** Checkbox do cabeçalho: marca/desmarca todas as permissões filtradas; "parcial" quando só algumas. */
function SelectAll({
  keys,
  selected,
  disabled,
  onToggle,
}: {
  keys: string[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (keys: string[], on: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const count = keys.filter((k) => selected.has(k)).length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && count < keys.length;
  }, [count, keys.length]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Marcar todas as permissões filtradas"
      checked={keys.length > 0 && count === keys.length}
      disabled={disabled || keys.length === 0}
      onChange={(e) => onToggle(keys, e.target.checked)}
    />
  );
}

/**
 * Grid de permissões do papel: ação, descrição, recurso e origem, com filtros e paginação.
 * A marcação vive no formulário; a paginação só muda o que é exibido.
 */
export function PermissionsGrid({
  catalog,
  selected,
  disabled,
  onToggle,
}: {
  catalog: PermissionGroup[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (keys: string[], on: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [resource, setResource] = useState('');
  const [source, setSource] = useState('');

  const items = useMemo(() => flattenCatalog(catalog), [catalog]);
  const resources = useMemo(() => [...new Set(items.map((p) => p.resource))].sort(), [items]);
  const sources = useMemo(() => [...new Set(items.map((p) => p.source))], [items]);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return items.filter(
      (p) =>
        (!term ||
          normalizeSearch(`${p.key} ${p.label} ${p.description} ${p.resource}`).includes(term)) &&
        (!resource || p.resource === resource) &&
        (!source || p.source === source),
    );
  }, [items, search, resource, source]);

  const pager = usePagination(visible, `${search}|${resource}|${source}`);
  const visibleKeys = useMemo(() => visible.map((p) => p.key), [visible]);
  const clear = () => {
    setSearch('');
    setResource('');
    setSource('');
  };
  const markedCount = items.filter((p) => selected.has(p.key)).length;

  return (
    <div
      onKeyDown={(e) => {
        // Enter na busca não pode enviar o formulário do papel.
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault();
      }}
    >
      <FilterBar
        search={search}
        onSearch={setSearch}
        placeholder="Buscar por ação, recurso ou descrição"
        onClear={clear}
        clearable={Boolean(search || resource || source)}
      >
        <select aria-label="Recurso" value={resource} onChange={(e) => setResource(e.target.value)}>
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
          <table className="ui-table" aria-label="Permissões do papel">
            <thead>
              <tr>
                <th scope="col" className="roles-check-col">
                  <SelectAll
                    keys={visibleKeys}
                    selected={selected}
                    disabled={disabled}
                    onToggle={onToggle}
                  />
                </th>
                <th scope="col">Ação</th>
                <th scope="col">Descrição</th>
                <th scope="col">Recurso</th>
                <th scope="col">Origem</th>
              </tr>
            </thead>
            <tbody>
              {pager.slice.map((p) => (
                <tr key={p.key}>
                  <td className="roles-check-col">
                    <input
                      type="checkbox"
                      aria-label={`${p.label} (${p.key})`}
                      checked={selected.has(p.key)}
                      disabled={disabled}
                      onChange={(e) => onToggle([p.key], e.target.checked)}
                    />
                  </td>
                  <td>
                    {p.label}
                    <code className="muted block">{p.key}</code>
                  </td>
                  <td>{p.description || <span className="muted">—</span>}</td>
                  <td>{p.resource}</td>
                  <td>{sourceLabel(p.source)}</td>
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
        noun={['permissão', 'permissões']}
      />
      <p className="muted" role="status">
        {markedCount} de {items.length} permissões marcadas.
      </p>
    </div>
  );
}
