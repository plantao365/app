import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { mergeNavGroups, type NavGroupDeclaration } from '../layout/nav';
import type { LoadedPlugin, PluginLoader, PluginManifestEntry } from './types';

interface PluginState {
  plugins: LoadedPlugin[];
  /** Seções de menu declaradas pelos plugins ativos (sem repetir o id). */
  navGroups: NavGroupDeclaration[];
  loading: boolean;
}

interface PluginContextValue extends PluginState {
  /** Relê o manifesto; chamar após instalar, remover, habilitar ou desabilitar um plugin. */
  reload: () => void;
}

const PluginCtx = createContext<PluginContextValue>({
  plugins: [],
  navGroups: [],
  loading: false,
  reload: () => undefined,
});

/**
 * Carrega os plugins ativos (`/api/plugins/manifest`) e seus módulos web, na abertura do app e a
 * cada `reload`. Sem plugins ou com erro no manifesto, o app funciona igual (lista vazia na
 * abertura; no `reload`, mantém a lista anterior).
 */
export function PluginProvider({
  loader,
  children,
}: {
  /** Injeção para testes; em produção, Module Federation (carregado sob demanda). */
  loader?: PluginLoader;
  children: ReactNode;
}) {
  const [state, setState] = useState<PluginState>({ plugins: [], navGroups: [], loading: true });
  const [revision, setRevision] = useState(0);
  const { refreshPermissions } = useAuth();
  // As permissões efetivas incluem as dos plugins ativos: sem relê-las, o item de menu do plugin
  // recém-habilitado fica oculto até o F5.
  const reload = useCallback(() => {
    void refreshPermissions({ force: true });
    setRevision((r) => r + 1);
  }, [refreshPermissions]);

  useEffect(() => {
    let alive = true;
    api
      .get<{ plugins: PluginManifestEntry[] }>('/api/plugins/manifest')
      .then(async ({ plugins }) => {
        const navGroups = mergeNavGroups(plugins.flatMap((p) => p.navGroups ?? []));
        const web = plugins.filter((p) => p.web);
        if (web.length === 0) return { loaded: [], navGroups };
        const load = loader ?? (await import('./loader')).loadFederatedPlugins;
        return { loaded: await load(web), navGroups };
      })
      .catch((err: unknown) => {
        console.error('Falha ao carregar o manifesto de plugins', err);
        return null;
      })
      .then((result) => {
        if (alive) {
          setState((s) => ({
            plugins: result?.loaded ?? s.plugins,
            navGroups: result?.navGroups ?? s.navGroups,
            loading: false,
          }));
        }
      });
    return () => {
      alive = false;
    };
  }, [loader, revision]);

  return <PluginCtx.Provider value={{ ...state, reload }}>{children}</PluginCtx.Provider>;
}

export const usePlugins = (): PluginContextValue => useContext(PluginCtx);
