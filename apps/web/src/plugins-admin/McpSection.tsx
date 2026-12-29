import { FormSection } from '@plantao365/web-sdk';
import { opensByDefault, type McpTool } from './types';

/** Ferramentas de um tipo, com a escolha de cada uma. */
function ToolList({
  title,
  tools,
  off,
  locked,
  onOffChange,
}: {
  title: string;
  tools: McpTool[];
  off: ReadonlySet<string>;
  locked: boolean;
  onOffChange: (off: ReadonlySet<string>) => void;
}) {
  const names = tools.map((tool) => tool.name);
  const set = (changed: string[], on: boolean) => {
    const next = new Set(off);
    for (const name of changed) {
      if (on) next.delete(name);
      else next.add(name);
    }
    onOffChange(next);
  };

  return (
    <details
      className="plugins-tools ui-field--wide"
      open={opensByDefault(
        tools.length,
        tools.some((tool) => tool.isNew),
      )}
    >
      <summary>
        {title} · {names.filter((name) => !off.has(name)).length} de {tools.length} habilitadas
      </summary>
      {tools.length > 1 && (
        <div className="plugins-tools-actions">
          <button
            type="button"
            className="btn sm"
            disabled={locked}
            onClick={() => set(names, true)}
          >
            Marcar todas
          </button>
          <button
            type="button"
            className="btn sm"
            disabled={locked}
            onClick={() => set(names, false)}
          >
            Desmarcar todas
          </button>
        </div>
      )}
      <ul className="plugins-tool-list" aria-label={title}>
        {tools.map((tool) => (
          <li key={tool.name}>
            <label>
              <input
                type="checkbox"
                checked={!off.has(tool.name)}
                disabled={locked}
                onChange={(e) => set([tool.name], e.target.checked)}
              />{' '}
              <strong>{tool.name}</strong>
            </label>
            {tool.isNew && <span className="badge"> nova nesta versão</span>}
            <span className="muted block">{tool.description}</span>
            {tool.permissionLabel && (
              <span className="muted block">Exige “{tool.permissionLabel}”.</span>
            )}
            {tool.sharesContactData && <span className="block">Inclui e-mail e telefone.</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Liga/desliga do MCP de um plugin e de cada ferramenta; igual na revisão e na edição. */
export function McpSection({
  tools,
  writeTools,
  enabled,
  off,
  serverOn,
  writeOn,
  disabled = false,
  onChange,
  onOffChange,
}: {
  tools: McpTool[];
  /** Ferramentas de alteração. */
  writeTools: McpTool[];
  enabled: boolean;
  /** Nomes das ferramentas desmarcadas, dos dois tipos. */
  off: ReadonlySet<string>;
  /** Servidor MCP ligado na instalação. */
  serverOn: boolean;
  /** Alterações pelo MCP ligadas na instalação. */
  writeOn: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  onOffChange: (off: ReadonlySet<string>) => void;
}) {
  const list = { off, locked: disabled || !enabled, onOffChange };

  return (
    <FormSection
      title="Assistentes de IA (MCP)"
      description="O que assistentes como ChatGPT e Claude podem fazer em nome de quem tem a permissão."
    >
      {tools.length + writeTools.length === 0 ? (
        <p className="muted ui-field--wide">Este plugin não oferece ferramentas MCP.</p>
      ) : !serverOn ? (
        <p className="plugins-warning ui-field--wide">
          As configurações de MCP deste plugin não estão sendo carregadas porque o Servidor MCP está
          desativado em Configurações &gt; Parâmetros.
        </p>
      ) : (
        <>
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
          {tools.length > 0 && <ToolList title="Consultas" tools={tools} {...list} />}
          {writeTools.length > 0 && !writeOn && (
            <p className="plugins-warning ui-field--wide">
              As ferramentas de alteração deste plugin não estão sendo carregadas porque Alterações
              via MCP está desativado em Configurações &gt; Parâmetros.
            </p>
          )}
          {writeTools.length > 0 && writeOn && (
            <>
              <ToolList title="Alterações" tools={writeTools} {...list} />
              <p className="muted ui-field--wide">
                Alterações começam desligadas e só valem para quem as liberou ao conectar o
                assistente.
              </p>
            </>
          )}
        </>
      )}
    </FormSection>
  );
}
