import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { usePermissions } from '../auth/usePermissions';
import { SwapCard } from '../swaps/SwapCard';
import { OPEN_STATUSES } from '../swaps/types';
import type { SwapAction, SwapDto } from '../swaps/types';
import '../schedule/schedule.css';
import '../swaps/swaps.css';
import { PageTitle } from '../team/PageTitle';

type Tab = 'received' | 'sent' | 'approval' | 'history';

const ACTION_SUCCESS: Record<SwapAction, string> = {
  accept: 'Troca aceita.',
  decline: 'Troca recusada.',
  cancel: 'Troca cancelada.',
  approve: 'Troca aprovada.',
  reject: 'Troca rejeitada.',
};

const TAB_LABEL: Record<Tab, string> = {
  received: 'Recebidas',
  sent: 'Enviadas',
  approval: 'Aprovação',
  history: 'Histórico',
};

const EMPTY: Record<Tab, string> = {
  received: 'Nenhuma solicitação recebida.',
  sent: 'Você não enviou solicitações.',
  approval: 'Nenhuma solicitação aguardando aprovação.',
  history: 'Nenhuma solicitação encerrada.',
};

export function SwapsPage() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const canApprove = can('swap:approve');
  const canViewTeam = can('swap:view-team');
  const canViewOwn = can('swap:view-own');
  // Recebidas e enviadas são as do próprio usuário; Aprovação e Histórico são da equipe.
  const tabs: Tab[] = [
    ...(canViewOwn ? (['received', 'sent'] as const) : []),
    ...(canViewTeam ? (['approval', 'history'] as const) : []),
  ];
  const [selected, setTab] = useState<Tab | null>(null);
  const tab: Tab = selected && tabs.includes(selected) ? selected : (tabs[0] ?? 'received');
  const [items, setItems] = useState<SwapDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    api
      .get<{ items: SwapDto[] }>('/api/swaps', signal)
      .then((res) => {
        setItems(res.items);
        setError(null);
      })
      .catch((err: unknown) => {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar as trocas.');
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const act = async (swap: SwapDto, action: SwapAction, reason: string) => {
    try {
      await api.post(`/api/swaps/${swap.id}/${action}`, reason.trim() ? { reason } : {}, {
        successMessage: ACTION_SUCCESS[action],
      });
      load();
    } catch {
      // erro exibido pelo toast
    }
  };

  const me = user?.id;
  const visible = (items ?? []).filter((s) => {
    if (tab === 'received') return s.counterpartId === me;
    if (tab === 'sent') return s.requesterId === me;
    if (tab === 'approval') return s.status === 'awaiting_approval';
    return !OPEN_STATUSES.includes(s.status);
  });

  const actionsFor = (s: SwapDto): SwapAction[] => {
    if (tab === 'received' && s.status === 'pending' && can('swap:respond')) {
      return ['accept', 'decline'];
    }
    if (tab === 'sent' && OPEN_STATUSES.includes(s.status) && can('swap:cancel')) return ['cancel'];
    if (tab === 'approval' && s.status === 'awaiting_approval' && canApprove) {
      return ['approve', 'reject'];
    }
    return [];
  };

  return (
    <section>
      <PageTitle>Trocas</PageTitle>
      <div className="sched-tabs" role="tablist" aria-label="Trocas">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            className="sched-tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {!error && items === null && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {items !== null &&
        (visible.length === 0 ? (
          <p className="status muted">{EMPTY[tab]}</p>
        ) : (
          <ul className="swp-list" role="tabpanel">
            {visible.map((s) => (
              <SwapCard key={s.id} swap={s} actions={actionsFor(s)} onAct={act} />
            ))}
          </ul>
        ))}
    </section>
  );
}
