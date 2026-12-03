import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useTeam } from './TeamContext';
import type { Team } from './TeamContext';
import { TEAMS_PATH, teamMembersPath, teamPath } from './paths';
import { Breadcrumb } from '@plantao365/web-sdk';
import './teams.css';

/** Resolve a equipe da rota; sem ela, mostra a mensagem com volta à listagem de equipes. */
export function TeamScope({
  tail,
  children,
}: {
  /** Rótulo do último item da trilha quando a equipe não existe. */
  tail: string;
  children: (team: Team) => ReactNode;
}) {
  const { id = '' } = useParams<{ id: string }>();
  const { teams, loading } = useTeam();
  const team = teams.find((t) => t.id === id);
  if (loading && !team) {
    return (
      <p className="status" role="status">
        Carregando…
      </p>
    );
  }
  if (!team) {
    return (
      <section>
        <Breadcrumb crumbs={[{ label: 'Equipes', to: TEAMS_PATH }, { label: tail }]} />
        <p className="alert" role="alert">
          Equipe não encontrada.
        </p>
        <Link to={TEAMS_PATH}>Voltar para a listagem</Link>
      </section>
    );
  }
  return <>{children(team)}</>;
}

/** Trilha base das telas de membros de uma equipe: Equipes / equipe / Membros. */
export const membersCrumbs = (team: Team) => [
  { label: 'Equipes', to: TEAMS_PATH },
  { label: team.name, to: teamPath(team.id) },
  { label: 'Membros', to: teamMembersPath(team.id) },
];
