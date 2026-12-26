import { AccessHint } from './AccessHint';
import { opensByDefault, type PluginCoreAccess } from './types';

/** Acessos ao core pedidos pelo pacote; a autorização é explícita, um a um. */
export function AccessReview({
  requires,
  granted,
  installed,
  onToggle,
}: {
  requires: PluginCoreAccess[];
  granted: ReadonlySet<string>;
  /** Atualização: destaca o que ainda não foi autorizado a este plugin. */
  installed: boolean;
  onToggle: (scope: string, on: boolean) => void;
}) {
  return (
    <details
      className="plugins-tools ui-field--wide"
      open={opensByDefault(
        requires.length,
        requires.some((r) => !r.granted),
      )}
    >
      <summary>
        Acessos · {requires.filter((r) => granted.has(r.scope)).length} de {requires.length}{' '}
        autorizados
      </summary>
      {requires.map((r) => (
        <div key={r.scope} className="ui-field ui-field--wide">
          <span>
            <label>
              <input
                type="checkbox"
                checked={granted.has(r.scope)}
                onChange={(e) => onToggle(r.scope, e.target.checked)}
              />{' '}
              <strong>{r.label}</strong> <span className="muted">({r.scope})</span>
              {installed && !r.granted && <strong> · ainda não autorizado</strong>}
            </label>
            <AccessHint label={r.label}>
              <span className="block">{r.description}</span>
              <span className="block">Motivo informado pelo plugin: {r.reason}</span>
              <span className="block">
                Sem autorização o plugin é instalado, mas não recebe o recurso e pode não funcionar
                por completo. Dá para autorizar depois, na tela do plugin.
              </span>
            </AccessHint>
          </span>
        </div>
      ))}
    </details>
  );
}
