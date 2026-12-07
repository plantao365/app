import { useSearchParams } from 'react-router';
import { PageHeader } from '@plantao365/web-sdk';
import { useLoad } from '../plugins-admin/useLoad';
import type { CoreAccessUsage } from '../plugins-admin/types';
import '../schedule-admin/schedule-admin.css';
import { CoreAccessCards } from './CoreAccessCards';
import { PermissionsMatrix } from './PermissionsMatrix';
import type { PermissionsTab } from './paths';
import { flattenCatalog, type PermissionGroup, type Role } from './types';
import './roles-admin.css';

/** Permissões do sistema e dos plugins: matriz por papel e, em outra aba, o acesso dos plugins ao core. */
export function PermissionsList() {
  const catalog = useLoad<PermissionGroup[]>('/api/permissions');
  const roles = useLoad<Role[]>('/api/roles');
  // Complementar: se falhar, o catálogo de permissões continua aparecendo sem esta aba.
  const coreAccess = useLoad<{ access: CoreAccessUsage[] }>('/api/plugins/core-access');
  const [params, setParams] = useSearchParams();

  const access = Array.isArray(coreAccess.data?.access) ? coreAccess.data.access : null;
  const tab: PermissionsTab =
    params.get('tab') === 'core-access' && access ? 'core-access' : 'permissions';
  const setTab = (next: PermissionsTab) => setParams(next === 'permissions' ? {} : { tab: next });
  const tabs: { id: PermissionsTab; label: string; count?: number }[] = [
    {
      id: 'permissions',
      label: 'Permissões',
      ...(catalog.data && { count: flattenCatalog(catalog.data).length }),
    },
    ...(access
      ? [{ id: 'core-access' as const, label: 'Acesso de plugins ao core', count: access.length }]
      : []),
  ];

  const error = catalog.error ?? roles.error;
  const loading = (catalog.data === null || roles.data === null) && !error;

  return (
    <section>
      <PageHeader
        title="Permissões"
        description="O que cada papel pode fazer no sistema e nos plugins."
      />
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <p className="status" role="status">
          Carregando…
        </p>
      )}
      {!error && catalog.data && roles.data && (
        <>
          {tabs.length > 1 && (
            <div className="sad-tabs" role="tablist" aria-label="Seções de permissões">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`permissions-tab-${t.id}`}
                  className="sad-tab"
                  aria-selected={tab === t.id}
                  aria-controls="permissions-panel"
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                  {t.count !== undefined && (
                    <span className="muted roles-tab-count">{t.count}</span>
                  )}
                </button>
              ))}
            </div>
          )}
          <div
            id="permissions-panel"
            {...(tabs.length > 1 && {
              role: 'tabpanel',
              'aria-labelledby': `permissions-tab-${tab}`,
            })}
          >
            {tab === 'permissions' && (
              <PermissionsMatrix catalog={catalog.data} roles={roles.data} />
            )}
            {tab === 'core-access' && access && <CoreAccessCards access={access} />}
          </div>
        </>
      )}
    </section>
  );
}
