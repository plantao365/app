import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import { describe } from '../schedule-admin/types';
import { FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { SETTINGS_PATH } from './paths';
import { CONSECUTIVE_SHIFTS_KEY, PARAMETER_DEFS, type TeamParameters } from './types';

/** Edição de um parâmetro da equipe; salvar e cancelar voltam à listagem. */
export function ParameterForm() {
  const { key } = useParams<{ key: string }>();
  const def = PARAMETER_DEFS.find((d) => d.key === key);
  const navigate = useNavigate();
  const [allow, setAllow] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!def) return;
    const controller = new AbortController();
    api
      .get<TeamParameters>('/api/parameters', controller.signal)
      .then((p) => setAllow(p.allowConsecutiveShifts))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(describe(err, 'Não foi possível carregar o parâmetro.'));
        }
      });
    return () => controller.abort();
  }, [def]);

  const back = () => void navigate(SETTINGS_PATH);
  const crumbs = [
    { label: 'Configurações', to: SETTINGS_PATH },
    { label: 'Parâmetros', to: SETTINGS_PATH },
    { label: def ? def.name : 'Parâmetro' },
  ];

  const error = !def ? 'Parâmetro não encontrado.' : loadError;
  if (error) {
    return (
      <FormPage crumbs={crumbs} title="Parâmetro" onSubmit={back}>
        <p className="alert" role="alert">
          {error}
        </p>
        <Link to={SETTINGS_PATH} className="btn">
          Voltar para a listagem
        </Link>
      </FormPage>
    );
  }
  if (allow === null) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  const save = async () => {
    setBusy(true);
    try {
      await api.put<TeamParameters>(
        '/api/parameters',
        { allowConsecutiveShifts: allow },
        { successMessage: 'Parâmetro atualizado. Vale para os próximos rascunhos gerados.' },
      );
      back();
    } catch {
      // O interceptor já exibe o toast de erro.
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormPage
      crumbs={crumbs}
      title={`Editar parâmetro: ${def!.name.toLowerCase()}`}
      description="Vale para os próximos rascunhos gerados; escalas já geradas não mudam."
      onSubmit={() => void save()}
    >
      {def!.key === CONSECUTIVE_SHIFTS_KEY && (
        <FormSection
          title="Mesma pessoa em dias seguidos"
          description="Não permitido: a escala evita a mesma pessoa no sobreaviso em dois dias seguidos, inclusive em relação ao último plantão publicado. Se não houver outro membro disponível no dia, o plantão é atribuído mesmo assim e o relatório de geração avisa."
        >
          <fieldset className="ui-choice-group">
            <legend>Valor</legend>
            <div className="ui-choice-row">
              <label className="ui-choice">
                <input
                  type="radio"
                  name="allow-consecutive"
                  checked={allow}
                  onChange={() => setAllow(true)}
                />
                Permitido
              </label>
              <label className="ui-choice">
                <input
                  type="radio"
                  name="allow-consecutive"
                  checked={!allow}
                  onChange={() => setAllow(false)}
                />
                Não permitido
              </label>
            </div>
          </fieldset>
        </FormSection>
      )}
      <FormActions busy={busy} onCancel={back} />
    </FormPage>
  );
}
