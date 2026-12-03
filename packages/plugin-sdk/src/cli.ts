import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { checkAppRange } from './app-range.js';
import { encodePackage } from './package.js';
import { checkPluginStyles } from './style-check.js';
import {
  CORE_SCOPES,
  type CoreScope,
  type PluginCoreAccessDeclaration,
  type PluginPermissionDeclaration,
} from './index.js';
import { scaffold } from './templates.js';

/*
 * plantao-plugin: create, build, pack, keygen, sign, catalog e install de plugins do Plantão365.
 * Projeto do plugin: `plantao365.plugin.json` (manifesto), `server/index.ts`, `web/` (Vite + Module
 * Federation) e `migrations/`. O build sai em `dist/`; o pack gera `<id>-<versão>.p365`.
 */

export const MANIFEST_FILE = 'plantao365.plugin.json';
const KERNEL_API = '^2.0.0';

interface Manifest {
  id: string;
  name: string;
  version: string;
  permissions?: PluginPermissionDeclaration[];
  plantao365?: string;
  requires?: PluginCoreAccessDeclaration[];
  server?: { entry: string };
  web?: { entry: string };
  styleCheck?: 'passed';
  [key: string]: unknown;
}

class CliError extends Error {}

const readManifest = async (dir: string): Promise<Manifest> => {
  const file = path.join(dir, MANIFEST_FILE);
  if (!existsSync(file)) throw new CliError(`${MANIFEST_FILE} não encontrado em ${dir}.`);
  const manifest = JSON.parse(await readFile(file, 'utf8')) as Manifest;
  const errors = checkPermissions(manifest.permissions);
  if (errors.length > 0) throw new CliError(`permissions inválido: ${errors.join(' ')}`);
  const rangeError = manifest.plantao365 === undefined ? null : checkAppRange(manifest.plantao365);
  if (rangeError) throw new CliError(`plantao365 inválido: ${rangeError}`);
  const requiresErrors = checkRequires(manifest.requires);
  if (requiresErrors.length > 0)
    throw new CliError(`requires inválido: ${requiresErrors.join(' ')}`);
  return manifest;
};

/** Mesmas regras do kernel para `requires`: escopo conhecido, motivo preenchido, sem repetição. */
export function checkRequires(list: unknown): string[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['deve ser uma lista.'];
  const errors: string[] = [];
  const seen = new Set<string>();
  list.forEach((r: Partial<PluginCoreAccessDeclaration> | null, i) => {
    const at = `requires[${i}]`;
    if (!r || typeof r !== 'object') return void errors.push(`${at}: objeto esperado.`);
    if (!CORE_SCOPES.includes(r.scope as CoreScope)) {
      errors.push(`${at}.scope: use um de ${CORE_SCOPES.join(', ')}.`);
    }
    if (typeof r.reason !== 'string' || r.reason.trim() === '') {
      errors.push(`${at}.reason: explique por que o plugin precisa do acesso.`);
    }
    if (seen.has(String(r.scope))) errors.push(`${at}: acesso duplicado ${String(r.scope)}.`);
    seen.add(String(r.scope));
  });
  return errors;
}

const PERMISSION_PART = /^[a-z][a-z0-9-]{0,39}$/;

/** Mesmas regras que o kernel aplica no install: formato, textos e duplicidade; vazio = válido. */
export function checkPermissions(list: unknown): string[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['deve ser uma lista.'];
  const errors: string[] = [];
  const seen = new Set<string>();
  list.forEach((p: Partial<PluginPermissionDeclaration> | null, i) => {
    const at = `permissions[${i}]`;
    if (!p || typeof p !== 'object') return void errors.push(`${at}: objeto esperado.`);
    for (const field of ['resource', 'action'] as const) {
      if (typeof p[field] !== 'string' || !PERMISSION_PART.test(p[field])) {
        errors.push(`${at}.${field}: use kebab-case (ex.: contact, view-own).`);
      }
    }
    for (const field of ['label', 'description'] as const) {
      if (typeof p[field] !== 'string' || p[field].trim() === '') {
        errors.push(`${at}.${field}: obrigatório.`);
      }
    }
    const key = `${p.resource}:${p.action}`;
    if (seen.has(key)) errors.push(`${at}: permissão duplicada ${key}.`);
    seen.add(key);
  });
  return errors;
}

