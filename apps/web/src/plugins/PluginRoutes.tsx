import { Route, Routes, useParams } from 'react-router';
import type { PluginRoute } from '@plantao365/web-sdk';
import { PLUGIN_ROLE_PERMISSION } from '../auth/plugin-role';
import { usePermissions } from '../auth/usePermissions';
import { NotFoundPage } from '../pages/pages';
import { PluginBoundary } from './PluginBoundary';
import { usePlugins } from './PluginContext';

function Gate({ route }: { route: PluginRoute }) {
  const { can } = usePermissions();
  // O SDK ainda declara papel mínimo (#106); aqui vira a permissão equivalente do core.
  if (!can(PLUGIN_ROLE_PERMISSION[route.role ?? 'member'])) {
    return (
      <section>
        <h1>Acesso restrito</h1>
        <p className="muted">
          Você não tem permissão para acessar esta página. Procure quem administra os papéis.
        </p>
      </section>
    );
  }
  const Page = route.component;
  return <Page />;
}

/** `/ext/:pluginId/*`: rotas declaradas pelo plugin, com permissão e isolamento de erro. */
export function PluginRoutes() {
  const { pluginId } = useParams();
  const { plugins, loading } = usePlugins();
  if (loading) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }
  const plugin = plugins.find((p) => p.id === pluginId);
  if (!plugin) return <NotFoundPage />;
  if (!plugin.module) {
    return (
      <p className="alert" role="alert">
        Não foi possível carregar a extensão {plugin.name}.
      </p>
    );
  }
  // `plg-<id>` é o escopo exigido pelo lint de estilo: o CSS do plugin só atinge o que está aqui.
  return (
    <div className={`plg-${plugin.id}`}>
      <PluginBoundary name={plugin.name}>
        <Routes>
          {(plugin.module.routes ?? []).map((route) =>
            route.path === '' ? (
              <Route key="" index element={<Gate route={route} />} />
            ) : (
              <Route key={route.path} path={route.path} element={<Gate route={route} />} />
            ),
          )}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </PluginBoundary>
    </div>
  );
}
