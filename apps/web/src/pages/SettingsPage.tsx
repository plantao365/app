import { useSearchParams } from 'react-router';
import '../schedule-admin/schedule-admin.css';
import { ParametersList } from '../settings/ParametersList';
import type { SettingsTab } from '../settings/paths';
import { PageTitle } from '../team/PageTitle';

const TABS: { id: SettingsTab; label: string }[] = [{ id: 'parameters', label: 'Parâmetros' }];

/** Configurações da equipe: cada aba é uma listagem; edição abre em rota própria. */
export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const tab: SettingsTab = TABS.find((t) => t.id === tabParam)?.id ?? 'parameters';
  const setTab = (next: SettingsTab) => setParams(next === 'parameters' ? {} : { tab: next });

  return (
    <section>
      <div className="sad-head">
        <PageTitle>Configurações</PageTitle>
      </div>
      <div className="sad-tabs" role="tablist" aria-label="Seções das configurações">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`settings-tab-${t.id}`}
            className="sad-tab"
            aria-selected={tab === t.id}
            aria-controls="settings-panel"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'parameters' && <ParametersList />}
      </div>
    </section>
  );
}
