import { useEffect, useId, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { ROLES_PATH } from './paths';
import { PermissionsGrid } from './PermissionsGrid';
import {
  EMPTY_ROLE,
  usageLabel,
  validateRole,
  type PermissionGroup,
  type Role,
  type RoleFormErrors,
  type RoleFormValues,
} from './types';
import './roles-admin.css';

/** Cadastro, edição e exclusão de um papel (rota própria, separada da listagem). */
export function RoleForm() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { can } = usePermissions();
  const fieldId = useId();
  const [role, setRole] = useState<Role | null>(null);
  const [catalog, setCatalog] = useState<PermissionGroup[] | null>(null);
  const [values, setValues] = useState<RoleFormValues>(EMPTY_ROLE);
  const [loaded, setLoaded] = useState(isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<RoleFormErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      api.get<PermissionGroup[]>('/api/permissions', signal),
      id === undefined ? Promise.resolve(null) : api.get<Role>(`/api/roles/${id}`, signal),
    ])
      .then(([groups, found]) => {
        setCatalog(groups);
        if (found) {
          setRole(found);
          setValues({
            name: found.name,
            description: found.description,
            permissions: found.permissions,
            isDefault: found.isDefault,
          });
        }
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : 'Não foi possível carregar o papel.');
      });
    return () => controller.abort();
  }, [id]);

  const back = () => void navigate(ROLES_PATH);
  const crumbs = [
    { label: 'Papéis', to: ROLES_PATH },
    { label: isNew ? 'Novo papel' : (role?.name ?? 'Editar') },
  ];

  if (loadError) {
    return (
      <FormPage crumbs={crumbs} title="Papel" onSubmit={back}>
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
  if (!loaded || catalog === null) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  const readOnly = role?.systemKey === 'admin' || (!isNew && !can('role:edit'));
  const selected: ReadonlySet<string> = new Set(values.permissions);
  const inUse = (role?.usageCount ?? 0) > 0;
  const canDelete =
    !isNew && role !== null && role.systemKey === null && !role.isDefault && can('role:delete');

  const patch = (p: Partial<RoleFormValues>) => {
    setErrors({});
    setValues((v) => ({ ...v, ...p }));
  };
  const toggle = (keys: string[], on: boolean) =>
    setValues((v) => {
      const rest = v.permissions.filter((k) => !keys.includes(k));
      return { ...v, permissions: on ? [...rest, ...keys] : rest };
    });

  const save = async () => {
    const found = validateRole(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const body = {
      name: values.name.trim(),
      description: values.description.trim(),
      permissions: values.permissions,
      // Só envia ao marcar: desmarcar o padrão atual é recusado, e o padrão muda ao marcar outro.
      ...(values.isDefault && !role?.isDefault ? { isDefault: true } : {}),
    };
    setBusy(true);
    try {
      if (isNew) await api.post('/api/roles', body, { successMessage: 'Papel cadastrado.' });
      else await api.put(`/api/roles/${id}`, body, { successMessage: 'Papel salvo.' });
      back();
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/api/roles/${id}`, { successMessage: 'Papel excluído.' });
      setConfirmingDelete(false);
      back();
    } catch {
      setConfirmingDelete(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <FormPage
        crumbs={crumbs}
        title={isNew ? 'Novo papel' : readOnly ? 'Papel' : 'Editar papel'}
        description={
          role?.systemKey === 'admin'
            ? 'O papel Admin concede todas as permissões, inclusive as de plugins, e não pode ser alterado.'
            : undefined
        }
        onSubmit={() => (readOnly ? back() : void save())}
      >
        <fieldset disabled={busy || readOnly} style={{ border: 0, margin: 0, padding: 0 }}>
          <FormSection title="Identificação" description="Nome e descrição do papel.">
            <div className="ui-fields roles-fields">
              <label className="ui-field" htmlFor={`${fieldId}-name`}>
                Nome
                <input
                  id={`${fieldId}-name`}
                  type="text"
                  autoComplete="off"
                  value={values.name}
                  aria-invalid={errors.name !== undefined}
                  onChange={(e) => patch({ name: e.target.value })}
                />
                {errors.name && (
                  <span className="ui-field-error" role="alert">
                    {errors.name}
                  </span>
                )}
              </label>
              <label className="ui-field" htmlFor={`${fieldId}-description`}>
                Descrição
                <textarea
                  id={`${fieldId}-description`}
                  rows={2}
                  value={values.description}
                  aria-invalid={errors.description !== undefined}
                  onChange={(e) => patch({ description: e.target.value })}
                />
                {errors.description && (
                  <span className="ui-field-error" role="alert">
                    {errors.description}
                  </span>
                )}
              </label>
            </div>
            {role?.systemKey !== 'admin' && (
              <label className="ui-choice" htmlFor={`${fieldId}-default`}>
                <input
                  id={`${fieldId}-default`}
                  type="checkbox"
                  checked={values.isDefault}
                  disabled={role?.isDefault === true}
                  onChange={(e) => patch({ isDefault: e.target.checked })}
                />
                Papel padrão
                <span className="muted">
                  {' '}
                  Vale para quem não tem papel na equipe selecionada. Só um papel é o padrão; para
                  trocá-lo, marque outro.
                </span>
              </label>
            )}
            {role && (
              <p className="muted">
                Em uso: {usageLabel(role.usageCount)}.
                {role.systemKey === 'guest' && ' Papel de sistema: não pode ser excluído.'}
                {role.isDefault && ' Papel padrão: não pode ser excluído.'}
              </p>
            )}
          </FormSection>
        </fieldset>
        <FormSection
          title="Permissões"
          description="Marque as ações que o papel concede. Use a busca e os filtros para localizar por recurso ou origem (core ou plugin)."
        >
          <PermissionsGrid
            catalog={catalog}
            selected={selected}
            disabled={busy || readOnly}
            onToggle={toggle}
          />
        </FormSection>
        {!isNew && canDelete && inUse && (
          <p className="muted" role="status">
            Este papel está em uso e não pode ser excluído. Troque o papel de quem o usa antes.
          </p>
        )}
        {readOnly ? (
          <div className="ui-actions">
            <span className="ui-actions-spacer" />
            <button type="button" className="btn" onClick={back}>
              Voltar
            </button>
          </div>
        ) : (
          <FormActions
            busy={busy}
            onCancel={back}
            onDelete={canDelete && !inUse ? () => setConfirmingDelete(true) : undefined}
          />
        )}
      </FormPage>
      {confirmingDelete && role && (
        <ConfirmDialog
          title={`Excluir “${role.name}”?`}
          message="O papel e suas permissões são removidos. Não pode ser desfeito."
          confirmLabel="Excluir"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </>
  );
}
