import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { apiUrl } from '../api/base-url';
import { api, setForbiddenHandler, setUnauthorizedHandler, UnauthorizedError } from '../api/client';

/** Papel cadastrado do usuário na equipe ativa. */
export interface ActiveRole {
  id: string;
  name: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  participatesInRotation: boolean;
  remindersEnabled: boolean;
  isMaster: boolean;
  /** Papel na equipe ativa; nulo se a API não o informar. */
  activeRole: ActiveRole | null;
  /** Permissões efetivas na equipe ativa (papel do vínculo + papel global, ou Convidado). */
  permissions: string[];
}

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface AuthState {
  user: AuthUser | null;
  status: AuthStatus;
  login: () => void;
  logout: () => Promise<void>;
  /** Relê as permissões da equipe ativa (troca de equipe, 403). Nunca rejeita. */
  refreshPermissions: (options?: { force?: boolean }) => Promise<void>;
}

/** Resposta sem permissões (API antiga) vira usuário sem nenhuma: negado por padrão. */
function normalize(me: AuthUser): AuthUser {
  return { ...me, permissions: me.permissions ?? [], activeRole: me.activeRole ?? null };
}

function samePermissions(a: AuthUser, b: AuthUser): boolean {
  return (
    a.activeRole?.id === b.activeRole?.id &&
    a.activeRole?.name === b.activeRole?.name &&
    a.permissions.length === b.permissions.length &&
    a.permissions.every((key, i) => key === b.permissions[i])
  );
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const refreshing = useRef<Promise<void> | null>(null);
  const refreshSeq = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<AuthUser>('/auth/me', controller.signal)
      .then((me) => {
        setUser(normalize(me));
        setStatus('authenticated');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (!(err instanceof UnauthorizedError)) console.error(err);
        setUser(null);
        setStatus('anonymous');
      });
    return () => controller.abort();
  }, []);

  // Sessão expirada em qualquer chamada: vira anônimo e RequireAuth leva ao login.
  useEffect(
    () =>
      setUnauthorizedHandler(() => {
        setUser(null);
        setStatus('anonymous');
      }),
    [],
  );

  const refreshPermissions = useCallback((options?: { force?: boolean }): Promise<void> => {
    // Vários pedidos ao mesmo tempo (ex.: vários 403 de uma tela) viram uma só leitura; ao trocar
    // de equipe (`force`) a leitura em andamento é da equipe antiga e é descartada.
    if (refreshing.current && !options?.force) return refreshing.current;
    const seq = ++refreshSeq.current;
    const run = api
      .get<AuthUser>('/auth/me')
      .then((me) => {
        if (seq !== refreshSeq.current) return;
        const next = normalize(me);
        setUser((prev) => (prev && samePermissions(prev, next) ? prev : next));
      })
      .catch((err: unknown) => {
        // 401 já derruba a sessão pelo handler; outra falha mantém as permissões atuais.
        if (!(err instanceof UnauthorizedError)) console.error(err);
      })
      .finally(() => {
        if (seq === refreshSeq.current) refreshing.current = null;
      });
    refreshing.current = run;
    return run;
  }, []);

  // 403 com a tela aberta: a permissão pode ter sido revogada; relê para esconder o que sumiu.
  useEffect(() => setForbiddenHandler(() => void refreshPermissions()), [refreshPermissions]);

  const login = useCallback(() => {
    window.location.assign(apiUrl('/auth/login'));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', undefined, { silentSuccess: true, silentError: true });
    } finally {
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  const value = useMemo(
    () => ({ user, status, login, logout, refreshPermissions }),
    [user, status, login, logout, refreshPermissions],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
