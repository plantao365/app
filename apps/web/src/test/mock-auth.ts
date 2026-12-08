import { permissionsFor, type TestRole } from './permissions';

/**
 * Substituto de `auth/AuthContext` para testes de tela sem AuthProvider:
 * `vi.mock('../auth/AuthContext', () => import('../test/mock-auth').then((m) => m.authModule('manager')))`.
 */
export function authModule(role: TestRole) {
  const user = { id: 'u1', name: 'Ana', permissions: permissionsFor(role), activeRole: null };
  const state = {
    user,
    status: 'authenticated' as const,
    refreshPermissions: () => Promise.resolve(),
  };
  return { useAuth: () => state };
}
