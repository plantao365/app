import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { usePlugins } from '../plugins/PluginContext';
import { AccessHint } from './AccessHint';
import { AccessStatusIcon, AccessStatusText } from './AccessStatus';
import { McpSection } from './McpSection';
import { PLUGINS_PATH, pluginUpdatePath } from './paths';
import {
  STATUS_LABELS,
  allTools,
  opensByDefault,
  toFormValues,
  toolChoice,
  toolsOff,
  toSettings,
  validateValues,
  type PluginCoreAccess,
  type PluginSummary,
  type SettingsField,
  type SettingsValues,
} from './types';

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Situação, configuração (gerada do settingsSchema) e remoção de um plugin. */
export function PluginForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const fieldId = useId();
  const { reload } = usePlugins();
  const { can } = usePermissions();
  const [plugin, setPlugin] = useState<PluginSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [mcp, setMcp] = useState(false);
  const [mcpServer, setMcpServer] = useState(true);
  const [mcpWrite, setMcpWrite] = useState(true);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [values, setValues] = useState<SettingsValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [purge, setPurge] = useState(false);
  const [authorizing, setAuthorizing] = useState<PluginCoreAccess | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<{ plugin: PluginSummary; mcpServer?: boolean; mcpWrite?: boolean }>(
        `/api/plugins/${id}`,
        controller.signal,
      )
      .then(({ plugin: p, mcpServer: server, mcpWrite: write }) => {
        setPlugin(p);
        setMcp(p.mcpEnabled ?? false);
        // Na edição vale o que está gravado; `isNew` só existe na revisão.
        setOff(toolsOff(p));
        setMcpServer(server !== false);
        setMcpWrite(write !== false);
        setEnabled(p.status === 'enabled');
        setValues(toFormValues(p.settingsSchema, p.settings));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : 'Não foi possível carregar o plugin.');
      });
    return () => controller.abort();
  }, [id]);

  const back = () => void navigate(PLUGINS_PATH);
  const crumbs = [{ label: 'Plugins', to: PLUGINS_PATH }, { label: plugin?.name ?? 'Plugin' }];

  if (loadError) {
    return (
      <FormPage crumbs={crumbs} title="Plugin" onSubmit={back}>
        <p className="alert" role="alert">
          {loadError}
        </p>
        <div className="ui-actions">
          <button type="button" className="btn" onClick={back}>
            Voltar para a listagem
          </button>
        </div>
      </FormPage>
    );
  }
  if (!plugin) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  const schema = plugin.settingsSchema;
  const settings = toSettings(schema, values);
  const settingsChanged = !sameJson(
    settings,
    toSettings(schema, toFormValues(schema, plugin.settings)),
  );
  const statusChanged = enabled !== (plugin.status === 'enabled');
  const tools = allTools(plugin);
  const toolsChanged = !sameJson(
    tools.filter((t) => off.has(t.name)).map((t) => t.name),
    tools.filter((t) => t.enabled === false).map((t) => t.name),
  );
  const mcpChanged = tools.length > 0 && (mcp !== plugin.mcpEnabled || toolsChanged);

  const save = async () => {
    const found = validateValues(schema, values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (!settingsChanged && !statusChanged && !mcpChanged) return back();
    setBusy(true);
    try {
      // Configuração antes de habilitar: o plugin já sobe com os valores novos.
      if (settingsChanged) {
        await api.put(
          `/api/plugins/${plugin.id}/settings`,
          { settings },
          {
            ...(statusChanged || mcpChanged
              ? { silentSuccess: true }
              : { successMessage: 'Plugin salvo.' }),
          },
        );
      }
      if (mcpChanged) {
        await api.put(
          `/api/plugins/${plugin.id}/mcp`,
          { enabled: mcp, ...toolChoice(plugin, off) },
          statusChanged
            ? { silentSuccess: true }
            : {
                successMessage:
                  mcp === plugin.mcpEnabled
                    ? 'Ferramentas MCP atualizadas.'
                    : mcp
                      ? 'MCP do plugin ativado.'
                      : 'MCP do plugin desativado.',
              },
        );
      }
      if (statusChanged) {
        await api.post(`/api/plugins/${plugin.id}/${enabled ? 'enable' : 'disable'}`, undefined, {
          successMessage: enabled ? 'Plugin habilitado.' : 'Plugin desabilitado.',
        });
      }
      back();
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      reload();
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/api/plugins/${plugin.id}${purge ? '?purge=true' : ''}`);
      setConfirmingDelete(false);
      back();
    } catch {
      setConfirmingDelete(false);
    } finally {
      reload();
      setBusy(false);
    }
  };

  const authorize = async (scope: string) => {
    setBusy(true);
    try {
      await api.post(
        `/api/plugins/${plugin.id}/grants`,
        { scopes: [scope] },
        { successMessage: 'Acesso autorizado.' },
      );
    } catch {
      // erro exibido pelo toast do interceptor
    }
    // Recarrega mesmo com falha: o acesso fica gravado ainda que o plugin não suba.
    try {
      const { plugin: p } = await api.get<{ plugin: PluginSummary }>(`/api/plugins/${plugin.id}`);
      setPlugin(p);
      setEnabled(p.status === 'enabled');
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      setAuthorizing(null);
      reload();
      setBusy(false);
    }
  };

  const field = (key: string, f: SettingsField) => {
    const id = `${fieldId}-${key}`;
    const value = values[key];
    const set = (v: string | boolean) => {
      setErrors({});
      setValues((all) => ({ ...all, [key]: v }));
    };
    const error = errors[key] && (
      <span className="ui-field-error" role="alert">
        {errors[key]}
      </span>
    );
    const hint = f.description && <span className="muted block">{f.description}</span>;
    if (f.type === 'boolean') {
      return (
        <label key={key} className="ui-field ui-field--wide">
          <span>
            <input
              type="checkbox"
              checked={value === true}
              onChange={(e) => set(e.target.checked)}
            />{' '}
            {f.title}
          </span>
          {hint}
        </label>
      );
    }
    return (
      <label key={key} className="ui-field ui-field--wide" htmlFor={id}>
        {f.title}
        {f.enum ? (
          <select id={id} value={String(value)} onChange={(e) => set(e.target.value)}>
            <option value="">—</option>
            {f.enum.map((o) => (
              <option key={String(o)} value={String(o)}>
                {String(o)}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={id}
            type={
              f.type !== 'string'
                ? 'number'
                : f.format === 'email'
                  ? 'email'
                  : f.format === 'uri'
                    ? 'url'
                    : 'text'
            }
            {...(f.type === 'integer' && { step: 1 })}
            value={String(value)}
            aria-invalid={errors[key] ? true : undefined}
            onChange={(e) => set(e.target.value)}
          />
        )}
        {hint}
        {error}
      </label>
    );
  };

  return (
    <>
      <FormPage
        crumbs={crumbs}
        title={plugin.name}
        description={plugin.description ?? `Versão ${plugin.version}.`}
        onSubmit={() => void save()}
      >
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0 }}>
          <FormSection title="Situação" description="Versão instalada e se o plugin está ativo.">
            <p>
              {plugin.id} · versão {plugin.version} · {STATUS_LABELS[plugin.status]}
            </p>
            {plugin.error && (
              <p className="alert" role="alert">
                {plugin.error}
              </p>
            )}
            {can('plugin:install') && (
              <p className="ui-field--wide">
                <Link to={pluginUpdatePath(plugin.id)} className="btn sm">
                  Atualizar
                </Link>
                <span className="muted block">
                  Instala um pacote de versão mais nova; status e configuração são mantidos.
                </span>
              </p>
            )}
            <label className="ui-field ui-field--wide">
              <span>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />{' '}
                Habilitado
              </span>
            </label>
          </FormSection>
          <McpSection
            tools={plugin.mcpTools ?? []}
            writeTools={plugin.mcpWriteTools ?? []}
            enabled={mcp}
            off={off}
            serverOn={mcpServer}
            writeOn={mcpWrite}
            disabled={!can('plugin:enable')}
            onChange={setMcp}
            onOffChange={setOff}
          />
          <FormSection
            title="Acesso ao core"
            description="Recursos do Plantão365 que o plugin pediu e se você os autorizou na instalação."
          >
            {plugin.requires.length === 0 ? (
              <p className="muted">Este plugin não pede acesso a recursos do core.</p>
            ) : (
              <details
                className="plugins-tools ui-field--wide"
                open={opensByDefault(
                  plugin.requires.length,
                  plugin.requires.some((r) => !r.granted),
                )}
              >
                <summary>
                  Acessos · {plugin.requires.filter((r) => r.granted).length} de{' '}
                  {plugin.requires.length} autorizados
                </summary>
                <ul className="plugins-access-list" aria-label="Acesso ao core">
                  {plugin.requires.map((r) => (
                    <li key={r.scope}>
                      <AccessStatusIcon granted={r.granted} />
                      <span>
                        <strong>{r.label}</strong> <span className="muted">({r.scope})</span>
                        <AccessStatusText granted={r.granted} />
                        <AccessHint label={r.label}>
                          <span className="block">{r.description}</span>
                          <span className="block">Motivo informado pelo plugin: {r.reason}</span>
                        </AccessHint>
                        {!r.granted && can('plugin:install') && (
                          <span className="block">
                            <button
                              type="button"
                              className="btn sm"
                              aria-label={`Autorizar ${r.label}`}
                              onClick={() => setAuthorizing(r)}
                            >
                              Autorizar
                            </button>
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {plugin.plantao365 && (
              <p className="muted ui-field--wide">
                Compatível com o Plantão365 {plugin.plantao365}.
              </p>
            )}
          </FormSection>
          <FormSection title="Configuração" description="Campos declarados pelo próprio plugin.">
            {schema && Object.keys(schema.properties).length > 0 ? (
              <div className="ui-fields">
                {Object.entries(schema.properties).map(([key, f]) => field(key, f))}
              </div>
            ) : (
              <p className="muted">Este plugin não tem configuração.</p>
            )}
          </FormSection>
        </fieldset>
        <FormActions
          busy={busy}
          onCancel={back}
          deleteLabel="Remover"
          onDelete={() => setConfirmingDelete(true)}
        />
      </FormPage>
      {authorizing && (
        <ConfirmDialog
          title={`Autorizar “${authorizing.label}”?`}
          message={`${authorizing.description} O plugin passa a ter esse acesso em todas as equipes; um plugin habilitado é reiniciado.`}
          confirmLabel="Autorizar"
          busy={busy}
          onConfirm={() => void authorize(authorizing.scope)}
          onCancel={() => setAuthorizing(null)}
        />
      )}
      {confirmingDelete && (
        <ConfirmDialog
          title={`Remover “${plugin.name}”?`}
          message="O plugin sai do menu e das telas e para de rodar em todas as réplicas."
          confirmLabel="Remover"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmingDelete(false)}
        >
          <label>
            <input type="checkbox" checked={purge} onChange={(e) => setPurge(e.target.checked)} />{' '}
            Apagar também os dados do plugin (não pode ser desfeito)
          </label>
        </ConfirmDialog>
      )}
    </>
  );
}
