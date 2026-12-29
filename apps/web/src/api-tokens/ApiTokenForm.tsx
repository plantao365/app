import { useId, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmDialog, formatDate, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { usePermissions } from '../auth/usePermissions';
import { useLoad } from '../plugins-admin/useLoad';
import { API_TOKENS_PATH } from './paths';
import { PermissionPicker } from './PermissionPicker';
import { EXPIRY_DAYS, isRead, parseTokenDate, type ApiToken, type ApiTokenOptions } from './types';
import './api-tokens.css';

const crumbs = (label: string) => [
  { label: 'Perfil', to: '/profile' },
  { label: 'Integrações', to: API_TOKENS_PATH },
  { label },
];

/** `/profile/api-tokens/new` cria; `/profile/api-tokens/:id` edita e exclui. */
export function ApiTokenForm() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { can } = usePermissions();
  const { user } = useAuth();
  const fieldId = useId();
  const mayWrite = isNew || can('api-token:edit');
  const { data: options, error: optionsError } = useLoad<ApiTokenOptions>(
    mayWrite ? '/api/api-tokens/options' : null,
  );
  // A criação não lê a lista: quem só tem `api-token:create` não pode listar.
  const { data: tokens, error: tokensError } = useLoad<ApiToken[]>(
    isNew ? null : '/api/api-tokens',
  );
  const token = tokens?.find((t) => t.id === id && !t.revokedAt);
  // null = ainda não editado: vale o que veio do registro.
  const [nameInput, setName] = useState<string | null>(null);
  const [teamInput, setTeams] = useState<string[] | null>(null);
  const [permissionInput, setPermissions] = useState<Set<string> | null>(null);
  // 'keep' só existe na edição.
  const [days, setDays] = useState(isNew ? '90' : 'keep');
  const [invalid, setInvalid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // O segredo existe só na resposta da criação: fica na tela até a pessoa concluir.
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const back = () => void navigate(API_TOKENS_PATH);

  const name = nameInput ?? token?.name ?? '';
  const onlyTeam = isNew && options?.teams.length === 1 ? [options.teams[0]!.id] : [];
  const teamIds = (teamInput ?? token?.teamIds ?? onlyTeam).filter((t) =>
    options?.teams.some((o) => o.id === t),
  );
  const grantable = new Set(
    options?.teams.filter((t) => teamIds.includes(t.id)).flatMap((t) => t.permissions),
  );
  const available = options?.permissions.filter((p) => grantable.has(p.key)) ?? [];
  const marked = permissionInput ?? new Set(token?.permissions ?? []);
  // O que o dono perdeu desde a criação sai do token ao salvar.
  const selected = new Set(available.filter((p) => marked.has(p.key)).map((p) => p.key));
  const writes = available.some((p) => selected.has(p.key) && !isRead(p));

  const save = async () => {
    if (!name.trim() || name.trim().length > 100) {
      return setInvalid('Informe um nome com até 100 caracteres.');
    }
    if (teamIds.length === 0) return setInvalid('Escolha ao menos uma equipe.');
    if (selected.size === 0) return setInvalid('Escolha ao menos uma permissão.');
    setInvalid(null);
    setBusy(true);
    const body = {
      name: name.trim(),
      teamIds,
      permissions: [...selected],
      ...(days !== 'keep' && { expiresInDays: Number(days) }),
    };
    try {
      if (isNew) {
        const created = await api.post<{ token: string }>('/api/api-tokens', body, {
          successMessage: 'Token criado.',
        });
        setSecret(created.token);
      } else {
        await api.patch(`/api/api-tokens/${id}`, body, { successMessage: 'Token salvo.' });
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
    optionsError ?? tokensError ?? (!isNew && tokens && !token ? 'Token não encontrado.' : null);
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
  if ((mayWrite && !options) || (!isNew && !token)) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  const own = isNew || token?.ownerId === user?.id;
  const readOnlyReason = !isNew
    ? token!.permissions === null
      ? `Token antigo, com o papel ${token!.roleName ?? 'removido'}. Não pode ser editado: exclua e crie um novo.`
      : !own
        ? `Token de ${token!.ownerName}. Só o dono pode editar.`
        : !mayWrite
          ? 'Você não tem permissão para editar tokens.'
          : null
    : null;
  // Sem `api-token:delete`, a listagem só traz os próprios.
  const mayDelete = can('api-token:delete') || (own && can('api-token:edit'));
  const onDelete = !isNew && mayDelete ? () => setConfirming(true) : undefined;

  return (
    <>
      <FormPage crumbs={trail} title={title} onSubmit={() => void save()}>
        {readOnlyReason ? (
          <p className="alert" role="status">
            {readOnlyReason}
          </p>
        ) : (
          <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0 }}>
            <FormSection
              title="Identificação"
              description="O token age em seu nome. Se você perder um acesso, ele também perde."
            >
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
                <label className="ui-field" htmlFor={`${fieldId}-days`}>
                  Validade
                  <select
                    id={`${fieldId}-days`}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  >
                    {token?.expiresAt && (
                      <option value="keep">
                        Manter (expira em {formatDate(parseTokenDate(token.expiresAt))})
                      </option>
                    )}
                    {EXPIRY_DAYS.map((n) => (
                      <option key={n} value={n}>
                        {n === 365 ? '1 ano' : `${n} dias`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </FormSection>
            <FormSection title="Onde vale" description="O token só age nas equipes marcadas.">
              <div className="token-checks">
                {options!.teams.map((team) => (
                  <label key={team.id}>
                    <input
                      type="checkbox"
                      checked={teamIds.includes(team.id)}
                      onChange={(e) =>
                        setTeams(
                          e.target.checked
                            ? [...teamIds, team.id]
                            : teamIds.filter((t) => t !== team.id),
                        )
                      }
                    />
                    {team.name}
                    <span className="muted">você é {team.roleName}</span>
                  </label>
                ))}
              </div>
            </FormSection>
            <FormSection title="Permissões" description="Aparece só o que você pode conceder.">
              {teamIds.length === 0 ? (
                <p className="muted">Escolha uma equipe para ver as permissões.</p>
              ) : (
                <PermissionPicker
                  available={available}
                  selected={selected}
                  onChange={setPermissions}
                />
              )}
              <p className="muted" role="status">
                {selected.size === 1 ? '1 permissão' : `${selected.size} permissões`} em{' '}
                {teamIds.length === 1 ? '1 equipe' : `${teamIds.length} equipes`}
                {selected.size > 0 &&
                  (writes ? '. Inclui ações de escrita.' : '. Somente leitura.')}
              </p>
              {invalid && (
                <p className="ui-field-error" role="alert">
                  {invalid}
                </p>
              )}
            </FormSection>
          </fieldset>
        )}
        <FormActions
          busy={busy}
          saveDisabled={readOnlyReason !== null}
          onCancel={back}
          onDelete={onDelete}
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
