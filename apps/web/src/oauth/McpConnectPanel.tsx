import { useState } from 'react';
import './mcp-connect.css';

const GUIDE_URL = 'https://github.com/plantao365/app/wiki/MCP-Guia-de-Uso';

/**
 * Como conectar um assistente de IA, com o endereço do servidor e o guia da wiki. `compact` é a
 * faixa de quem já conectou algum.
 */
export function McpConnectPanel({ compact }: { compact: boolean }) {
  // O mesmo DNS por onde a pessoa acessa: o proxy do web encaminha `/mcp` para a API.
  const url = `${window.location.origin}/mcp`;
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopy('done');
    } catch {
      setCopy('failed');
    }
  };

  const address = (
    <div className="mcp-address">
      <code>{url}</code>
      <button type="button" className="btn sm" onClick={() => void copyUrl()}>
        {copy === 'done' ? 'Copiado' : 'Copiar endereço'}
      </button>
    </div>
  );

  const failure = copy === 'failed' && (
    <p className="ui-field-error" role="alert">
      Não foi possível copiar. Selecione o endereço e copie manualmente.
    </p>
  );

  const guideLink = (label: string, className?: string) => (
    <a className={className} href={`${GUIDE_URL}#conectar`} target="_blank" rel="noreferrer">
      {label}
    </a>
  );

  if (compact) {
    return (
      <div className="mcp-panel mcp-panel-compact">
        <span className="muted">Conectar outro assistente?</span>
        {address}
        {guideLink('Guia na wiki')}
        {failure}
      </div>
    );
  }

  return (
    <div className="mcp-panel">
      <h2>Conecte um assistente de IA</h2>
      <p className="muted">
        Consulte sua escala, saldo e trocas conversando com o ChatGPT, o Claude Code ou outro
        cliente MCP.
      </p>
      {address}
      {failure}
      <ol className="muted">
        <li>Adicione o endereço do servidor no seu assistente.</li>
        <li>Entre no Plantão365 quando o navegador abrir.</li>
        <li>Confira o nome do assistente e clique em Autorizar.</li>
      </ol>
      <div className="mcp-links">
        {guideLink('Ver passo a passo na wiki', 'btn')}
        <a href={`${GUIDE_URL}#privacidade`} target="_blank" rel="noreferrer">
          O que o assistente recebe
        </a>
      </div>
    </div>
  );
}
