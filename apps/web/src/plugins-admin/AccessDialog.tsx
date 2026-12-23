import { Link } from 'react-router';
import { InfoDialog } from '@plantao365/web-sdk';
import { pluginAdminPath } from './paths';
import type { PluginCoreAccess, PluginSummary } from './types';

/** Acessos que expõem dado pessoal dos membros. */
const PERSONAL_SCOPES = new Set(['members:email', 'members:identity', 'email:transport']);

export const hasPersonalData = (requires: PluginCoreAccess[]) =>
  requires.some((r) => r.granted && PERSONAL_SCOPES.has(r.scope));

/** Categoria pelo prefixo do scope; o que não se encaixa cai em "Outros". */
const GROUPS = [
  { title: 'Escala e equipes', prefixes: ['schedule', 'teams'] },
  { title: 'Membros', prefixes: ['members'] },
  { title: 'Segredos', prefixes: ['crypto'] },
];

function groupByCategory(requires: PluginCoreAccess[]) {
  const titleOf = (scope: string) =>
    GROUPS.find((g) => g.prefixes.includes(scope.split(':')[0] ?? ''))?.title ?? 'Outros';
  return [...GROUPS.map((g) => g.title), 'Outros']
    .map((title) => ({
      title,
      items: requires
        .filter((r) => titleOf(r.scope) === title)
        .sort((x, y) => Number(x.granted) - Number(y.granted)),
    }))
    .filter((g) => g.items.length > 0);
}

export function AccessSummary({ requires }: { requires: PluginCoreAccess[] }) {
  const total = requires.length;
  if (total === 0) return <span className="muted">—</span>;
  const granted = requires.filter((r) => r.granted).length;
  if (granted < total) {
    return <span className="plugins-access-denied">{`${granted} de ${total} autorizados`}</span>;
  }
  return <>{total === 1 ? '1 autorizado' : `${total} autorizados`}</>;
}

/** Acessos ao core do plugin, por categoria; só leitura. */
export function AccessDialog({ plugin, onClose }: { plugin: PluginSummary; onClose: () => void }) {
  return (
    <InfoDialog title={`Acessos de ${plugin.name}`} onClose={onClose}>
      <div className="plugins-access-dialog">
        <p>
          <AccessSummary requires={plugin.requires} /> · versão {plugin.version}
        </p>
        {groupByCategory(plugin.requires).map((g) => (
          <section key={g.title} className="plugins-access-group">
            <h3>
              {g.title}
              <span>
                <AccessSummary requires={g.items} />
              </span>
            </h3>
            <ul aria-label={g.title}>
              {g.items.map((r) => (
                <li key={r.scope}>
                  <span
                    className={r.granted ? 'plugins-access-ok' : 'plugins-access-denied'}
                    aria-hidden="true"
                  >
                    {r.granted ? '✓' : '✕'}
                  </span>
                  <span>
                    {r.label}
                    {PERSONAL_SCOPES.has(r.scope) && (
                      <>
                        {' '}
                        <span className="ui-tag plugins-access-personal">Dado pessoal</span>
                      </>
                    )}
                    {r.granted ? (
                      <span className="sr-only"> · Autorizado</span>
                    ) : (
                      <span className="plugins-access-denied"> · Não autorizado</span>
                    )}
                    <span className="muted block">{r.description}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p>
          <Link to={pluginAdminPath(plugin.id)}>Editar plugin</Link>
        </p>
      </div>
    </InfoDialog>
  );
}
