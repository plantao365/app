import { useState } from 'react';
import {
  ConfirmDialog,
  EmptyState,
  FilterBar,
  normalizeSearch,
  PageHeader,
  Pagination,
  usePagination,
} from '@plantao365/web-sdk';
import { api } from '../api/client';
import { McpConnectPanel } from './McpConnectPanel';
import { WRITE_SCOPE } from './scopes';
import '../exceptions/exceptions.css';

export interface Connection {
  id: string;
  clientName: string;
  createdAt: string;
  scopes: string[];
}

/** Aba do perfil: assistentes de IA conectados à conta (OAuth do servidor MCP). */
export function ConnectionsSection({
  connections,
  onRevoked,
}: {
  connections: Connection[];
  onRevoked: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [revoking, setRevoking] = useState<Connection | null>(null);
  const [busy, setBusy] = useState(false);
  const term = normalizeSearch(search);
  const visible = connections.filter((c) => normalizeSearch(c.clientName).includes(term));
  const pager = usePagination(visible, search);

  const revoke = async ({ id }: Connection) => {
    setBusy(true);
    try {
      await api.delete(`/api/me/connections/${id}`, { successMessage: 'Acesso revogado.' });
      onRevoked(id);
    } catch {
      /* interceptor */
    } finally {
      setRevoking(null);
      setBusy(false);
    }
  };

  return (
    <section className="exc-section">
      <PageHeader
        title="Assistentes conectados"
        description="Assistentes de IA que você autorizou a usar o Plantão365 em seu nome. Para mudar o acesso, revogue e conecte de novo."
      />
      <McpConnectPanel compact={connections.length > 0} />
      {connections.length === 0 ? (
        <EmptyState>Nenhum assistente conectado.</EmptyState>
      ) : (
        <>
          <FilterBar
            search={search}
            onSearch={setSearch}
            placeholder="Buscar por assistente"
            onClear={() => setSearch('')}
            clearable={Boolean(search)}
          />
          {visible.length === 0 ? (
            <p className="muted">Nenhum registro encontrado para os filtros aplicados.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table" aria-label="Assistentes conectados">
                <thead>
                  <tr>
                    <th scope="col">Assistente</th>
                    <th scope="col">Acesso</th>
                    <th scope="col">Conectado em</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pager.slice.map((c) => (
                    <tr key={c.id}>
                      <td>{c.clientName}</td>
                      <td>
                        {c.scopes.includes(WRITE_SCOPE) ? 'Consulta e alteração' : 'Consulta'}
                      </td>
                      <td>{new Date(c.createdAt).toLocaleDateString('pt-BR')}</td>
                      <td className="ui-col-actions">
                        <button
                          type="button"
                          className="btn sm"
                          aria-label={`Revogar acesso de ${c.clientName}`}
                          onClick={() => setRevoking(c)}
                        >
                          Revogar acesso
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            total={connections.length}
            filtered={visible.length}
            page={pager.page}
            pages={pager.pages}
            pageSize={pager.pageSize}
            onPage={pager.setPage}
            onPageSize={pager.setPageSize}
          />
        </>
      )}
      {revoking && (
        <ConfirmDialog
          title={`Revogar o acesso de ${revoking.clientName}?`}
          message="O assistente deixa de acessar o Plantão365 em seu nome na hora. Para voltar, é preciso autorizar de novo."
          confirmLabel="Revogar acesso"
          busy={busy}
          onConfirm={() => void revoke(revoking)}
          onCancel={() => setRevoking(null)}
        />
      )}
    </section>
  );
}
