import { describe, expect, it } from 'vitest';
import { isKernelCompatible } from './package.js';
import { KERNEL_API_VERSION, pluginManifestSchema } from './types.js';

const base = {
  id: 'splunk-on-call',
  name: 'Splunk On-Call',
  version: '1.0.0',
  kernelApi: '^2.1.0',
};
const parse = (extra: object) => pluginManifestSchema.safeParse({ ...base, ...extra });

describe('navGroups no manifesto (kernel 2.1.0 em diante)', () => {
  it('o kernel está na versão que introduz as seções de menu ou em outra mais nova', () => {
    expect(isKernelCompatible('^2.1.0')).toBe(true);
    expect(KERNEL_API_VERSION).toBe('2.11.0');
  });

  it('é opcional: manifesto sem navGroups continua válido', () => {
    const result = parse({});
    expect(result.success).toBe(true);
    expect(result.data?.navGroups).toBeUndefined();
  });

  it('aceita seções com id em kebab-case e rótulo', () => {
    const result = parse({ navGroups: [{ id: 'integrations', label: 'Integrações' }] });
    expect(result.success).toBe(true);
    expect(result.data?.navGroups).toEqual([{ id: 'integrations', label: 'Integrações' }]);
  });

  it.each([
    ['seção do app (schedule)', [{ id: 'schedule', label: 'X' }]],
    ['seção do app (admin)', [{ id: 'admin', label: 'X' }]],
    ['seção do app (settings)', [{ id: 'settings', label: 'X' }]],
    ['id com maiúscula', [{ id: 'Integrations', label: 'X' }]],
    ['id curto demais', [{ id: 'a', label: 'X' }]],
    ['id com caractere inválido', [{ id: 'int_egr', label: 'X' }]],
    ['rótulo vazio', [{ id: 'integrations', label: '   ' }]],
    ['rótulo longo', [{ id: 'integrations', label: 'x'.repeat(41) }]],
    [
      'id repetido',
      [
        { id: 'integrations', label: 'A' },
        { id: 'integrations', label: 'B' },
      ],
    ],
    ['seções demais', Array.from({ length: 6 }, (_, i) => ({ id: `grupo-${i}`, label: 'G' }))],
  ])('recusa %s', (_, navGroups) => {
    expect(parse({ navGroups }).success).toBe(false);
  });
});
