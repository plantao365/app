import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { APP_NAME } from '@plantao365/shared';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { BrandMark } from '../layout/icons';
import { forgetOAuthRequest, rememberOAuthRequest } from './pending';

interface Request {
  clientName: string;
  redirectHost: string;
}

/** Consentimento do OAuth (servidor MCP): a pessoa autoriza ou nega o acesso de um assistente. */
export function ConsentPage() {
  const { status, user } = useAuth();
  const [params] = useSearchParams();
  const id = params.get('request') ?? '';
  const [request, setRequest] = useState<Request | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status !== 'authenticated') return;
    forgetOAuthRequest();
    const controller = new AbortController();
    api
      .get<Request>(`/api/oauth/requests/${encodeURIComponent(id)}`, controller.signal)
      .then(setRequest)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar o pedido.');
      });
    return () => controller.abort();
  }, [id, status]);

  if (status === 'anonymous') {
    rememberOAuthRequest(id);
    return <Navigate to="/login" replace />;
  }

  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      const { redirectTo } = await api.post<{ redirectTo: string }>(
        `/api/oauth/requests/${encodeURIComponent(id)}`,
        { approve },
        { silentSuccess: true },
      );
      window.location.assign(redirectTo);
    } catch {
      setBusy(false); // o interceptor já mostrou o erro
    }
  };

  return (
    <main className="login">
      <span className="login-mark">
        <BrandMark />
      </span>
      <h1>Autorizar acesso</h1>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {!error && !request && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {request && (
        <>
          <p>
            <strong>{request.clientName}</strong> pede para consultar o {APP_NAME} como{' '}
            <strong>{user?.name}</strong>.
          </p>
          <p className="muted">
            Somente leitura: escalas, plantões, feriados, férias e exceções, trocas e saldo que você
            já pode ver. Esses dados serão enviados ao provedor do assistente.
          </p>
          <p className="muted">
            Depois da decisão você volta para <strong>{request.redirectHost}</strong>. Autorize só
            se foi você que iniciou a conexão.
          </p>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => void decide(true)}
          >
            Autorizar
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void decide(false)}>
            Negar
          </button>
        </>
      )}
    </main>
  );
}
