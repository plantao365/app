import { FormSection } from '@plantao365/web-sdk';
import { opensByDefault, type McpTool } from './types';

/** Liga/desliga do MCP de um plugin e de cada ferramenta; igual na revisão e na edição. */
export function McpSection({
  tools,
  enabled,
  off,
  serverOn,
  disabled,
  onChange,
  onOffChange,
}: {
  tools: McpTool[];
  enabled: boolean;
  /** Nomes das ferramentas desmarcadas. */
  off: ReadonlySet<string>;
  /** `MCP_ENABLED` da instalação. */
  serverOn: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  onOffChange: (off: ReadonlySet<string>) => void;
}) {
  const locked = disabled || !enabled;
  const toggle = (name: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(name);
    else next.add(name);
    onOffChange(next);
  };
  const selected = tools.filter((tool) => !off.has(tool.name)).length;

  return (
    <FormSection
      title="Assistentes de IA (MCP)"
      description="Consultas que assistentes como ChatGPT e Claude podem fazer em nome de quem tem a permissão."
    >
      {tools.length === 0 ? (
        <p className="muted ui-field--wide">Este plugin não oferece ferramentas MCP.</p>
      ) : (
        <>
          {!serverOn && (
            <p className="muted ui-field--wide">
              O servidor MCP está desligado nesta instalação; a escolha vale quando ele for ligado.
            </p>
          )}
          <label className="ui-field ui-field--wide">
            <span>
              <input
                type="checkbox"
                checked={enabled}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
              />{' '}
              Disponibilizar via MCP
            </span>
          </label>
          {tools.some((tool) => tool.sharesContactData) && (
            <p className="plugins-warning ui-field--wide">
              Envia e-mail e telefone ao provedor do assistente.
            </p>
          )}
          <details
            className="plugins-tools ui-field--wide"
            open={opensByDefault(
              tools.length,
              tools.some((tool) => tool.isNew),
            )}
          >
            <summary>
              Ferramentas · {selected} de {tools.length} habilitadas
            </summary>
            {tools.length > 1 && (
              <div className="plugins-tools-actions">
                <button
                  type="button"
                  className="btn sm"
                  disabled={locked}
                  onClick={() => onOffChange(new Set())}
                >
                  Marcar todas
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={locked}
                  onClick={() => onOffChange(new Set(tools.map((tool) => tool.name)))}
                >
                  Desmarcar todas
                </button>
              </div>
            )}
            <ul className="plugins-tool-list" aria-label="Ferramentas MCP">
              {tools.map((tool) => (
                <li key={tool.name}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!off.has(tool.name)}
                      disabled={locked}
                      onChange={(e) => toggle(tool.name, e.target.checked)}
                    />{' '}
                    <strong>{tool.name}</strong>
                  </label>
                  {tool.isNew && <span className="badge"> nova nesta versão</span>}
                  <span className="muted block">{tool.description}</span>
                  {tool.permissionLabel && (
                    <span className="muted block">Exige “{tool.permissionLabel}”.</span>
                  )}
                  {tool.sharesContactData && (
                    <span className="block">Inclui e-mail e telefone.</span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </FormSection>
  );
}
