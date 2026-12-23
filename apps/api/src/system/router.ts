import { Hono } from 'hono';
import { requirePermission } from '../auth/authz.js';
import type { AuthEnv } from '../auth/types.js';
import { resolveVersionInfo, type VersionInfo } from './version.js';
import type { ConfigWarning } from './warnings.js';

export interface SystemRouterDeps {
  warnings: ConfigWarning[];
  /** Plugin de transporte ativo: o aviso de e-mail sem SMTP deixa de valer. */
  emailByPlugin?: (() => boolean) | undefined;
  /** Versão e build em execução; padrão lê do ambiente da imagem. */
  version?: VersionInfo;
}

export function createSystemRouter({
  warnings,
  emailByPlugin,
  version = resolveVersionInfo(),
}: SystemRouterDeps): Hono<AuthEnv> {
  const router = new Hono<AuthEnv>();
  router.get('/system/warnings', requirePermission('system-warning:view'), (c) =>
    c.json({
      warnings: emailByPlugin?.() ? warnings.filter((w) => w.code !== 'email_disabled') : warnings,
    }),
  );
  router.get('/system/version', requirePermission('system-version:view'), (c) => c.json(version));
  return router;
}
