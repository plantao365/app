import { useEffect, useState } from 'react';
import { formatDateTime } from '@plantao365/web-sdk';
import { api } from '../api/client';

interface VersionPayload {
  version: string;
  build: { commit: string | null; builtAt: string | null };
}

function formatBuiltAt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return formatDateTime(date);
}

/** Rodapé do menu: versão do release e compilação (commit e data) que a API está rodando. */
export function VersionInfo() {
  const [info, setInfo] = useState<VersionPayload | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<VersionPayload>('/api/system/version', controller.signal)
      .then((body) => typeof body?.version === 'string' && setInfo(body))
      .catch(() => {
        // informação opcional: falha de rede não deve atrapalhar a tela
      });
    return () => controller.abort();
  }, []);

  if (!info) return null;
  const { commit, builtAt } = info.build;
  const when = formatBuiltAt(builtAt);
  const build = commit ? commit.slice(0, 7) : 'não informada';

  return (
    <div className="sidebar-version" aria-label="Versão do sistema">
      <span>Versão {info.version}</span>
      <span title={commit ?? undefined}>
        Compilação {build}
        {when ? ` · ${when}` : ''}
      </span>
    </div>
  );
}
