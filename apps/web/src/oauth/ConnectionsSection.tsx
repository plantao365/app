import { api } from '../api/client';

export interface Connection {
  id: string;
  clientName: string;
  createdAt: string;
}

/** Aba do perfil: assistentes de IA conectados à conta (OAuth do servidor MCP). */
export function ConnectionsSection({
  connections,
  onRevoked,
}: {
  connections: Connection[];
  onRevoked: (id: string) => void;
}) {
  const revoke = async (id: string) => {
    try {
      await api.delete(`/api/me/connections/${id}`, { successMessage: 'Acesso revogado.' });
      onRevoked(id);
    } catch {
      /* interceptor */
    }
  };

  return (
    <section className="profile-section" aria-labelledby="connections-title">
      <h2 id="connections-title">Assistentes conectados</h2>
      <p className="muted">
        Assistentes de IA que você autorizou a consultar o Plantão365 em seu nome (somente leitura).
      </p>
      {connections.length === 0 ? (
        <p>
          Nenhum assistente conectado. Adicione o servidor MCP do Plantão365 no seu assistente e
          autorize o acesso.
        </p>
      ) : (
        <div className="ui-table-wrap">
          <table className="ui-table" aria-label="Assistentes conectados">
            <thead>
              <tr>
                <th scope="col">Assistente</th>
                <th scope="col">Conectado em</th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr key={c.id}>
                  <td>{c.clientName}</td>
                  <td>{new Date(c.createdAt).toLocaleDateString('pt-BR')}</td>
                  <td className="ui-col-actions">
                    <button
                      type="button"
                      className="btn sm"
                      aria-label={`Revogar acesso de ${c.clientName}`}
                      onClick={() => void revoke(c.id)}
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
    </section>
  );
}
