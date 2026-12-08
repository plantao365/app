import { readFileSync } from 'node:fs';

export interface VersionInfo {
  /** Versão do release (semver, ex.: `1.32.0` ou `1.33.0-rc.2`). */
  version: string;
  build: {
    /** Commit do build (SHA completo); `null` fora da imagem oficial. */
    commit: string | null;
    /** Data/hora do build em ISO 8601; `null` fora da imagem oficial. */
    builtAt: string | null;
  };
}

export interface VersionEnv {
  APP_VERSION?: string | undefined;
  APP_COMMIT?: string | undefined;
  APP_BUILT_AT?: string | undefined;
}

const clean = (v: string | undefined) => v?.trim() || null;

/** Versão do `package.json` da API; a imagem a sobrescreve com `APP_VERSION` (RC não commita versão). */
function packageVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { version?: unknown };
    return typeof pkg.version === 'string' ? pkg.version : 'desconhecida';
  } catch {
    return 'desconhecida';
  }
}

/** Versão e compilação em execução, vindas do ambiente definido no build da imagem. */
export function resolveVersionInfo(
  env: VersionEnv = process.env,
  fallbackVersion: () => string = packageVersion,
): VersionInfo {
  const builtAt = clean(env.APP_BUILT_AT);
  return {
    version: clean(env.APP_VERSION)?.replace(/^v/, '') ?? fallbackVersion(),
    build: {
      commit: clean(env.APP_COMMIT),
      builtAt: builtAt && !Number.isNaN(Date.parse(builtAt)) ? builtAt : null,
    },
  };
}
