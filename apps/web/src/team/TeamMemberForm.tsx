import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ConfirmDialog, FormActions, FormPage, FormSection } from '@plantao365/web-sdk';
import { api } from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import { Avatar } from '../layout/Avatar';
import { RoleSelect, defaultRoleId, useRoleOptions } from '../members/RoleSelect';
import { describeError } from '../members/types';
import type { TeamRole } from '../members/types';
import { MemberCard } from './MemberCard';
import type { Team } from './TeamContext';
import { TeamScope, membersCrumbs } from './TeamMembersPage';
import { teamMembersPath } from './paths';
import { InvitationStatusBadge } from './InvitationStatusBadge';
import { sortTeamMembers, todayIso } from './team-member-types';
import type { TeamMember } from './team-member-types';
import './teams.css';

interface Candidate {
  id: string;
  name: string;
  email: string;
  active: boolean;
}

/** Vínculo (rota `/new`) ou edição de um membro da equipe; Desvincular fica na barra de ações. */
export function TeamMemberForm() {
  return (
    <TeamScope tail="Membros">{(team) => <TeamMemberFields key={team.id} team={team} />}</TeamScope>
  );
}

function TeamMemberFields({ team }: { team: Team }) {
  const { userId } = useParams<{ userId: string }>();
  const isNew = userId === undefined;
  const navigate = useNavigate();
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [role, setRole] = useState<TeamRole>('member');
  const [roleId, setRoleId] = useState<string | undefined>(undefined);
  const roles = useRoleOptions();
  const { can } = usePermissions();
  const readOnly = !can('team-member:edit');
  const canUnlink = !isNew && can('team-member:delete');
  const [participates, setParticipates] = useState(true);
  const [joinedAt, setJoinedAt] = useState(todayIso());
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.get<TeamMember[]>(`/api/teams/${team.id}/members`, controller.signal),
      isNew
        ? api.get<Candidate[]>('/api/users', controller.signal)
        : Promise.resolve<Candidate[]>([]),
    ])
      .then(([list, users]) => {
        const sorted = sortTeamMembers(list);
        if (!isNew) {
          const found = sorted.find((m) => m.id === userId);
          if (!found) {
            setLoadError('Membro não encontrado nesta equipe.');
            return;
          }
          setRole(found.role);
          setRoleId(found.roleId);
          setParticipates(found.participatesInRotation);
          setJoinedAt(found.joinedAt ?? '');
        }
        setMembers(sorted);
        setCandidates(users);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(describeError(err, 'Não foi possível carregar os membros da equipe.'));
        }
      });
    return () => controller.abort();
  }, [team.id, userId, isNew]);

  const back = () => void navigate(teamMembersPath(team.id));
  const current = isNew ? undefined : members?.find((m) => m.id === userId);
  const crumbs = [
    ...membersCrumbs(team),
    { label: isNew ? 'Vincular membro' : (current?.name ?? 'Membro') },
  ];
  const available = candidates.filter((u) => u.active && !members?.some((m) => m.id === u.id));
  const targetId = isNew ? selected : (userId ?? '');
  const problem = isNew && missing && !selected ? 'Selecione o membro a vincular.' : null;

  const save = async () => {
    if (!targetId) {
      setMissing(true);
      return;
    }
    setBusy(true);
    // Papel cadastrado vai como roleId; sem a lista de papéis, como Gestor/Membro.
    const chosen = roles ? (roleId ?? defaultRoleId(roles)) : undefined;
    try {
      await api.put<TeamMember>(
        `/api/teams/${team.id}/members/${targetId}`,
        {
          ...(chosen ? { roleId: chosen } : { role }),
          participatesInRotation: participates,
          joinedAt: joinedAt || null,
        },
        {
          successMessage: isNew
            ? 'Convite enviado. O membro só entra na equipe depois de aceitar.'
            : 'Membro da equipe salvo.',
        },
      );
      back();
    } catch {
      // O interceptor já exibe o toast de erro.
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    try {
      await api.post(`/api/teams/${team.id}/members/${targetId}/resend-invitation`, undefined, {
        successMessage: 'Convite reenviado.',
      });
      back();
    } catch {
      // O interceptor já exibe o toast de erro.
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    setBusy(true);
    try {
      await api.delete(`/api/teams/${team.id}/members/${targetId}`, {
        successMessage: 'Membro desvinculado.',
      });
      back();
    } catch {
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <FormPage crumbs={crumbs} title="Membro da equipe" onSubmit={back}>
        <p className="alert" role="alert">
          {loadError}
        </p>
        <Link to={teamMembersPath(team.id)}>Voltar para a listagem</Link>
      </FormPage>
    );
  }
  if (!members) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }

  return (
    <>
      <FormPage
        crumbs={crumbs}
        title={
          isNew ? 'Vincular membro' : readOnly ? 'Membro da equipe' : 'Editar membro da equipe'
        }
        description={`Papel e rodízio de ${isNew ? 'quem entra em' : 'quem está em'} ${team.name}.`}
        onSubmit={() => (readOnly ? back() : void save())}
      >
        <FormSection title="Pessoa">
          {isNew ? (
            <div className="ui-fields">
              <label className="ui-field ui-field--wide">
                Membro
                <select value={selected} autoFocus onChange={(e) => setSelected(e.target.value)}>
                  <option value="">Selecione um membro…</option>
                  {available.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            current && (
              <div className="teams-person">
                <Avatar
                  userId={current.id}
                  name={current.name}
                  className="avatar teams-person-avatar"
                />
                <div>
                  <strong>{current.name}</strong>
                  <div className="muted">
                    {current.email}
                    {!current.active && ' · inativo'}
                  </div>
                </div>
              </div>
            )
          )}
          {isNew && available.length === 0 && (
            <p className="muted">Todas as pessoas ativas já fazem parte desta equipe.</p>
          )}
        </FormSection>
        <FormSection
          title="Participação na equipe"
          description="O rodízio define se a pessoa entra na geração automática da escala."
        >
          {current && (
            <p>
              Convite: <InvitationStatusBadge status={current.status} />
              {current.status !== 'accepted' && !readOnly && (
                <button
                  type="button"
                  className="btn sm"
                  style={{ marginLeft: 12 }}
                  disabled={busy}
                  onClick={() => void resend()}
                >
                  Reenviar convite
                </button>
              )}
            </p>
          )}
          <div className="ui-fields">
            <label className="ui-field">
              Papel
              <RoleSelect
                label="Papel"
                roles={roles}
                role={role}
                roleId={roleId}
                disabled={readOnly}
                onChange={(next) => {
                  // O rodízio não é deduzido do nome de um papel cadastrado.
                  if ('roleId' in next) return setRoleId(next.roleId);
                  setRole(next.role);
                  if (isNew) setParticipates(next.role === 'member');
                }}
              />
            </label>
            <label className="ui-field">
              Data de ingresso
              <input
                type="date"
                value={joinedAt}
                disabled={readOnly}
                onChange={(e) => setJoinedAt(e.target.value)}
              />
              <span className="muted">Escalas de datas anteriores não consideram esta pessoa.</span>
            </label>
            <label className="ui-choice ui-choice--field">
              <input
                type="checkbox"
                checked={participates}
                disabled={readOnly}
                onChange={(e) => setParticipates(e.target.checked)}
              />
              Participa do rodízio
            </label>
          </div>
          {problem && (
            <p className="alert" role="alert">
              {problem}
            </p>
          )}
        </FormSection>
        {!isNew && current && (
          <FormSection title="Perfil" description="Contatos, preferências e exceções da pessoa.">
            <MemberCard teamId={team.id} userId={current.id} />
          </FormSection>
        )}
        {readOnly ? (
          <div className="ui-actions">
            {canUnlink && (
              <button type="button" className="btn ui-danger" onClick={() => setConfirming(true)}>
                Desvincular
              </button>
            )}
            <span className="ui-actions-spacer" />
            <button type="button" className="btn" onClick={back}>
              Voltar
            </button>
          </div>
        ) : (
          <FormActions
            busy={busy}
            saveLabel={isNew ? 'Vincular' : 'Salvar'}
            deleteLabel="Desvincular"
            onCancel={back}
            onDelete={canUnlink ? () => setConfirming(true) : undefined}
          />
        )}
      </FormPage>
      {confirming && current && (
        <ConfirmDialog
          title={`Desvincular ${current.name} de ${team.name}?`}
          message="A pessoa deixa de fazer parte da equipe e de entrar nas próximas escalas. O cadastro dela é mantido."
          confirmLabel="Desvincular"
          busy={busy}
          onConfirm={() => void unlink()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
