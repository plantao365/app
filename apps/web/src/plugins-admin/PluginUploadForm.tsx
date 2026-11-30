import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePlugins } from '../plugins/PluginContext';
import { PLUGINS_PATH } from './paths';
import './plugins-admin.css';

const MAX_BYTES = 10 * 1024 * 1024;

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });

/** Install manual de um pacote local (.p365). */
export function PluginUploadForm() {
  const navigate = useNavigate();
  const [archive, setArchive] = useState<File | null>(null);
  const [enable, setEnable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { reload } = usePlugins();
  const back = () => void navigate(PLUGINS_PATH);

  const askToInstall = () => {
    if (!archive) return setError('Escolha o pacote.');
    if (archive.size > MAX_BYTES) return setError('O pacote excede o tamanho máximo de 10 MB.');
    setConfirming(true);
  };

  const install = async () => {
    if (!archive) return;
    setBusy(true);
    try {
      const installed = await api.post<{ plugin: { id: string } }>('/api/plugins', {
        archive: await toBase64(archive),
        acceptRisk: true,
      });
      // Se só a habilitação falhar, o plugin já está instalado: volta à lista, que mostra a situação.
      if (enable) {
        await api.post(`/api/plugins/${installed.plugin.id}/enable`).catch(() => undefined);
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

  const picker = (label: string, accept: string, set: (f: File | null) => void) => (
    <label className="ui-field ui-field--wide">
      {label}
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          setError(null);
          set(e.target.files?.[0] ?? null);
        }}
      />
    </label>
  );

  return (
    <>
      <FormPage
        crumbs={[{ label: 'Plugins', to: PLUGINS_PATH }, { label: 'Instalar de arquivo' }]}
        title="Instalar de arquivo"
        onSubmit={askToInstall}
      >
        <FormSection title="Pacote" description="Arquivo gerado por plantao-plugin pack.">
          <p className="plugins-warning ui-field--wide">
            <strong>Atenção: instalar um plugin executa código no servidor, sem isolamento.</strong>{' '}
            Ele pode ler, alterar e apagar dados (inclusive pessoais), acessar as credenciais da
            aplicação e enviar informações para fora. O app não verifica quem publicou o pacote nem
            se o código é seguro. Instale apenas plugins de quem você confia.
          </p>
          {picker('Pacote (.p365)', '.p365', setArchive)}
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
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
        </FormSection>
        <FormActions busy={busy} onCancel={back} saveLabel="Instalar" />
      </FormPage>
      {confirming && archive && (
        <ConfirmDialog
          title={`Instalar “${archive.name}”?`}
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
