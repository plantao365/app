import { useEffect, useMemo, useRef, useState } from 'react';
import { FilterBar, normalizeSearch } from '@plantao365/web-sdk';
import {
  flattenCatalog,
  sourceLabel,
  usageLabel,
  type FlatPermission,
  type PermissionGroup,
  type Role,
} from './types';
import './roles-admin.css';

const COLUMNS_KEY = 'plantao365.permissions.roleColumns';
const DEFAULT_COLUMNS = 5;

/** Papéis de sistema primeiro, depois os mais usados: são as colunas iniciais. */
export function defaultColumns(roles: Role[]): string[] {
  return [...roles]
    .sort(
      (a, b) =>
        Number(Boolean(b.systemKey)) - Number(Boolean(a.systemKey)) || b.usageCount - a.usageCount,
    )
    .slice(0, DEFAULT_COLUMNS)
    .map((r) => r.id);
}

function loadColumns(roles: Role[]): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? 'null');
    if (Array.isArray(saved)) {
      const ids = new Set(roles.map((r) => r.id));
      return saved.filter((id): id is string => typeof id === 'string' && ids.has(id));
    }
  } catch {
    // preferência ilegível: usa o padrão
  }
  return defaultColumns(roles);
}

function Granted({ on }: { on: boolean }) {
  return on ? (
    <span className="roles-yes" role="img" aria-label="Concede">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m5 12.5 4.5 4.5L19 7" />
      </svg>
    </span>
  ) : (
    <span className="roles-no" role="img" aria-label="Não concede">
      —
    </span>
  );
}

