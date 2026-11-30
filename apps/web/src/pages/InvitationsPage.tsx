import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { describeError } from '../members/types';
import { formatJoinedAt, roleLabel } from '../team/team-member-types';
import type { TeamRole } from '../members/types';
import { ConfirmDialog, PageHeader } from '@plantao365/web-sdk';
import '../team/teams.css';

export interface Invitation {
  teamId: string;
  teamName: string;
  role: TeamRole;
  /** Nome do papel oferecido. */
  roleName?: string;
  participatesInRotation: boolean;
  joinedAt: string | null;
  managers: string[];
}

/** Convites pendentes do usuário logado: aceitar entra na equipe; recusar pede confirmação. */
export function InvitationsPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const highlighted = params.get('team');
  const [items, setItems] = useState<Invitation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState<Invitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<Invitation[]>('/api/me/invitations', controller.signal)
      .then(setItems)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(describeError(err, 'Não foi possível carregar os convites.'));
        }
      });
    return () => controller.abort();
  }, []);

  const finish = (remaining: Invitation[], didAccept: boolean) => {
    setItems(remaining);
    // Equipe nova muda papel e menu: recarrega a aplicação para refletir o acesso.
    if (remaining.length === 0 && didAccept) window.location.assign('/');
  };

  const respond = async (invitation: Invitation, accept: boolean) => {
    setBusy(true);
    try {
      await api.post(
        `/api/me/invitations/${invitation.teamId}/${accept ? 'accept' : 'decline'}`,
        undefined,
        {
          successMessage: accept
            ? `Você agora faz parte da equipe ${invitation.teamName}.`
            : `Convite da equipe ${invitation.teamName} recusado.`,
          errorMessage: (err) => describeError(err, 'Não foi possível responder ao convite.'),
        },
      );
      const didAccept = accepted || accept;
      setAccepted(didAccept);
      finish(
        (items ?? []).filter((i) => i.teamId !== invitation.teamId),
        didAccept,
      );
    } catch {
      // erro exibido pelo toast do interceptor
    } finally {
      setBusy(false);
      setDeclining(null);
    }
  };

  return (
    <section>
      <PageHeader
        title="Convites"
        description="Convites para fazer parte de uma equipe de plantão."
      />
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {items === null && !error && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {items?.length === 0 && (
        <div>
          <p className="muted">Você não tem convites pendentes.</p>
          <button type="button" className="btn" onClick={() => void navigate('/')}>
            Ir para o início
          </button>
        </div>
      )}
      <div className="ui-fields" style={{ display: 'grid', gap: 12 }}>
        {items?.map((i) => (
          <article
            key={i.teamId}
            className={`invitation-card${i.teamId === highlighted ? ' invitation-card--highlight' : ''}`}
            aria-label={`Convite da equipe ${i.teamName}`}
          >
            <h2>Você foi convidado para a equipe {i.teamName}. Deseja aceitar?</h2>
            <p className="muted">
              Papel: {i.roleName ?? roleLabel(i, null)} ·{' '}
              {i.participatesInRotation ? 'participa do rodízio' : 'fora do rodízio'} · ingresso:{' '}
              {formatJoinedAt(i.joinedAt)}
              {i.managers.length > 0 && ` · gestão: ${i.managers.join(', ')}`}
            </p>
            <div className="ui-actions">
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() => void respond(i, true)}
              >
                Sim, aceitar
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => setDeclining(i)}>
                Não
              </button>
            </div>
          </article>
        ))}
      </div>
      {items && items.length > 0 && (
        <p className="muted">
          Sem aceitar, você não entra nas escalas nem nas trocas da equipe.{' '}
          <Link to="/">Decidir depois</Link>
        </p>
      )}
      {declining && (
        <ConfirmDialog
          title={`Recusar o convite da equipe ${declining.teamName}?`}
          message="Você não fará parte da equipe nem receberá plantões dela. O gestor poderá reenviar o convite depois."
          confirmLabel="Recusar convite"
          busy={busy}
          onConfirm={() => void respond(declining, false)}
          onCancel={() => setDeclining(null)}
        />
      )}
    </section>
  );
}
