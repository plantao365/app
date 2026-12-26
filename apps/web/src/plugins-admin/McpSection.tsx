import { FormSection } from '@plantao365/web-sdk';
import type { McpTool } from './types';

/** Liga/desliga do MCP de um plugin e o que ele expõe; igual na revisão e na edição. */
export function McpSection({
  tools,
  enabled,
  serverOn,
  disabled,
  onChange,
}: {
  tools: McpTool[];
  enabled: boolean;
  /** `MCP_ENABLED` da instalação. */
  serverOn: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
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
          <details className="plugins-tools ui-field--wide" open={tools.length <= 3}>
            <summary>
              {tools.length} {tools.length === 1 ? 'ferramenta' : 'ferramentas'}
            </summary>
            <ul className="plugins-review-list" aria-label="Ferramentas MCP">
              {tools.map((tool) => (
                <li key={tool.name}>
                  <strong>{tool.name}</strong>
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
