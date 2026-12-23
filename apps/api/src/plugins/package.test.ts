import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  assertStyleCheck,
  decodePackage,
  encodePackage,
  isKernelCompatible,
  PACKAGE_FORMAT,
} from './package.js';
import { KERNEL_API_VERSION, type PluginManifest } from './types.js';

const manifest: PluginManifest = {
  id: 'demo',
  name: 'Demo',
  version: '1.0.0',
  kernelApi: '^2.0.0',
  server: { entry: 'server/index.js' },
};

describe('pacote de plugin', () => {
  it('codifica e decodifica manifesto e arquivos', () => {
    const pkg = decodePackage(encodePackage(manifest, { 'server/index.js': 'export default {}' }));
    expect(pkg.manifest).toEqual(manifest);
    expect(pkg.files.get('server/index.js')?.toString()).toBe('export default {}');
  });

  it('rejeita caminho com .. (path traversal)', () => {
    const archive = gzipSync(
      JSON.stringify({
        format: PACKAGE_FORMAT,
        manifest,
        files: { 'server/index.js': '', '../evil.js': '' },
      }),
    );
    expect(() => decodePackage(archive)).toThrow(/inválido/);
  });

  it('rejeita entry do manifesto ausente e conteúdo ilegível', () => {
    expect(() => decodePackage(encodePackage(manifest, {}))).toThrow(/server\/index.js/);
    expect(() => decodePackage(Buffer.from('lixo'))).toThrow(/ilegível/);
  });

  it('exige styleCheck no pacote com front e reprova CSS fora do padrão visual', () => {
    const web: PluginManifest = { ...manifest, web: { entry: 'web/remoteEntry.js' } };
    const files = { 'server/index.js': 'x', 'web/remoteEntry.js': 'x' };
    const check = (m: PluginManifest, f: Record<string, string>) =>
      assertStyleCheck(decodePackage(encodePackage(m, f)));
    expect(() => check(web, files)).toThrow(/lint de estilo/);

    const passed: PluginManifest = { ...web, styleCheck: 'passed' };
    const ok = { ...files, 'web/assets/app.css': '.plg-demo { color: var(--text); }' };
    expect(() => check(passed, ok)).not.toThrow();

    // Manifesto diz que passou, mas o CSS do pacote não passa: o kernel confere de novo.
    const bad = { ...files, 'web/assets/app.css': '.btn { color: #000 !important; }' };
    expect(() => check(passed, bad)).toThrow(
      /web\/assets\/app.css:1 Seletor fora do escopo ".btn"/,
    );
    // Decodificar (ativação/extração) não roda o gate.
    expect(() => decodePackage(encodePackage(passed, bad))).not.toThrow();
  });

  it('valida as permissões declaradas: formato, tamanho e duplicidade', () => {
    const ok = {
      resource: 'contact',
      action: 'view-own',
      label: 'Ver',
      description: 'Ver contatos.',
    };
    const decode = (permissions: unknown[]) =>
      decodePackage(
        encodePackage({ ...manifest, permissions } as PluginManifest, {
          'server/index.js': '',
        }),
      );
    expect(decode([ok]).manifest.permissions).toEqual([ok]);
    expect(() => decode([ok, { ...ok, label: 'Outra' }])).toThrow(
      /permissions\.1: permissão duplicada: contact:view-own/,
    );
    expect(() => decode([{ ...ok, resource: 'Contact' }])).toThrow(/permissions\.0\.resource/);
    expect(() => decode([{ ...ok, action: 'a:b' }])).toThrow(/permissions\.0\.action/);
    expect(() => decode([{ ...ok, resource: 'x.y' }])).toThrow(/permissions\.0\.resource/);
    expect(() => decode([{ ...ok, label: ' ' }])).toThrow(/permissions\.0\.label/);
    expect(() => decode([{ resource: 'a', action: 'b' }])).toThrow(/permissions\.0/);
    expect(() =>
      decode(Array.from({ length: 101 }, (_, i) => ({ ...ok, resource: `r${i}` }))),
    ).toThrow(/permissions/);
  });

  it('reserva o id core: é a origem das permissões do core no catálogo', () => {
    expect(() =>
      decodePackage(encodePackage({ ...manifest, id: 'core' }, { 'server/index.js': '' })),
    ).toThrow(/inválido/);
  });

  it('o kernel atual exige o contrato 2.x (plugin 1.x é recusado)', () => {
    expect(KERNEL_API_VERSION).toBe('2.10.0');
    expect(isKernelCompatible('^2.0.0')).toBe(true);
    expect(isKernelCompatible('^1.2.0')).toBe(false);
  });

  it('checa compatibilidade com o contrato do kernel', () => {
    expect(isKernelCompatible('^1.0.0', '1.0.0')).toBe(true);
    expect(isKernelCompatible('^1.0.0', '1.3.0')).toBe(true);
    expect(isKernelCompatible('^1.2.0', '1.1.9')).toBe(false);
    expect(isKernelCompatible('^1.1.3', '1.1.2')).toBe(false);
    expect(isKernelCompatible('^2.0.0', '1.9.9')).toBe(false);
  });
});
