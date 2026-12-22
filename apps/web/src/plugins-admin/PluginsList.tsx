import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  EmptyState,
  FilterBar,
  normalizeSearch,
  PageHeader,
  Pagination,
  usePagination,
} from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { PLUGIN_UPLOAD_PATH, pluginAdminPath, pluginUpdatePath } from './paths';
import { STATUS_LABELS, type PluginStatus, type PluginSummary } from './types';
import './plugins-admin.css';

/** Resumo de uma linha; a relação dos acessos só aparece em "Detalhes". */
function AccessSummary({ requires }: { requires: PluginSummary['requires'] }) {
  const total = requires.length;
  if (total === 0) return <span className="muted">—</span>;
  const granted = requires.filter((r) => r.granted).length;
  if (granted < total) {
    return <span className="plugins-access-denied">{`${granted} de ${total} autorizados`}</span>;
  }
  return <>{total === 1 ? '1 autorizado' : `${total} autorizados`}</>;
}

/** Plugins instalados: versão, situação e resumo de acesso. A gestão fica no formulário. */
export function PluginsList() {
  const { can } = usePermissions();
  const cta = can('plugin:install') ? (
    <Link to={PLUGIN_UPLOAD_PATH} className="btn primary">
      Instalar de arquivo
    </Link>
  ) : undefined;
  const [items, setItems] = useState<PluginSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | PluginStatus>('');
  const [access, setAccess] = useState<'' | 'denied'>('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<{ plugins: PluginSummary[] }>('/api/plugins', controller.signal)
      .then((r) => setItems(r.plugins))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar os plugins.');
      });
    return () => controller.abort();
  }, []);

  const visible = useMemo(() => {
    const term = normalizeSearch(search);
    return (items ?? []).filter(
      (p) =>
        (!term || normalizeSearch(`${p.name} ${p.id}`).includes(term)) &&
        (!status || p.status === status) &&
        (!access || p.requires.some((r) => !r.granted)),
    );
  }, [items, search, status, access]);

  const pager = usePagination(visible, `${search}|${status}|${access}`);
  const clear = () => {
    setSearch('');
    setStatus('');
    setAccess('');
  };

  return (
    <section>
      <PageHeader
        title="Plugins"
        description="Extensões instaladas, a versão e a situação."
        action={cta}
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
        <EmptyState action={cta}>Nenhum plugin instalado. Instale um de arquivo.</EmptyState>
      )}
      {items && items.length > 0 && (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por nome ou id"
            onClear={clear}
            clearable={Boolean(search || status || access)}
          >
            <select
              aria-label="Situação"
              value={status}
              onChange={(e) => setStatus(e.target.value as '' | PluginStatus)}
            >
              <option value="">Qualquer situação</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Acesso ao core"
              value={access}
              onChange={(e) => setAccess(e.target.value as '' | 'denied')}
            >
              <option value="">Qualquer acesso</option>
              <option value="denied">Com acesso negado</option>
            </select>
          </FilterBar>
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Plugins">
                <thead>
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">Versão</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Acesso ao core</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((p) => {
                    const expanded = open.has(p.id);
                    const detailsId = `plugin-access-${p.id}`;
                    return (
                      <Fragment key={p.id}>
                        <tr>
                          <td>
                            {p.name}
                            <span className="muted block">{p.id}</span>
                          </td>
                          <td>{p.version}</td>
                          <td>
                            {STATUS_LABELS[p.status]}
                            {p.error && <span className="muted block">{p.error}</span>}
                          </td>
                          <td>
                            <AccessSummary requires={p.requires} />
                          </td>
                          <td className="ui-col-actions">
                            {p.requires.length > 0 && (
                              <button
                                type="button"
                                className="btn sm"
                                aria-expanded={expanded}
                                aria-controls={expanded ? detailsId : undefined}
                                aria-label={
                                  expanded
                                    ? `Ocultar acessos de ${p.name}`
                                    : `Detalhes de acesso de ${p.name}`
                                }
                                onClick={() => toggle(p.id)}
                              >
                                {expanded ? 'Ocultar' : 'Detalhes'}
                              </button>
                            )}{' '}
                            {can('plugin:install') && (
                              <Link
                                to={pluginUpdatePath(p.id)}
                                className="btn sm"
                                aria-label={`Atualizar ${p.name}`}
                              >
                                Atualizar
                              </Link>
                            )}{' '}
                            <Link
                              to={pluginAdminPath(p.id)}
                              className="btn sm"
                              aria-label={`Editar ${p.name}`}
                            >
                              Editar
                            </Link>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="plugins-access-row" id={detailsId}>
                            <td colSpan={5}>
                              <ul
                                className="plugins-access-list"
                                aria-label={`Acessos de ${p.name}`}
                              >
                                {[...p.requires]
                                  .sort((x, y) => Number(x.granted) - Number(y.granted))
                                  .map((r) => (
                                    <li key={r.scope}>
                                      {r.label}
                                      <span
                                        className={r.granted ? 'muted' : 'plugins-access-denied'}
                                      >
                                        {' '}
                                        · {r.granted ? 'autorizado' : 'negado'}
                                      </span>
                                    </li>
                                  ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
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
