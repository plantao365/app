import type { PluginCoreAccess } from './types';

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
  return requires.map((r) => (
    <label key={r.scope} className="ui-field ui-field--wide">
      <span>
        <input
          type="checkbox"
          checked={granted.has(r.scope)}
          onChange={(e) => onToggle(r.scope, e.target.checked)}
        />{' '}
        <strong>{r.label}</strong> <span className="muted">({r.scope})</span>
        {installed && !r.granted && <strong> · ainda não autorizado</strong>}
      </span>
      <span className="muted block">{r.description}</span>
      <span className="muted block">Motivo informado pelo plugin: {r.reason}</span>
    </label>
  ));
}
