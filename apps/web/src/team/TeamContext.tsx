import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, setActiveTeamId } from '../api/client';
import { useAuth } from '../auth/AuthContext';

export interface Team {
  id: string;
  name: string;
  dashboardUrl?: string | null;
  avatar?: string | null;
  /** Nomes dos gestores da equipe. */
  managers?: string[];
  /** Gestores com id (foto) e situação do convite, para a listagem. */
  managerProfiles?: { id: string; name: string; pending: boolean }[];
  /**
   * Papel do usuário nesta equipe no vocabulário antigo (a API ainda o deriva). Só decide quais
   * equipes aparecem como destino de novos membros; telas e botões usam `usePermissions`.
   */
  role?: 'manager' | 'member' | 'guest';
  participatesInRotation?: boolean;
  /** Tem vínculo aceito com a equipe. */
  linked?: boolean;
}

export interface TeamInput {
  name: string;
  dashboardUrl: string | null;
  avatar: string | null;
}

export interface TeamState {
  teams: Team[];
  /** Equipe ativa; nula enquanto carrega ou quando o usuário não tem equipe. */
  activeTeam: Team | null;
  loading: boolean;
  select: (id: string) => void;
  create: (input: TeamInput) => Promise<Team>;
  update: (id: string, input: TeamInput) => Promise<Team>;
  remove: (id: string) => Promise<void>;
}

const STORAGE_KEY = 'p360_team';

const readStored = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const writeStored = (id: string) => {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // preferência opcional
  }
};

const TeamContext = createContext<TeamState | null>(null);

export function TeamProvider({ children }: { children: ReactNode }) {
  const { user, refreshPermissions } = useAuth();
  const userId = user?.id;
  const [teams, setTeams] = useState<Team[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const apply = useCallback((list: Team[], preferred: string | null) => {
    // Sem escolha salva, abre na primeira equipe com vínculo: fora dela o papel é o padrão.
    const chosen =
      list.find((t) => t.id === preferred) ?? list.find((t) => t.linked) ?? list[0] ?? null;
    setActiveTeamId(chosen?.id ?? null);
    setTeams(list);
    setActiveId(chosen?.id ?? null);
  }, []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    api
      .get<unknown>('/api/teams', controller.signal)
      .then((list) => apply(Array.isArray(list) ? (list as Team[]) : [], readStored()))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) console.error(err);
        apply([], null);
      })
      // Menus e telas só aparecem com as permissões da equipe ativa já carregadas.
      .then(() => (controller.signal.aborted ? undefined : refreshPermissions({ force: true })))
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [userId, apply, refreshPermissions]);

  const select = useCallback(
    (id: string) => {
      if (!teams.some((t) => t.id === id)) return;
      writeStored(id);
      setActiveTeamId(id);
      setActiveId(id);
      // As permissões são por equipe: nada é exibido até chegarem as da equipe escolhida.
      setLoading(true);
      void refreshPermissions({ force: true }).finally(() => setLoading(false));
    },
    [teams, refreshPermissions],
  );

  const create = useCallback(
    async (input: TeamInput) => {
      const created = await api.post<Team>('/api/teams', input, {
        successMessage: 'Equipe criada.',
      });
      const team: Team = {
        role: 'manager',
        linked: !user?.isMaster,
        participatesInRotation: false,
        managers: user ? [user.name] : [],
        managerProfiles: user ? [{ id: user.id, name: user.name, pending: false }] : [],
        ...created,
      };
      apply(
        [...teams, team].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        activeId ?? team.id,
      );
      void refreshPermissions({ force: true });
      return team;
    },
    [teams, activeId, apply, user, refreshPermissions],
  );

  const update = useCallback(
    async (id: string, input: TeamInput) => {
      const saved = await api.patch<Team>(`/api/teams/${id}`, input, {
        successMessage: 'Equipe salva.',
      });
      const team: Team = { ...teams.find((t) => t.id === id), ...saved };
      apply(
        teams
          .map((t) => (t.id === id ? team : t))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        activeId,
      );
      return team;
    },
    [teams, activeId, apply],
  );

  const remove = useCallback(
    async (id: string) => {
      await api.delete(`/api/teams/${id}`, { successMessage: 'Equipe excluída.' });
      apply(
        teams.filter((t) => t.id !== id),
        activeId === id ? null : activeId,
      );
      void refreshPermissions({ force: true });
    },
    [teams, activeId, apply, refreshPermissions],
  );

  const value = useMemo<TeamState>(
    () => ({
      teams,
      activeTeam: teams.find((t) => t.id === activeId) ?? null,
      loading,
      select,
      create,
      update,
      remove,
    }),
    [teams, activeId, loading, select, create, update, remove],
  );
  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>;
}

export function useTeam(): TeamState {
  const ctx = useContext(TeamContext);
  if (!ctx) throw new Error('useTeam deve ser usado dentro de TeamProvider');
  return ctx;
}

/** Equipe ativa; nula sem equipe. Funciona fora do TeamProvider. */
export function useActiveTeam(): Team | null {
  return useContext(TeamContext)?.activeTeam ?? null;
}

/** Equipes que o usuário gerencia (candidatas a receber novos membros). Funciona fora do TeamProvider. */
export function useManageableTeams(): Team[] {
  const teams = useContext(TeamContext)?.teams;
  return useMemo(() => (teams ?? []).filter((t) => t.role === 'manager'), [teams]);
}