/** Seletor das colunas de papel exibidas na matriz (a escolha fica no navegador). */
function ColumnsPicker({
  roles,
  shown,
  onChange,
}: {
  roles: Role[];
  shown: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const set = new Set(shown);
  return (
    <div className="roles-picker" ref={ref}>
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        Papéis exibidos ({shown.length}/{roles.length})
      </button>
      {open && (
        <div className="roles-picker-pop" role="group" aria-label="Papéis exibidos">
          <div className="roles-picker-quick">
            <button type="button" onClick={() => onChange(roles.map((r) => r.id))}>
              Todos
            </button>
            <button type="button" onClick={() => onChange(defaultColumns(roles))}>
              Padrão
            </button>
            <button type="button" onClick={() => onChange([])}>
              Limpar
            </button>
          </div>
          {roles.map((r) => (
            <label key={r.id} className="ui-choice">
              <input
                type="checkbox"
                checked={set.has(r.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? roles.filter((x) => set.has(x.id) || x.id === r.id).map((x) => x.id)
                      : shown.filter((id) => id !== r.id),
                  )
                }
              />
              {r.name}
              <small className="muted">{r.systemKey ? 'sistema' : usageLabel(r.usageCount)}</small>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Catálogo de permissões (somente leitura) em matriz permissão x papel, agrupado por recurso.
 * Sem paginação: os grupos recolhíveis fazem esse papel.
 */
export function PermissionsMatrix({
  catalog,
  roles,
}: {
  catalog: PermissionGroup[];
  roles: Role[];
}) {
  const [search, setSearch] = useState('');
  const [resource, setResource] = useState('');
  const [source, setSource] = useState('');
  const [roleId, setRoleId] = useState('');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<string[]>(() => loadColumns(roles));

  const items = useMemo(() => flattenCatalog(catalog), [catalog]);
  const resources = useMemo(() => [...new Set(items.map((p) => p.resource))].sort(), [items]);
  const sources = useMemo(() => [...new Set(items.map((p) => p.source))], [items]);
  const grants = useMemo(() => new Map(roles.map((r) => [r.id, new Set(r.permissions)])), [roles]);
  const columns = useMemo(() => roles.filter((r) => shown.includes(r.id)), [roles, shown]);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return items.filter(
      (p) =>
        (!term || normalizeSearch(`${p.key} ${p.label} ${p.description}`).includes(term)) &&
        (!resource || p.resource === resource) &&
        (!source || p.source === source) &&
        (!roleId || grants.get(roleId)?.has(p.key)),
    );
  }, [items, search, resource, source, roleId, grants]);

  const groups = useMemo(() => {
    const map = new Map<string, { resource: string; source: string; items: FlatPermission[] }>();
    for (const p of visible) {
      const id = `${p.source}|${p.resource}`;
      const g = map.get(id) ?? { resource: p.resource, source: p.source, items: [] };
      g.items.push(p);
      map.set(id, g);
    }
    return [...map.entries()].map(([id, g]) => ({ id, ...g }));
  }, [visible]);

  const changeColumns = (ids: string[]) => {
    setShown(ids);
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(ids));
    } catch {
      // sem armazenamento: vale só nesta sessão
    }
  };
  const toggle = (id: string) => {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    setClosed(next);
  };
  const allClosed = groups.length > 0 && groups.every((g) => closed.has(g.id));
  const clear = () => {
    setSearch('');
    setResource('');
    setSource('');
    setRoleId('');
  };

  return (
    <>
      <FilterBar
        search={search}
        onSearch={setSearch}
        placeholder="Buscar por permissão ou descrição"
        onClear={clear}
        clearable={Boolean(search || resource || source || roleId)}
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
        <select aria-label="Papel" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
          <option value="">Qualquer papel</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <ColumnsPicker roles={roles} shown={shown} onChange={changeColumns} />
        <button
          type="button"
          className="btn"
          disabled={groups.length === 0}
          onClick={() => setClosed(allClosed ? new Set() : new Set(groups.map((g) => g.id)))}
        >
          {allClosed ? 'Expandir tudo' : 'Recolher tudo'}
        </button>
      </FilterBar>

      {visible.length === 0 ? (
        <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
      ) : (
        <div className="ui-table-wrap roles-matrix-wrap">
          <table className="ui-table roles-matrix" aria-label="Permissões por papel">
            <thead>
              <tr>
                <th scope="col" className="roles-stick">
                  Permissão
                </th>
                <th scope="col" className="roles-desc">
                  Descrição
                </th>
                {columns.map((r) => (
                  <th key={r.id} scope="col" className="roles-col">
                    <button
                      type="button"
                      title={`${r.name}: mostrar só o que concede`}
                      aria-pressed={roleId === r.id}
                      onClick={() => setRoleId(roleId === r.id ? '' : r.id)}
                    >
                      {r.name}
                    </button>
                    <small className="muted">{usageLabel(r.usageCount)}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const isClosed = closed.has(g.id);
                return [
                  <tr key={g.id} className="roles-group">
                    <th scope="rowgroup" className="roles-stick">
                      <button type="button" aria-expanded={!isClosed} onClick={() => toggle(g.id)}>
                        <svg
                          className="roles-chev"
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                        {g.resource}
                        <span className="muted">{g.items.length}</span>
                      </button>
                    </th>
                    <td>
                      <span className={g.source === 'core' ? 'ui-tag' : 'ui-tag roles-tag-plugin'}>
                        {sourceLabel(g.source)}
                      </span>
                    </td>
                    {columns.map((r) => (
                      <td key={r.id} className="roles-col muted">
                        {g.items.filter((p) => grants.get(r.id)?.has(p.key)).length}/
                        {g.items.length}
                      </td>
                    ))}
                  </tr>,
                  ...(isClosed
                    ? []
                    : g.items.map((p) => (
                        <tr key={p.key}>
                          <td className="roles-stick">
                            {p.action}
                            <code className="muted block">{p.key}</code>
                          </td>
                          <td className="roles-desc">{p.description || p.label}</td>
                          {columns.map((r) => (
                            <td key={r.id} className="roles-col">
                              <Granted on={Boolean(grants.get(r.id)?.has(p.key))} />
                            </td>
                          ))}
                        </tr>
                      ))),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="ui-count">
        {visible.length} de {items.length} registros
      </p>
      {columns.length === 0 && (
        <p className="muted">
          Nenhum papel exibido. Use "Papéis exibidos" para escolher as colunas.
        </p>
      )}
    </>
  );
}