/** Arquivos de uma pasta, com caminho relativo em barra normal (como o pacote exige). */
async function listFiles(root: string, rel = ''): Promise<string[]> {
  if (!existsSync(path.join(root, rel))) return [];
  const entries = await readdir(path.join(root, rel), { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await listFiles(root, child)));
    else out.push(child);
  }
  return out;
}

export async function create(id: string, dir: string): Promise<void> {
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(id)) {
    throw new CliError('id inválido: minúsculas, números e hífen, começando por letra.');
  }
  if (existsSync(dir)) throw new CliError(`${dir} já existe.`);
  for (const [rel, content] of Object.entries(scaffold(id, KERNEL_API))) {
    await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await writeFile(path.join(dir, rel), content);
  }
}

/** Lint de estilo do CSS gerado; vazio = passou. */
export async function lintStyles(dir: string, id: string): Promise<string[]> {
  const dist = path.join(dir, 'dist');
  const css = (await listFiles(dist)).filter((f) => f.endsWith('.css'));
  const violations = await Promise.all(
    css.map(async (f) => checkPluginStyles(await readFile(path.join(dist, f), 'utf8'), id, f)),
  );
  return violations.flat().map((v) => `${v.file}:${v.line} ${v.message}`);
}

/**
 * Env do `vite build`: herdado, mas sempre de produção. Com NODE_ENV=test ou VITEST (build
 * chamado de dentro de testes/CI) o Module Federation não gera o remoteEntry.js.
 */
export function buildEnv(manifest: { id: string; version: string }): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')),
  );
  return {
    ...env,
    NODE_ENV: 'production',
    PLUGIN_ID: manifest.id,
    PLUGIN_VERSION: manifest.version,
  };
}

