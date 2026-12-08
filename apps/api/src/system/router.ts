import { Hono } from 'hono';
import { requirePermission } from '../auth/authz.js';
import type { AuthEnv } from '../auth/types.js';
import { resolveVersionInfo, type VersionInfo } from './version.js';
import type { ConfigWarning } from './warnings.js';

export interface SystemRouterDeps {
  warnings: ConfigWarning[];
  /** Versão e build em execução; padrão lê do ambiente da imagem. */
  version?: VersionInfo;
}

export function createSystemRouter({
  warnings,
  version = resolveVersionInfo(),
}: SystemRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();
  router.get('/system/warnings', requirePermission('system-warning:view'), (c) =>
    c.json({ warnings }),
  );
  router.get('/system/version', requirePermission('system-version:view'), (c) => c.json(version));
  return router;
}
