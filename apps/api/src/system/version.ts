import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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

interface GitBuild {
  commit: string;
  builtAt: string;
}

/** Commit e data do HEAD do checkout em execução; `null` sem git ou fora de um repositório (imagem oficial). */
function gitBuild(): GitBuild | null {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%H%n%cI'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const [commit, builtAt] = out.trim().split('\n');
    return commit && builtAt ? { commit, builtAt } : null;
  } catch {
    return null;
  }
}

/**
 * Versão e compilação em execução, vindas do ambiente definido no build da imagem.
 * Sem `APP_COMMIT` (dev a partir do código-fonte), usa o HEAD do checkout via git.
 */
export function resolveVersionInfo(
  env: VersionEnv = process.env,
  fallbackVersion: () => string = packageVersion,
  fallbackBuild: () => GitBuild | null = gitBuild,
): VersionInfo {
  const envCommit = clean(env.APP_COMMIT);
  const git = envCommit ? null : fallbackBuild();
  const builtAt = clean(env.APP_BUILT_AT) ?? git?.builtAt ?? null;
  return {
    version: clean(env.APP_VERSION)?.replace(/^v/, '') ?? fallbackVersion(),
    build: {
      commit: envCommit ?? git?.commit ?? null,
      builtAt: builtAt && !Number.isNaN(Date.parse(builtAt)) ? builtAt : null,
    },
  };
}
