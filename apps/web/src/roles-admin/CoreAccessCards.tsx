import type { CoreAccessUsage } from '../plugins-admin/types';
import './roles-admin.css';

/** Acessos que os plugins pedem ao core (ex.: consultar a escala) e quais plugins os usam. */
export function CoreAccessCards({ access }: { access: CoreAccessUsage[] }) {
  return (
    <section aria-label="Acesso de plugins ao core">
      <p className="muted roles-hint">
        Recursos do sistema que os plugins pedem para consultar. Cada acesso é autorizado na
        instalação do plugin.
      </p>
      <ul className="roles-cards">
        {access.map((a) => (
          <li key={a.scope} className="ui-section roles-card">
            <h3>{a.label}</h3>
            <code className="muted">{a.scope}</code>
            <p>{a.description}</p>
            {a.plugins.length === 0 ? (
              <p className="muted roles-card-empty">Nenhum plugin usa este acesso.</p>
            ) : (
              <ul className="roles-card-plugins">
                {a.plugins.map((p) => (
                  <li key={p.id}>
                    {p.name}
                    <span className={p.granted ? 'roles-granted' : 'muted'}>
                      {p.granted ? 'autorizado' : 'negado'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
