import { useEffect, useMemo, useRef, useState } from 'react';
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
import { AccessDialog, AccessSummary, hasPersonalData } from './AccessDialog';
import { PLUGIN_UPLOAD_PATH, pluginAdminPath, pluginUpdatePath } from './paths';
import { STATUS_LABELS, allTools, type PluginStatus, type PluginSummary } from './types';
import './plugins-admin.css';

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
  const [detailsOf, setDetailsOf] = useState<PluginSummary | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const closeDetails = () => {
    setDetailsOf(null);
    trigger.current?.focus();
  };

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
                    <th scope="col">MCP</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((p) => (
                    <tr key={p.id}>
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
                        {hasPersonalData(p.requires) && (
                          <>
                            {' '}
                            <span className="ui-tag plugins-access-personal">Dados pessoais</span>
                          </>
                        )}
                      </td>
                      <td>{allTools(p).length ? (p.mcpEnabled ? 'Ativo' : 'Desativado') : '—'}</td>
                      <td className="ui-col-actions">
                        {p.requires.length > 0 && (
                          <button
                            type="button"
                            className="btn sm"
                            aria-haspopup="dialog"
                            aria-label={`Detalhes de acesso de ${p.name}`}
                            onClick={(e) => {
                              trigger.current = e.currentTarget;
                              setDetailsOf(p);
                            }}
                          >
                            Detalhes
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
      {detailsOf && <AccessDialog plugin={detailsOf} onClose={closeDetails} />}
    </section>
  );
}
