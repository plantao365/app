import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePlugins } from '../plugins/PluginContext';
import { AccessReview } from './AccessReview';
import { AccessStatusIcon } from './AccessStatus';
import { McpSection } from './McpSection';
import { PLUGINS_PATH, pluginAdminPath } from './paths';
import { allTools, installMcp, toolsOff, type PluginReview } from './types';
import './plugins-admin.css';

const MAX_BYTES = 10 * 1024 * 1024;

/** `x.y.z` maior que `y` (sufixo de pré-release ignorado), como a API confere. */
const isNewer = (x: string, y: string) => {
  const a = x.split('-')[0]!.split('.').map(Number);
  const b = y.split('-')[0]!.split('.').map(Number);
  return (a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!) > 0;
};

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });

/** Ícone do estado; compatível só é lido pelo leitor de tela, incompatível também aparece escrito. */
function Compatibility({ ok }: { ok: boolean }) {
  return (
    <>
      <AccessStatusIcon granted={ok} />{' '}
      <strong className={ok ? 'sr-only' : 'plugins-access-denied'}>
        {ok ? 'Compatível' : 'Incompatível'}
      </strong>
    </>
  );
}

/**
 * Install manual de um pacote local (.p365) em duas etapas: escolher o arquivo e revisar
 * (compatibilidade, acessos ao core que o plugin pede e permissões que oferece) antes de instalar.
 * Na rota `/plugins/:id/update` atualiza o plugin já instalado: o pacote tem de ser dele e mais novo.
 */