async function build(dir: string): Promise<void> {
  const manifest = await readManifest(dir);
  const dist = path.join(dir, 'dist');
  await rm(dist, { recursive: true, force: true });
  const out: Manifest = { ...manifest };
  delete out.styleCheck;

  if (existsSync(path.join(dir, 'server/index.ts'))) {
    // esbuild só é necessário no build; import dinâmico para não pesar no kernel.
    const esbuild = await import('esbuild');
    await esbuild.build({
      entryPoints: [path.join(dir, 'server/index.ts')],
      outfile: path.join(dist, 'server/index.js'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      // O kernel injeta tudo pelo ctx; hono/postgres ficam no host.
      external: ['hono', 'postgres'],
    });
    out.server = { entry: 'server/index.js' };
  }

  if (existsSync(path.join(dir, 'web/vite.config.ts'))) {
    // Comando fixo (sem entrada do usuário); shell para achar o npx.cmd no Windows.
    const res = spawnSync('npx vite build --config web/vite.config.ts', {
      cwd: dir,
      stdio: 'inherit',
      shell: true,
      env: buildEnv(manifest),
    });
    if (res.status !== 0) throw new CliError('vite build falhou.');
    out.web = { entry: 'web/remoteEntry.js' };
    const errors = await lintStyles(dir, manifest.id);
    if (errors.length > 0) {
      throw new CliError(`Lint de estilo reprovado:\n  ${errors.join('\n  ')}`);
    }
    out.styleCheck = 'passed';
  }

  await writeFile(path.join(dist, MANIFEST_FILE), `${JSON.stringify(out, null, 2)}\n`);
}

/** Monta o pacote a partir de `dist/` e `migrations/`. */
export async function pack(dir: string, output?: string): Promise<string> {
  const dist = path.join(dir, 'dist');
  const manifest = await readManifest(dist).catch(() => {
    throw new CliError('Rode `plantao-plugin build` antes do pack.');
  });
  const files: Record<string, Buffer> = {};
  for (const rel of await listFiles(dist)) {
    if (rel !== MANIFEST_FILE) files[rel] = await readFile(path.join(dist, rel));
  }
  for (const rel of await listFiles(path.join(dir, 'migrations'))) {
    if (rel.endsWith('.sql')) {
      files[`migrations/${rel}`] = await readFile(path.join(dir, 'migrations', rel));
    }
  }
  const file = output ?? path.join(dir, `${manifest.id}-${manifest.version}.p365`);
  await writeFile(file, encodePackage(manifest, files));
  return file;
}

/** Par Ed25519: privada em PEM (guarde fora do repositório) e pública em base64. */
async function keygen(outDir: string): Promise<string> {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  await mkdir(outDir, { recursive: true });
  const keyFile = path.join(outDir, 'plugin-signing.pem');
  await writeFile(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  return publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
}

export async function signFile(file: string, keyPem: string): Promise<string> {
  const key = createPrivateKey(keyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new CliError('A chave precisa ser Ed25519.');
  const sigFile = `${file}.sig`;
  await writeFile(sigFile, sign(null, await readFile(file), key));
  return sigFile;
}

interface CatalogEntry {
  id: string;
  name: string;
  description?: string;
  repository?: string;
  versions: {
    version: string;
    kernelApi: string;
    url: string;
    sha256: string;
    signature: string;
  }[];
}

/**
 * Publica um pacote assinado na pasta da loja: copia para `packages/<id>/<versão>/` e atualiza o
 * `catalog.json`. A pasta é depois enviada ao bucket. Versão publicada não muda de conteúdo.
 */
export async function addToCatalog(
  file: string,
  dir: string,
  repository?: string,
): Promise<string> {
  const sigFile = `${file}.sig`;
  if (!existsSync(sigFile)) throw new CliError(`Assinatura ${sigFile} não encontrada; rode sign.`);
  const archive = await readFile(file);
  const { manifest } = JSON.parse(gunzipSync(archive).toString('utf8')) as {
    manifest: {
      id: string;
      name: string;
      version: string;
      kernelApi: string;
      description?: string;
    };
  };
  const { id, name, version, kernelApi, description } = manifest;
  const index = path.join(dir, 'catalog.json');
  const catalog = existsSync(index)
    ? (JSON.parse(await readFile(index, 'utf8')) as { format: 1; plugins: CatalogEntry[] })
    : { format: 1 as const, plugins: [] as CatalogEntry[] };
  let entry = catalog.plugins.find((p) => p.id === id);
  if (!entry) catalog.plugins.push((entry = { id, name, versions: [] }));
  const sha256 = createHash('sha256').update(archive).digest('hex');
  const published = entry.versions.find((v) => v.version === version);
  if (published && published.sha256 !== sha256) {
    throw new CliError(`A versão ${version} de ${id} já foi publicada com outro conteúdo.`);
  }
  Object.assign(entry, { name, ...(description && { description }) });
  if (repository) entry.repository = repository;
  const url = `packages/${id}/${version}/${id}-${version}.p365`;
  const release = {
    version,
    kernelApi,
    url,
    sha256,
    signature: (await readFile(sigFile)).toString('base64'),
  };
  entry.versions = [...entry.versions.filter((v) => v.version !== version), release];
  await mkdir(path.dirname(path.join(dir, url)), { recursive: true });
  await writeFile(path.join(dir, url), archive);
  await writeFile(index, `${JSON.stringify(catalog, null, 2)}\n`);
  return index;
}

/** `grantAll` autoriza todos os acessos ao core que o pacote pede (`requires`); sem ele, nenhum. */
async function install(
  file: string,
  url: string,
  token: string,
  grantAll = false,
): Promise<string> {
  const archive = await readFile(file);
  const { manifest } = JSON.parse(gunzipSync(archive).toString('utf8')) as {
    manifest: { requires?: { scope: string }[] };
  };
  const body = JSON.stringify({
    archive: archive.toString('base64'),
    acceptRisk: true,
    grants: grantAll ? (manifest.requires ?? []).map((r) => r.scope) : [],
  });
  const res = await fetch(new URL('/api/plugins', url), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'plantao360',
    },
    body,
  }).catch((err: unknown) => {
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : '';
    throw new CliError(`Não foi possível conectar a ${url}${cause ? ` (${cause})` : ''}.`);
  });
  const reply = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok)
    throw new CliError(`Install recusado (${res.status}): ${reply.message ?? reply.error}`);
  return reply.message ?? 'Plugin instalado.';
}

