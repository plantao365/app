import { Slot } from '../plugins/Slot';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api/client';
import { ApiTokensList } from '../api-tokens/ApiTokensList';
import { usePermissions } from '../auth/usePermissions';
import { ExceptionsSection } from '../exceptions/ExceptionsSection';
import { PreferencesSection } from '../exceptions/PreferencesSection';
import { ConnectionsSection, type Connection } from '../oauth/ConnectionsSection';
import { PersonalDataSection } from '../profile/PersonalDataSection';
import type { Profile } from '../profile/types';

import '../schedule-admin/schedule-admin.css';

type Loaded = { profile: Profile } | { error: string } | null;
type Tab = 'profile' | 'preferences' | 'exceptions' | 'assistants' | 'api-tokens';

const TABS: { id: Tab; label: string }[] = [
  { id: 'profile', label: 'Perfil' },
  { id: 'preferences', label: 'Preferências' },
  { id: 'exceptions', label: 'Exceções' },
  { id: 'assistants', label: 'Assistentes de IA' },
  { id: 'api-tokens', label: 'Integrações' },
];

export function ProfilePage() {
  const [loaded, setLoaded] = useState<Loaded>(null);
  // `null` = MCP desligado nesta instalação (ou ainda carregando): a aba não aparece.
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const { can } = usePermissions();
  const tabs = TABS.filter(
    (t) =>
      (t.id !== 'assistants' || connections !== null) &&
      (t.id !== 'api-tokens' || can('api-token:view')),
  );
  const tab: Tab = tabs.find((t) => t.id === tabParam)?.id ?? 'profile';
  const setTab = (next: Tab) => setParams(next === 'profile' ? {} : { tab: next });

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<Profile>('/api/me', controller.signal)
      .then((profile) => setLoaded({ profile }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({
          error: err instanceof Error ? err.message : 'Não foi possível carregar o perfil.',
        });
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<Connection[]>('/api/me/connections', controller.signal)
      .then((list) => Array.isArray(list) && setConnections(list))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  return (
    <section>
      <h1>Perfil</h1>
      {loaded === null && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {loaded !== null && 'error' in loaded && (
        <p className="alert" role="alert">
          {loaded.error}
        </p>
      )}
      {loaded !== null && 'profile' in loaded && (
        <>
          <div className="sad-tabs" role="tablist" aria-label="Seções do perfil">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`profile-tab-${t.id}`}
                className="sad-tab"
                aria-selected={tab === t.id}
                aria-controls="profile-panel"
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div id="profile-panel" role="tabpanel" aria-labelledby={`profile-tab-${tab}`}>
            {tab === 'profile' && (
              <PersonalDataSection
                profile={loaded.profile}
                onSaved={(profile) => setLoaded({ profile })}
              />
            )}
            {tab === 'preferences' && <PreferencesSection />}
            {tab === 'exceptions' && <ExceptionsSection />}
            {tab === 'assistants' && connections && (
              <ConnectionsSection
                connections={connections}
                onRevoked={(id) => setConnections(connections.filter((c) => c.id !== id))}
              />
            )}
            {tab === 'api-tokens' && <ApiTokensList />}
          </div>
          <Slot name="profile.sections" />
        </>
      )}
    </section>
  );
}
