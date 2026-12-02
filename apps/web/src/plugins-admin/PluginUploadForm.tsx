import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePlugins } from '../plugins/PluginContext';
import { PLUGINS_PATH } from './paths';
import type { PluginReview } from './types';
import './plugins-admin.css';

const MAX_BYTES = 10 * 1024 * 1024;

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });

/**
 * Install manual de um pacote local (.p365) em duas etapas: escolher o arquivo e revisar
 * (compatibilidade, acessos ao core que o plugin pede e permissões que oferece) antes de instalar.
 */
export function PluginUploadForm() {
  const navigate = useNavigate();
  const [archive, setArchive] = useState<File | null>(null);
  const [encoded, setEncoded] = useState('');
  const [review, setReview] = useState<PluginReview | null>(null);
  const [granted, setGranted] = useState<ReadonlySet<string>>(new Set());
  const [enable, setEnable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { reload } = usePlugins();
  const back = () => void navigate(PLUGINS_PATH);

  const inspect = async () => {
    if (!archive) return setError('Escolha o pacote.');
    if (archive.size > MAX_BYTES) return setError('O pacote excede o tamanho máximo de 10 MB.');
    setBusy(true);
    try {
      const base64 = await toBase64(archive);
      const result = await api.post<{ review: PluginReview }>('/api/plugins/inspect', {
        archive: base64,
      });
      setEncoded(base64);
      setReview(result.review);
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
      await api.post('/api/plugins', {
        archive: encoded,
        acceptRisk: true,
        grants: review.requires.filter((r) => granted.has(r.scope)).map((r) => r.scope),
      });
      // Se só a habilitação falhar, o plugin já está instalado: volta à lista, que mostra a situação.
      if (enable) {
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
            { label: 'Instalar de arquivo' },
            { label: 'Revisão' },
          ]}
          title={`Revisar “${review.plugin.name}”`}
          description={
            review.plugin.description ??
            `${review.plugin.id} · versão ${review.plugin.version}${
              review.installedVersion ? ` (instalada: ${review.installedVersion})` : ''
            }`
          }
          onSubmit={() => setConfirming(true)}
        >
          <FormSection
            title="Compatibilidade"
            description="Versão do Plantão365 e do contrato de plugins que o pacote aceita."
          >
            <ul className="plugins-review-list ui-field--wide">
              <li>
                Plantão365:{' '}
                {review.app.required
                  ? `exige ${review.app.required}`
                  : 'o pacote não declara uma faixa de versões'}
                ; esta instalação é a {review.app.current}.{' '}
                <strong>{review.app.compatible ? 'Compatível.' : 'Incompatível.'}</strong>
              </li>
              <li>
                Contrato do kernel: exige {review.kernel.required}; esta instalação é a{' '}
                {review.kernel.current}.{' '}
                <strong>{review.kernel.compatible ? 'Compatível.' : 'Incompatível.'}</strong>
              </li>
            </ul>
            {incompatible && (
              <p className="alert ui-field--wide" role="alert">
                Este pacote não é compatível com esta instalação e não pode ser instalado. Use uma
                versão do plugin feita para esta versão do Plantão365.
              </p>
            )}
          </FormSection>
          <FormSection
            title="Acesso aos recursos do core"
            description="O que o plugin pede para consultar no Plantão365. Marque só o que você autoriza."
          >
            {review.requires.length === 0 ? (
              <p className="muted ui-field--wide">
                Este plugin não pede acesso a recursos do core.
              </p>
            ) : (
              review.requires.map((r) => (
                <label key={r.scope} className="ui-field ui-field--wide">
                  <span>
                    <input
                      type="checkbox"
                      checked={granted.has(r.scope)}
                      onChange={(e) => toggle(r.scope, e.target.checked)}
                    />{' '}
                    <strong>{r.label}</strong> <span className="muted">({r.scope})</span>
                  </span>
                  <span className="muted block">{r.description}</span>
                  <span className="muted block">Motivo informado pelo plugin: {r.reason}</span>
                </label>
              ))
            )}
            {review.requires.length > 0 && (
              <p className="muted ui-field--wide">
                Sem autorização o plugin é instalado, mas não recebe o recurso e pode não funcionar
                por completo. Para mudar depois, reinstale o pacote.
              </p>
            )}
          </FormSection>
          <FormSection
            title="Permissões oferecidas"
            description="Entram no cadastro de papéis; declarar não concede acesso a ninguém."
          >
            {review.permissions.length === 0 ? (
              <p className="muted ui-field--wide">Este plugin não declara permissões.</p>
            ) : (
              <ul className="plugins-review-list ui-field--wide">
                {review.permissions.map((p) => (
                  <li key={p.key}>
                    <strong>{p.label}</strong> <span className="muted">({p.key})</span>
                    <span className="muted block">{p.description}</span>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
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
                Desmarcado, um plugin novo fica só instalado; um já habilitado continua habilitado.
              </span>
            </label>
          </FormSection>
          <FormActions
            busy={busy}
            onCancel={() => {
              setReview(null);
              setConfirming(false);
            }}
            saveLabel="Instalar"
            saveDisabled={incompatible}
          />
        </FormPage>
        {confirming && (
          <ConfirmDialog
            title={`Instalar “${review.plugin.name}” ${review.plugin.version}?`}
            message="O código deste pacote vai rodar no servidor, com acesso aos dados de todas as equipes. Confirme apenas se você confia em quem o publicou e aceita o risco."
            confirmLabel="Aceito o risco, instalar"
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
      crumbs={[{ label: 'Plugins', to: PLUGINS_PATH }, { label: 'Instalar de arquivo' }]}
      title="Instalar de arquivo"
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