export function PluginUploadForm() {
  const { id: updateId } = useParams<{ id: string }>();
  const verb = updateId ? 'Atualizar' : 'Instalar';
  const navigate = useNavigate();
  const [archive, setArchive] = useState<File | null>(null);
  const [encoded, setEncoded] = useState('');
  const [review, setReview] = useState<PluginReview | null>(null);
  const [granted, setGranted] = useState<ReadonlySet<string>>(new Set());
  const [enable, setEnable] = useState(false);
  const [mcp, setMcp] = useState(true);
  const [mcpServer, setMcpServer] = useState(true);
  const [mcpWrite, setMcpWrite] = useState(true);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { reload } = usePlugins();
  const listPath = updateId ? pluginAdminPath(updateId) : PLUGINS_PATH;
  const back = () => void navigate(listPath);

  const inspect = async () => {
    if (!archive) return setError('Escolha o pacote.');
    if (archive.size > MAX_BYTES) return setError('O pacote excede o tamanho máximo de 10 MB.');
    setBusy(true);
    try {
      const base64 = await toBase64(archive);
      const result = await api.post<{
        review: PluginReview;
        mcpServer?: boolean;
        mcpWrite?: boolean;
      }>('/api/plugins/inspect', { archive: base64 });
      const { plugin, installedVersion } = result.review;
      if (updateId && plugin.id !== updateId) {
        return setError(`Este pacote é do plugin ${plugin.id}, não de ${updateId}.`);
      }
      if (updateId && installedVersion && !isNewer(plugin.version, installedVersion)) {
        return setError(
          `A versão ${plugin.version} não é mais nova que a instalada (${installedVersion}).`,
        );
      }
      setEncoded(base64);
      setReview(result.review);
      setMcp(result.review.mcpEnabled ?? true);
      setOff(toolsOff(result.review));
      setMcpServer(result.mcpServer !== false);
      setMcpWrite(result.mcpWrite !== false);
      // Autorização é explícita: começa só com o que já havia sido concedido a este plugin.
      setGranted(new Set(result.review.requires.filter((r) => r.granted).map((r) => r.scope)));
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    if (!review) return;
    setBusy(true);
    try {
      await api.post(updateId ? `/api/plugins/${updateId}/update` : '/api/plugins', {
        archive: encoded,
        acceptRisk: true,
        grants: review.requires.filter((r) => granted.has(r.scope)).map((r) => r.scope),
        ...installMcp(review, mcp, off),
      });
      // Se só a habilitação falhar, o plugin já está instalado: volta à lista, que mostra a situação.
      if (enable && !updateId) {
        await api.post(`/api/plugins/${review.plugin.id}/enable`).catch(() => undefined);
      }
      back();
    } catch {
      // erro exibido pelo toast do interceptor
      setConfirming(false);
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

  if (review) {
    const incompatible = !review.compatible;
    return (
      <>
        <FormPage
          crumbs={[
            { label: 'Plugins', to: PLUGINS_PATH },
            { label: updateId ? `Atualizar ${review.plugin.name}` : 'Instalar de arquivo' },
            { label: 'Revisão' },
          ]}
          title={`Revisar “${review.plugin.name}”`}
          description={`Versão ${review.plugin.version}${
            review.installedVersion ? ` (instalada: ${review.installedVersion})` : ''
          } · ${review.plugin.description ?? review.plugin.id}`}
          onSubmit={() => setConfirming(true)}
        >
          <ul className="plugins-review-list plugins-compat">
            <li>
              Plantão365:{' '}
              {review.app.required
                ? `exige ${review.app.required}`
                : 'o pacote não declara uma faixa de versões'}
              ; esta instalação é a {review.app.current}.{' '}
              <Compatibility ok={review.app.compatible} />
            </li>
            <li>
              Contrato do kernel: exige {review.kernel.required}; esta instalação é a{' '}
              {review.kernel.current}. <Compatibility ok={review.kernel.compatible} />
            </li>
          </ul>
          {incompatible && (
            <p className="alert" role="alert">
              Este pacote não é compatível com esta instalação e não pode ser instalado. Use uma
              versão do plugin feita para esta versão do Plantão365.
            </p>
          )}
          {allTools(review).length > 0 && (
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
          <FormSection
            title="Acesso aos recursos do core"
            description="O que o plugin pede para consultar no Plantão365. Marque só o que você autoriza."
          >
            <p className="plugins-warning ui-field--wide">
              Marcar e desmarcar aqui orienta um plugin bem-comportado, mas não o isola: o código
              roda sem sandbox e pode ler, alterar ou enviar qualquer dado do servidor de outro
              jeito. Estes escopos não são uma barreira de segurança — o controle real é só instalar
              plugins de quem você confia.
            </p>
            {review.requires.length === 0 ? (
              <p className="muted ui-field--wide">
                Este plugin não pede acesso a recursos do core.
              </p>
            ) : (
              <AccessReview
                requires={review.requires}
                granted={granted}
                installed={review.installedVersion !== null}
                onToggle={toggle}
              />
            )}
          </FormSection>
          <FormSection
            title="Permissões oferecidas"
            description="Entram no cadastro de papéis; declarar não concede acesso a ninguém."
          >
            {review.permissions.length === 0 ? (
              <p className="muted ui-field--wide">Este plugin não declara permissões.</p>
            ) : (
              <details className="plugins-tools ui-field--wide">
                <summary>
                  {review.permissions.length}{' '}
                  {review.permissions.length === 1 ? 'permissão' : 'permissões'}
                </summary>
                <ul className="plugins-review-list">
                  {review.permissions.map((p) => (
                    <li key={p.key}>
                      <strong>{p.label}</strong> <span className="muted">({p.key})</span>
                      <span className="muted block">{p.description}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </FormSection>
          {!updateId && (
            <FormSection title="Depois de instalar">
              <label className="ui-field ui-field--wide">
                <span>
                  <input
                    type="checkbox"
                    checked={enable}
                    onChange={(e) => setEnable(e.target.checked)}
                  />{' '}
                  Habilitar após instalar
                </span>
                <span className="muted block">
                  Desmarcado, um plugin novo fica só instalado; um já habilitado continua
                  habilitado.
                </span>
              </label>
            </FormSection>
          )}
          <FormActions
            busy={busy}
            onCancel={() => {
              setReview(null);
              setConfirming(false);
            }}
            saveLabel={verb}
            saveDisabled={incompatible}
          />
        </FormPage>
        {confirming && (
          <ConfirmDialog
            title={`${verb} “${review.plugin.name}” ${review.plugin.version}?`}
            message="O código deste pacote vai rodar no servidor, com acesso aos dados de todas as equipes. Confirme apenas se você confia em quem o publicou e aceita o risco."
            confirmLabel={`Aceito o risco, ${verb.toLowerCase()}`}
            busy={busy}
            onConfirm={() => void install()}
            onCancel={() => setConfirming(false)}
          />
        )}
      </>
    );
  }

  return (
    <FormPage
      crumbs={[
        { label: 'Plugins', to: PLUGINS_PATH },
        ...(updateId ? [{ label: updateId, to: listPath }] : []),
        { label: updateId ? 'Atualizar' : 'Instalar de arquivo' },
      ]}
      title={updateId ? `Atualizar ${updateId}` : 'Instalar de arquivo'}
      onSubmit={() => void inspect()}
    >
      <FormSection title="Pacote" description="Arquivo gerado por plantao-plugin pack.">
        <p className="plugins-warning ui-field--wide">
          <strong>Atenção: instalar um plugin executa código no servidor, sem isolamento.</strong>{' '}
          Ele pode ler, alterar e apagar dados (inclusive pessoais), acessar as credenciais da
          aplicação e enviar informações para fora. O app não verifica quem publicou o pacote nem se
          o código é seguro. Instale apenas plugins de quem você confia.
        </p>
        <label className="ui-field ui-field--wide">
          Pacote (.p365)
          <input
            type="file"
            accept=".p365"
            onChange={(e) => {
              setError(null);
              setArchive(e.target.files?.[0] ?? null);
            }}
          />
        </label>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
      </FormSection>
      <FormActions busy={busy} onCancel={back} saveLabel="Revisar" />
    </FormPage>
  );
}