const USAGE = `Uso: plantao-plugin <comando>
  create <id> [--dir <pasta>]           cria o projeto do plugin
  build [pasta]                         compila server e web e roda o lint de estilo
  pack [pasta] [--out <arquivo>]        gera <id>-<versão>.p365 a partir do dist
  keygen [--out <pasta>]                gera par Ed25519 (imprime a chave pública)
  sign <arquivo> --key <pem>            grava <arquivo>.sig
  catalog <arquivo> --dir <pasta> [--repository <url>]
                                        adiciona o pacote assinado ao catálogo da loja
  install <arquivo> --url <base> --accept-risk [--grant-all] [--token <t>]
                                        --grant-all autoriza os acessos ao core pedidos em "requires";
                                        envia para a API (token ou env PLANTAO365_PLUGIN_TOKEN);
                                        o plugin executa código no servidor, sem isolamento`;

export async function main(argv: string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      out: { type: 'string' },
      key: { type: 'string' },
      url: { type: 'string' },
      token: { type: 'string' },
      repository: { type: 'string' },
      'accept-risk': { type: 'boolean' },
      'grant-all': { type: 'boolean' },
    },
  });
  const [command, arg] = positionals;
  try {
    switch (command) {
      case 'create':
        if (!arg) throw new CliError('Informe o id do plugin.');
        await create(arg, values.dir ?? arg);
        console.log(`Plugin ${arg} criado em ${values.dir ?? arg}.`);
        return 0;
      case 'build':
        await build(arg ?? '.');
        console.log('Build ok; lint de estilo aprovado.');
        return 0;
      case 'pack':
        console.log(`Pacote: ${await pack(arg ?? '.', values.out)}`);
        return 0;
      case 'keygen':
        console.log(`Chave pública: ${await keygen(values.out ?? '.')}`);
        return 0;
      case 'sign':
        if (!arg || !values.key) throw new CliError('Uso: sign <arquivo> --key <pem>');
        console.log(`Assinatura: ${await signFile(arg, await readFile(values.key, 'utf8'))}`);
        return 0;
      case 'catalog':
        if (!arg || !values.dir) throw new CliError('Uso: catalog <arquivo> --dir <pasta>');
        console.log(`Catálogo: ${await addToCatalog(arg, values.dir, values.repository)}`);
        return 0;
      case 'install': {
        const token = values.token ?? process.env.PLANTAO365_PLUGIN_TOKEN;
        if (!arg || !values.url || !token) {
          throw new CliError('Uso: install <arquivo> --url <base> --token <t> --accept-risk');
        }
        if (!values['accept-risk']) {
          throw new CliError(
            'Instalar um plugin executa código no servidor, sem isolamento. Para aceitar o risco, repita com --accept-risk.',
          );
        }
        console.log(await install(arg, values.url, token, values['grant-all'] === true));
        return 0;
      }
      default:
        console.log(USAGE);
        return command ? 1 : 0;
    }
  } catch (err) {
    if (!(err instanceof CliError)) throw err;
    console.error(err.message);
    return 1;
  }
}
