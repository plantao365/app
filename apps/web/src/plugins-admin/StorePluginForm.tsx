import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePlugins } from '../plugins/PluginContext';
import { AccessReview } from './AccessReview';
import { LoadError } from './LoadError';
import { McpSection } from './McpSection';
import { pluginAdminPath, pluginsTabPath } from './paths';
import { allTools, installMcp, toolsOff, type PluginReview, type StoreItem } from './types';
import { useLoad } from './useLoad';

/** Detalhe de um plugin da loja: escolhe a versão e instala (ou atualiza). */
export function StorePluginForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const back = pluginsTabPath('store');
  const { data, error } = useLoad<{ plugins: StoreItem[] }>('/api/plugins/catalog');
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<PluginReview | null>(null);
  const [granted, setGranted] = useState<ReadonlySet<string>>(new Set());
  const [mcp, setMcp] = useState(true);
  const [mcpServer, setMcpServer] = useState(true);
  const [mcpWrite, setMcpWrite] = useState(true);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const { reload } = usePlugins();
  const item = data?.plugins.find((p) => p.id === id);
  const crumbs = [{ label: 'Loja de plugins', to: back }, { label: item?.name ?? 'Plugin' }];

  if (error || (data && !item)) {
    return (
      <LoadError crumbs={crumbs} back={back} message={error ?? 'Plugin não encontrado na loja.'} />
    );
  }
  if (!item) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  const version = chosen ?? item.latest ?? '';
  const installed = version !== '' && version === item.installedVersion;

  /**
   * Primeiro envio revisa a versão; se ela pede acesso ao core ou oferece ferramentas MCP, mostra a
   * escolha antes de instalar.
   */
  const submit = async () => {
    setBusy(true);
    try {
      let grants: string[] | undefined;
      if (!review) {
        const result = await api.post<{
          review: PluginReview;
          mcpServer?: boolean;
          mcpWrite?: boolean;
        }>(`/api/plugins/catalog/${item.id}/inspect`, { version }, { silentSuccess: true });
        const { requires } = result.review;
        if (requires.length > 0 || allTools(result.review).length > 0) {
          setReview(result.review);
          setMcp(result.review.mcpEnabled ?? true);
          setOff(toolsOff(result.review));
          setMcpServer(result.mcpServer !== false);
          setMcpWrite(result.mcpWrite !== false);
          setGranted(new Set(requires.filter((r) => r.granted).map((r) => r.scope)));
          return;
        }
      } else {
        grants = review.requires.filter((r) => granted.has(r.scope)).map((r) => r.scope);
      }
      await api.post(`/api/plugins/catalog/${item.id}/install`, {
        version,
        ...(grants && { grants }),
        ...(review && installMcp(review, mcp, off)),
      });
      void navigate(pluginAdminPath(item.id));
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      reload();
      setBusy(false);
    }
  };

  const toggle = (scope: string, on: boolean) =>
    setGranted((current) => {
      const next = new Set(current);
      if (on) next.add(scope);
      else next.delete(scope);
      return next;
    });

  return (
    <FormPage
      crumbs={crumbs}
      title={item.name}
      description={item.description ?? item.id}
      onSubmit={() => void submit()}
    >
      <FormSection
        title="Instalação"
        description="O plugin executa código no servidor. Depois de instalar, habilite-o; um plugin já habilitado recebe a versão nova na hora."
      >
        <label className="ui-field ui-field--wide">
          Versão
          <select
            value={version}
            onChange={(e) => {
              setChosen(e.target.value);
              setReview(null);
            }}
          >
            {!item.latest && <option value="">—</option>}
            {item.versions.map((v) => (
              <option key={v.version} value={v.version} disabled={!v.compatible}>
                {v.version}
                {v.compatible ? '' : ' (incompatível)'}
              </option>
            ))}
          </select>
        </label>
        {item.installedVersion && <p>Versão instalada: {item.installedVersion}</p>}
        {!item.latest && (
          <p className="alert" role="alert">
            Nenhuma versão é compatível com esta instalação do Plantão365.
          </p>
        )}
        {item.repository && (
          <p>
            <a href={item.repository} target="_blank" rel="noreferrer">
              Código-fonte
            </a>
          </p>
        )}
      </FormSection>
      {review && allTools(review).length > 0 && (
        <McpSection
          tools={review.mcpTools ?? []}
          writeTools={review.mcpWriteTools ?? []}
          enabled={mcp}
          off={off}
          serverOn={mcpServer}
          writeOn={mcpWrite}
          onChange={setMcp}
          onOffChange={setOff}
        />
      )}
      {review && review.requires.length > 0 && (
        <FormSection
          title="Acesso aos recursos do core"
          description="O que esta versão pede para consultar no Plantão365. Marque só o que você autoriza."
        >
          <AccessReview
            requires={review.requires}
            granted={granted}
            installed={review.installedVersion !== null}
            onToggle={toggle}
          />
        </FormSection>
      )}
      <FormActions
        busy={busy}
        onCancel={() => void navigate(back)}
        saveDisabled={!version || installed}
        saveLabel={installed ? 'Já instalada' : item.installedVersion ? 'Atualizar' : 'Instalar'}
      />
    </FormPage>
  );
}
