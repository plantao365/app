import { useState } from 'react';
import { normalizeSearch } from '@plantao365/web-sdk';
import { isRead, RESOURCE_LABEL, type ApiTokenPermission } from './types';

type Level = 'none' | 'read' | 'all' | 'custom';

interface Props {
  /** Só o que pode ser concedido nas equipes escolhidas. */
  available: ApiTokenPermission[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}

const levelOf = (items: ApiTokenPermission[], selected: ReadonlySet<string>): Level => {
  const on = items.filter((p) => selected.has(p.key));
  if (on.length === 0) return 'none';
  if (on.length === items.length && !items.every(isRead)) return 'all';
  const reads = items.filter(isRead);
  return on.length === reads.length && on.every(isRead) ? 'read' : 'custom';
};

const groupsOf = (permissions: ApiTokenPermission[]) =>
  [...new Set(permissions.map((p) => p.resource))]
    .map((resource) => ({
      resource,
      label: RESOURCE_LABEL[resource] ?? resource,
      items: permissions.filter((p) => p.resource === resource),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));

/** Um seletor de acesso por assunto, com as permissões uma a uma em "Detalhar". */
export function PermissionPicker({ available, selected, onChange }: Props) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const term = normalizeSearch(search);
  const visible = groupsOf(available).filter(
    (g) =>
      !term ||
      normalizeSearch(`${g.label} ${g.items.map((p) => p.label).join(' ')}`).includes(term),
  );

  const set = (items: ApiTokenPermission[], on: (p: ApiTokenPermission) => boolean) => {
    const next = new Set(selected);
    for (const p of items) {
      if (on(p)) next.add(p.key);
      else next.delete(p.key);
    }
    onChange(next);
  };
  const toggle = (resource: string) => {
    const next = new Set(open);
    if (!next.delete(resource)) next.add(resource);
    setOpen(next);
  };

  return (
    <div>
      <div className="token-perm-tools">
        <button
          type="button"
          className="btn sm"
          onClick={() => set(available, (p) => isRead(p) || selected.has(p.key))}
        >
          Marcar toda a leitura
        </button>
        <button type="button" className="btn sm" onClick={() => onChange(new Set())}>
          Limpar
        </button>
        <input
          type="search"
          aria-label="Buscar permissão"
          placeholder="Buscar permissão"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {visible.map(({ resource, label, items }) => {
        const level = levelOf(items, selected);
        const count = items.filter((p) => selected.has(p.key)).length;
        const reads = items.some(isRead);
        const writes = items.some((p) => !isRead(p));
        return (
          <div key={resource} className="token-perm-group">
            <div className="token-perm-row">
              <button
                type="button"
                className="btn sm"
                aria-expanded={open.has(resource)}
                aria-label={`Detalhar ${label}`}
                onClick={() => toggle(resource)}
              >
                {open.has(resource) ? '▾' : '▸'}
              </button>
              <span className="token-perm-name">
                {label}
                {count > 0 && <span className="muted">{` ${count} de ${items.length}`}</span>}
              </span>
              <select
                aria-label={`Acesso a ${label}`}
                value={level}
                onChange={(e) => {
                  const value = e.target.value as Level;
                  set(items, (p) => value === 'all' || (value === 'read' && isRead(p)));
                }}
              >
                <option value="none">Sem acesso</option>
                {reads && <option value="read">Leitura</option>}
                {writes && <option value="all">{reads ? 'Leitura e escrita' : 'Permitir'}</option>}
                {level === 'custom' && <option value="custom">Personalizado</option>}
              </select>
            </div>
            {open.has(resource) && (
              <div className="token-perm-detail">
                {items.map((p) => (
                  <label key={p.key}>
                    <input
                      type="checkbox"
                      checked={selected.has(p.key)}
                      onChange={(e) => set([p], () => e.target.checked)}
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {visible.length === 0 && <p className="muted">Nenhuma permissão encontrada.</p>}
    </div>
  );
}
