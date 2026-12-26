import { useEffect, useState } from 'react';
import { api } from '../api/client';

interface Connection {
  id: string;
  clientName: string;
  createdAt: string;
}

/** Assistentes conectados à conta (OAuth). Sem conexões, ou com o MCP desligado, não aparece. */
export function ConnectionsSection() {
  const [connections, setConnections] = useState<Connection[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<Connection[]>('/api/me/connections', controller.signal)
      .then((list) => setConnections(Array.isArray(list) ? list : []))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const revoke = async (id: string) => {
    try {
      await api.delete(`/api/me/connections/${id}`, { successMessage: 'Acesso revogado.' });
      setConnections((list) => list.filter((c) => c.id !== id));
    } catch {
      /* interceptor */
    }
  };

  if (connections.length === 0) return null;
  return (
    <section aria-labelledby="connections-title">
      <h2 id="connections-title">Assistentes conectados</h2>
      <ul>
        {connections.map((c) => (
          <li key={c.id}>
            {c.clientName} · desde {new Date(c.createdAt).toLocaleDateString('pt-BR')}{' '}
            <button type="button" className="btn sm" onClick={() => void revoke(c.id)}>
              Revogar acesso
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
