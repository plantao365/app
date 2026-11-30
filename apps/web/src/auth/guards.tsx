import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthContext';
import type { PermissionRequirement } from './permissions';
import { usePermissions } from './usePermissions';

export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}

/**
 * Exige a permissão (ou uma de várias) na equipe ativa. As permissões já estão carregadas quando
 * o Layout renderiza a rota; a API continua sendo a fonte da verdade.
 */
export function RequirePermission({ permission }: { permission: PermissionRequirement }) {
  const { can } = usePermissions();
  if (!can(permission)) {
    return (
      <section>
        <h1>Acesso restrito</h1>
        <p className="muted">
          Você não tem permissão para acessar esta página. Procure quem administra os papéis.
        </p>
      </section>
    );
  }
  return <Outlet />;
}
