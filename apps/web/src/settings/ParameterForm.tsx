import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { describe } from '../schedule-admin/types';
import { FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { SETTINGS_PATH } from './paths';
import {
  AUDIT_RETENTION_KEY,
  AUDIT_RETENTION_MAX_DAYS,
  AUDIT_RETENTION_MIN_DAYS,
  CONSECUTIVE_SHIFTS_KEY,
  GENERATION_WINDOW_KEY,
  GENERATION_WINDOW_MAX_DAYS,
  GENERATION_WINDOW_MIN_DAYS,
  MCP_SERVER_KEY,
  MCP_WRITE_KEY,
  fetchParameterValues,
  PARAMETER_DEFS,
  PENDING_MEMBERS_KEY,
  type ParameterValues,
} from './types';

/** Valor digitado válido: inteiro entre o mínimo e o máximo de dias. */
const parseDays = (text: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
};

/** Edição de um parâmetro da equipe; salvar e cancelar voltam à listagem. */
export function ParameterForm() {
  const { key } = useParams<{ key: string }>();
  const { can } = usePermissions();
  // Sem a permissão, o parâmetro responde como inexistente.
  const def = PARAMETER_DEFS.find((d) => d.key === key && (!d.permission || can(d.permission)));
  const isMcp = def?.permission === 'mcp:edit';
  const includeAudit = can('audit:view');
  const navigate = useNavigate();
  const [allow, setAllow] = useState<boolean | null>(null);
  const [includePending, setIncludePending] = useState<boolean | null>(null);
  const [days, setDays] = useState<string | null>(null);
  const [windowDays, setWindowDays] = useState<string | null>(null);
  const [mcpOn, setMcpOn] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!def) return;
    const controller = new AbortController();
    fetchParameterValues(
      (url, signal) => api.get(url, signal),
      controller.signal,
      isMcp,
      includeAudit,
    )
      .then((p: ParameterValues) => {
        setAllow(p.allowConsecutiveShifts);
        setIncludePending(p.includePendingMembers);
        setDays(String(p.auditRetentionDays));
        setWindowDays(String(p.generationWindowDays));
        if (p.mcp) setMcpOn(def.key === MCP_WRITE_KEY ? p.mcp.writeEnabled : p.mcp.enabled);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(describe(err, 'Não foi possível carregar o parâmetro.'));
        }
      });
    return () => controller.abort();
  }, [def, isMcp, includeAudit]);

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
  if (
    allow === null ||
    includePending === null ||
    days === null ||
    windowDays === null ||
    (isMcp && mcpOn === null)
  ) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  const isRetention = def!.key === AUDIT_RETENTION_KEY;
  const isWindow = def!.key === GENERATION_WINDOW_KEY;
  const parsedDays = parseDays(days, AUDIT_RETENTION_MIN_DAYS, AUDIT_RETENTION_MAX_DAYS);
  const parsedWindow = parseDays(
    windowDays,
    GENERATION_WINDOW_MIN_DAYS,
    GENERATION_WINDOW_MAX_DAYS,
  );
  const daysError =
    isRetention && parsedDays === null
      ? `Informe um número inteiro de dias entre ${AUDIT_RETENTION_MIN_DAYS} e ${AUDIT_RETENTION_MAX_DAYS}.`
      : isWindow && parsedWindow === null
        ? `Informe um número inteiro de dias entre ${GENERATION_WINDOW_MIN_DAYS} e ${GENERATION_WINDOW_MAX_DAYS}.`
        : null;

  const save = async () => {
    if (daysError) return;
    setBusy(true);
    try {
      if (isMcp) {
        await api.put(
          '/api/parameters/mcp',
          def!.key === MCP_WRITE_KEY ? { writeEnabled: mcpOn } : { enabled: mcpOn },
          { successMessage: 'Parâmetro atualizado. Já está valendo.' },
        );
      } else if (isRetention) {
        await api.put(
          '/api/parameters/audit-retention',
          { days: parsedDays },
          {
            successMessage:
              'Parâmetro atualizado. Registros mais antigos são excluídos no próximo login.',
          },
        );
      } else if (isWindow) {
        await api.put(
          '/api/parameters',
          { generationWindowDays: parsedWindow },
          { successMessage: 'Parâmetro atualizado. Vale para as próximas escalas geradas.' },
        );
      } else if (def!.key === PENDING_MEMBERS_KEY) {
        await api.put(
          '/api/parameters',
          { includePendingMembers: includePending },
          { successMessage: 'Parâmetro atualizado. Vale para os próximos rascunhos gerados.' },
        );
      } else {
        await api.put(
          '/api/parameters',
          { allowConsecutiveShifts: allow },
          { successMessage: 'Parâmetro atualizado. Vale para os próximos rascunhos gerados.' },
        );
      }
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
      description={
        isMcp
          ? 'Vale para todas as equipes, a partir de agora.'
          : isRetention
            ? 'Vale para todas as equipes; a limpeza roda a cada login.'
            : 'Vale para os próximos rascunhos gerados; escalas já geradas não mudam.'
      }
      onSubmit={() => void save()}
    >
      {def!.key === CONSECUTIVE_SHIFTS_KEY && (
        <FormSection
          title="Mesma pessoa em dias seguidos"
          description="Permitido: a mesma pessoa pode ficar no sobreaviso em dois dias seguidos. Não permitido: a escala evita essa repetição, inclusive em relação ao último plantão publicado; se não houver outro membro disponível no dia, o plantão é atribuído mesmo assim e o relatório de geração avisa."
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
      {def!.key === PENDING_MEMBERS_KEY && (
        <FormSection
          title="Membros com convite pendente"
          description="Sim: quem foi convidado e ainda não aceitou entra no rodízio, desde que ativo e participante da rotação. Não: só quem já aceitou o convite entra. Convites recusados nunca entram."
        >
          <fieldset className="ui-choice-group">
            <legend>Valor</legend>
            <div className="ui-choice-row">
              <label className="ui-choice">
                <input
                  type="radio"
                  name="include-pending"
                  checked={includePending}
                  onChange={() => setIncludePending(true)}
                />
                Sim
              </label>
              <label className="ui-choice">
                <input
                  type="radio"
                  name="include-pending"
                  checked={!includePending}
                  onChange={() => setIncludePending(false)}
                />
                Não
              </label>
            </div>
          </fieldset>
        </FormSection>
      )}
      {isWindow && (
        <FormSection
          title="Janela de geração"
          description="A escala só pode ser gerada até hoje mais esse número de dias. Se a data final do período passar do limite, a geração é bloqueada com um aviso. Padrão: 30 dias."
        >
          <label className="ui-field">
            Dias à frente ({GENERATION_WINDOW_MIN_DAYS} a {GENERATION_WINDOW_MAX_DAYS})
            <input
              type="number"
              inputMode="numeric"
              min={GENERATION_WINDOW_MIN_DAYS}
              max={GENERATION_WINDOW_MAX_DAYS}
              step={1}
              value={windowDays}
              onChange={(e) => setWindowDays(e.target.value)}
              aria-invalid={daysError !== null}
            />
          </label>
          {daysError && (
            <p className="alert" role="alert">
              {daysError}
            </p>
          )}
        </FormSection>
      )}
      {isRetention && (
        <FormSection
          title="Retenção do histórico"
          description="Registros de auditoria com idade superior a esse número de dias são excluídos de forma definitiva, de forma assíncrona, sempre que alguém faz login. Padrão: 90 dias."
        >
          <label className="ui-field">
            Dias de retenção ({AUDIT_RETENTION_MIN_DAYS} a {AUDIT_RETENTION_MAX_DAYS})
            <input
              type="number"
              inputMode="numeric"
              min={AUDIT_RETENTION_MIN_DAYS}
              max={AUDIT_RETENTION_MAX_DAYS}
              step={1}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-invalid={daysError !== null}
            />
          </label>
          {daysError && (
            <p className="alert" role="alert">
              {daysError}
            </p>
          )}
        </FormSection>
      )}
      {isMcp && (
        <FormSection
          title={def!.name}
          description={
            def!.key === MCP_SERVER_KEY
              ? 'Desligado: assistentes já conectados perdem o acesso até o servidor ser religado. Ligado: dados das equipes são enviados ao provedor de IA de quem conectar um assistente.'
              : 'Só tem efeito com o servidor MCP ligado. Quem já estava conectado só para consulta precisa conectar de novo para alterar.'
          }
        >
          <fieldset className="ui-choice-group">
            <legend>Valor</legend>
            <div className="ui-choice-row">
              <label className="ui-choice">
                <input type="radio" name="mcp" checked={!!mcpOn} onChange={() => setMcpOn(true)} />
                {def!.key === MCP_SERVER_KEY ? 'Ligado' : 'Permitidas'}
              </label>
              <label className="ui-choice">
                <input type="radio" name="mcp" checked={!mcpOn} onChange={() => setMcpOn(false)} />
                {def!.key === MCP_SERVER_KEY ? 'Desligado' : 'Não permitidas'}
              </label>
            </div>
          </fieldset>
        </FormSection>
      )}
      <FormActions busy={busy} onCancel={back} saveDisabled={daysError !== null} />
    </FormPage>
  );
}
