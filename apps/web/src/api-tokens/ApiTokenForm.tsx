import { useId, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { useLoad } from '../plugins-admin/useLoad';
import { API_TOKENS_PATH } from './paths';
import { formatTokenDate, MAX_EXPIRES_DAYS, type ApiToken, type ApiTokenRole } from './types';

const crumbs = (label: string) => [
  { label: 'Perfil', to: '/profile' },
  { label: 'Integrações', to: API_TOKENS_PATH },
  { label },
];

/** Prazo na edição: manter o atual, contar um novo a partir de hoje ou tirar o prazo. */
type Expiry = 'keep' | 'days' | 'never';

/** `/profile/api-tokens/new` cria; `/profile/api-tokens/:id` edita e exclui. */
export function ApiTokenForm() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { can } = usePermissions();
  const fieldId = useId();
  const { data: roles, error: rolesError } = useLoad<ApiTokenRole[]>('/api/api-tokens/roles');
  // A criação não lê a lista: quem só tem `api-token:create` não pode listar.
  const { data: tokens, error: tokensError } = useLoad<ApiToken[]>(
    isNew ? null : '/api/api-tokens',
  );
  // null = ainda não editado: vale o que veio do registro.
  const [nameInput, setName] = useState<string | null>(null);
  const [roleInput, setRoleId] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<Expiry>(isNew ? 'days' : 'keep');
  const [days, setDays] = useState('90');
  const [invalid, setInvalid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // O segredo existe só na resposta da criação: fica na tela até a pessoa concluir.
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const back = () => void navigate(API_TOKENS_PATH);
  const token = tokens?.find((t) => t.id === id && !t.revokedAt);
  const name = nameInput ?? token?.name ?? '';
  const roleId = roleInput ?? token?.roleId ?? '';

  const save = async () => {
    const expires = expiry === 'days' ? Number(days) : null;
    if (!name.trim() || name.trim().length > 100) {
      return setInvalid('Informe um nome com até 100 caracteres.');
    }
    if (!roleId) return setInvalid('Escolha o papel do token.');
    if (
      expires !== null &&
      !(Number.isInteger(expires) && expires >= 1 && expires <= MAX_EXPIRES_DAYS)
    ) {
      return setInvalid(`A validade vai de 1 a ${MAX_EXPIRES_DAYS} dias.`);
    }
    setInvalid(null);
    setBusy(true);
    const base = { name: name.trim(), roleId };
    try {
      if (isNew) {
        const created = await api.post<{ token: string }>(
          '/api/api-tokens',
          { ...base, ...(expires !== null && { expiresInDays: expires }) },
          { successMessage: 'Token criado.' },
        );
        setSecret(created.token);
      } else {
        await api.patch(
          `/api/api-tokens/${id}`,
          { ...base, ...(expiry !== 'keep' && { expiresInDays: expires }) },
          { successMessage: 'Token salvo.' },
        );
        back();
      }
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/api/api-tokens/${id}`, { successMessage: 'Token excluído.' });
      back();
    } catch {
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  const copy = () =>
    void navigator.clipboard.writeText(secret!).then(
      () => setCopied(true),
      () => setInvalid('Não foi possível copiar. Selecione o token e copie manualmente.'),
    );

  if (secret !== null) {
    return (
      <FormPage crumbs={crumbs('Novo token')} title="Token criado" onSubmit={back}>
        <FormSection
          title={name.trim()}
          description="Copie agora. O token não será mostrado de novo."
        >
          <code style={{ display: 'block', wordBreak: 'break-all', userSelect: 'all' }}>
            {secret}
          </code>
          {invalid && (
            <p className="ui-field-error" role="alert">
              {invalid}
            </p>
          )}
        </FormSection>
        <div className="ui-actions">
          <span className="ui-actions-spacer" />
          <button type="button" className="btn" onClick={copy}>
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button type="submit" className="btn primary">
            Concluir
          </button>
        </div>
      </FormPage>
    );
  }

  const loadError =
    rolesError ?? tokensError ?? (!isNew && tokens && !token ? 'Token não encontrado.' : null);
  const title = isNew ? 'Novo token de API' : 'Editar token de API';
  const trail = crumbs(isNew ? 'Novo token' : (token?.name ?? 'Editar'));

  if (loadError) {
    return (
      <FormPage crumbs={trail} title="Token de API" onSubmit={back}>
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
  if (!roles || (!isNew && !tokens)) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  return (
    <>
      <FormPage crumbs={trail} title={title} onSubmit={() => void save()}>
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0 }}>
          <FormSection title="Identificação" description="O token age com as permissões do papel.">
            <div className="ui-fields">
              <label className="ui-field" htmlFor={`${fieldId}-name`}>
                Nome
                <input
                  id={`${fieldId}-name`}
                  type="text"
                  autoComplete="off"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="ui-field" htmlFor={`${fieldId}-role`}>
                Papel
                <select
                  id={`${fieldId}-role`}
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                >
                  <option value="">Selecione…</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </FormSection>
          <FormSection title="Validade" description="Depois do prazo o token deixa de funcionar.">
            <div className="ui-fields">
              <label className="ui-field" htmlFor={`${fieldId}-expiry`}>
                Prazo
                <select
                  id={`${fieldId}-expiry`}
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value as Expiry)}
                >
                  {token && (
                    <option value="keep">
                      Manter (
                      {token.expiresAt
                        ? `expira em ${formatTokenDate(token.expiresAt)}`
                        : 'não expira'}
                      )
                    </option>
                  )}
                  <option value="days">Definir em dias a partir de hoje</option>
                  <option value="never">Não expira</option>
                </select>
              </label>
              {expiry === 'days' && (
                <label className="ui-field" htmlFor={`${fieldId}-days`}>
                  Dias
                  <input
                    id={`${fieldId}-days`}
                    type="number"
                    min={1}
                    max={MAX_EXPIRES_DAYS}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </label>
              )}
            </div>
            {invalid && (
              <p className="ui-field-error" role="alert">
                {invalid}
              </p>
            )}
          </FormSection>
        </fieldset>
        <FormActions
          busy={busy}
          saveDisabled={!isNew && !can('api-token:edit')}
          onCancel={back}
          onDelete={!isNew && can('api-token:delete') ? () => setConfirming(true) : undefined}
        />
      </FormPage>
      {confirming && token && (
        <ConfirmDialog
          title={`Excluir “${token.name}”?`}
          message="Quem usa este token perde o acesso imediatamente. Não pode ser desfeito."
          confirmLabel="Excluir"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
