import { useMemo, useState } from 'react';
import {
  EmptyState,
  FilterBar,
  Pagination,
  normalizeSearch,
  usePagination,
} from '@plantao365/web-sdk';
import { AccessStatusIcon, AccessStatusText } from '../plugins-admin/AccessStatus';
import type { CoreAccessUsage } from '../plugins-admin/types';
import './roles-admin.css';

/** Acessos que os plugins pedem ao core (ex.: consultar a escala) e quais plugins os usam. */
export function CoreAccessList({ access }: { access: CoreAccessUsage[] }) {
  const [search, setSearch] = useState('');
  const [plugin, setPlugin] = useState('');
  const [situation, setSituation] = useState('');

  const plugins = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of access) for (const p of a.plugins) map.set(p.id, p.name);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [access]);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return access.filter(
      (a) =>
        (!term || normalizeSearch(`${a.scope} ${a.label} ${a.description}`).includes(term)) &&
        (!plugin || a.plugins.some((p) => p.id === plugin)) &&
        (!situation ||
          (situation === 'unused'
            ? a.plugins.length === 0
            : a.plugins.some((p) => p.granted === (situation === 'granted')))),
    );
  }, [access, search, plugin, situation]);

  const pager = usePagination(visible, `${search}|${plugin}|${situation}`);
  const clear = () => {
    setSearch('');
    setPlugin('');
    setSituation('');
  };

  return (
    <section aria-label="Acesso de plugins ao core">
      <p className="muted roles-hint">
        Recursos do sistema que os plugins pedem para consultar. Cada acesso é autorizado na
        instalação do plugin.
      </p>
      {access.length === 0 ? (
        <EmptyState>Nenhum plugin pede acesso a recursos do sistema.</EmptyState>
      ) : (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por acesso ou descrição"
            onClear={clear}
            clearable={Boolean(search || plugin || situation)}
          >
            <select aria-label="Plugin" value={plugin} onChange={(e) => setPlugin(e.target.value)}>
              <option value="">Qualquer plugin</option>
              {plugins.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="Situação"
              value={situation}
              onChange={(e) => setSituation(e.target.value)}
            >
              <option value="">Qualquer situação</option>
              <option value="granted">Com plugin autorizado</option>
              <option value="denied">Com plugin negado</option>
              <option value="unused">Sem uso</option>
            </select>
          </FilterBar>

          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <>
              <div className="ui-table-wrap">
                <table className="ui-table" aria-label="Acessos ao core">
                  <thead>
                    <tr>
                      <th scope="col">Acesso</th>
                      <th scope="col">Descrição</th>
                      <th scope="col">Plugins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pager.slice.map((a) => (
                      <tr key={a.scope}>
                        <td>
                          {a.label}
                          <br />
                          <code className="muted">{a.scope}</code>
                        </td>
                        <td>{a.description}</td>
                        <td>
                          {a.plugins.length === 0 ? (
                            <span className="muted">Nenhum plugin usa este acesso.</span>
                          ) : (
                            <ul className="roles-card-plugins">
                              {a.plugins.map((p) => (
                                <li key={p.id}>
                                  <AccessStatusIcon granted={p.granted} />
                                  <span>
                                    {p.name}
                                    <AccessStatusText granted={p.granted} />
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                total={access.length}
                filtered={visible.length}
                page={pager.page}
                pages={pager.pages}
                pageSize={pager.pageSize}
                onPage={pager.setPage}
                onPageSize={pager.setPageSize}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
