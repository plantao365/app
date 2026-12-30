import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db.js';
import { loginAs } from '../test-app.js';
import { createTestDb, TEST_DATABASE_URL, type TestDb } from '../test-utils.js';
import {
  createCoreContext,
  describeRequires,
  isAppCompatible,
  readAppVersion,
} from './core-access.js';
import { decodePackage, encodePackage } from './package.js';
import type { PluginManifest } from './types.js';

const base: PluginManifest = {
  id: 'demo',
  name: 'Demo',
  version: '1.0.0',
  kernelApi: '^2.0.0',
};

describe('compatibilidade com a versão do app', () => {
  it('sem faixa no manifesto aceita qualquer versão', () => {
    expect(isAppCompatible(base, '9.9.9')).toBe(true);
  });

  it('confere a faixa contra a versão do build', () => {
    const m = { ...base, plantao365: '>=1.33.0 <2.0.0' };
    expect(isAppCompatible(m, '1.33.0-rc.2')).toBe(true);
    expect(isAppCompatible(m, '1.32.0')).toBe(false);
    expect(isAppCompatible(m, '2.0.0')).toBe(false);
  });
});

describe('acessos ao core no manifesto', () => {
  it('descreve cada acesso com a decisão do administrador', () => {
    const m = {
      ...base,
      requires: [{ scope: 'schedule:read' as const, reason: 'Mostrar a escala.' }],
    };
    expect(describeRequires(m, new Set(['schedule:read']))).toEqual([
      expect.objectContaining({
        scope: 'schedule:read',
        reason: 'Mostrar a escala.',
        granted: true,
      }),
    ]);
    expect(describeRequires(m, new Set())[0]).toMatchObject({ granted: false });
    expect(describeRequires(base, new Set())).toEqual([]);
  });

  it('o pacote recusa acesso desconhecido, repetido e sem motivo', () => {
    const pack = (requires: unknown) => encodePackage({ ...base, requires } as PluginManifest, {});
    expect(
      decodePackage(pack([{ scope: 'schedule:read', reason: 'ok' }])).manifest.requires,
    ).toHaveLength(1);
    expect(() => decodePackage(pack([{ scope: 'users:delete', reason: 'ok' }]))).toThrow(
      /requires/,
    );
    expect(() => decodePackage(pack([{ scope: 'schedule:read', reason: '' }]))).toThrow(/requires/);
    expect(() =>
      decodePackage(
        pack([
          { scope: 'schedule:read', reason: 'a' },
          { scope: 'schedule:read', reason: 'b' },
        ]),
      ),
    ).toThrow(/duplicado/);
  });

  it('o pacote recusa faixa de versão mal formada', () => {
    expect(() => decodePackage(encodePackage({ ...base, plantao365: 'qualquer' }, {}))).toThrow(
      /plantao365/,
    );
  });
});

describe('ctx.core', () => {
  const sql = {} as Sql;

  it('não expõe recurso sem autorização', () => {
    const core = createCoreContext(sql, []);
    expect(core.granted).toEqual([]);
    expect(core.schedule).toBeUndefined();
    expect(core.members).toBeUndefined();
  });

  it('expõe só o recurso autorizado', () => {
    const core = createCoreContext(sql, ['schedule:read']);
    expect(core.schedule).toBeDefined();
    expect(core.members).toBeUndefined();
  });

  it('valida o intervalo e a equipe antes de consultar', async () => {
    const core = createCoreContext(sql, ['schedule:read', 'members:read']);
    await expect(
      core.schedule!.listShifts({ teamId: 'x', from: '2026-01-01', to: '2026-01-02' }),
    ).rejects.toThrow();
    await expect(
      core.schedule!.listShifts({
        teamId: '8d1c0b1e-5e55-4f3f-9a35-6e2a2f3d4a10',
        from: '2026-01-01',
        to: '2028-01-01',
      }),
    ).rejects.toThrow();
    await expect(core.members!.list('x')).rejects.toThrow();
    await expect(core.members!.listOnRotation('x', '2026-01-01')).rejects.toThrow();
    await expect(
      core.members!.listOnRotation('8d1c0b1e-5e55-4f3f-9a35-6e2a2f3d4a10', 'hoje'),
    ).rejects.toThrow();
  });

  it('aceita o id fixo da equipe principal (0000...0001)', async () => {
    const fake = Object.assign(() => Promise.resolve([]), {}) as unknown as Sql;
    const core = createCoreContext(fake, ['members:read']);
    const principal = '00000000-0000-0000-0000-000000000001';
    await expect(core.members!.list(principal)).resolves.toEqual([]);
    await expect(core.members!.listOnRotation(principal, '2026-01-01')).resolves.toEqual([]);
  });

  it('members:email sozinho não libera membros', () => {
    expect(createCoreContext(sql, ['members:email']).members).toBeUndefined();
  });

  describe('teams:read', () => {
    const team = '8d1c0b1e-5e55-4f3f-9a35-6e2a2f3d4a10';
    const fakeWith = (rows: unknown[]) => (() => Promise.resolve(rows)) as unknown as Sql;

    it('só existe com o escopo', () => {
      expect(createCoreContext(sql, ['members:read']).teams).toBeUndefined();
      expect(createCoreContext(sql, ['teams:read']).teams).toBeDefined();
    });

    it('devolve a equipe, ou null se não existir', async () => {
      const row = { id: team, name: 'SRE' };
      await expect(
        createCoreContext(fakeWith([row]), ['teams:read']).teams!.get(team),
      ).resolves.toEqual(row);
      await expect(
        createCoreContext(fakeWith([]), ['teams:read']).teams!.get(team),
      ).resolves.toBeNull();
    });

    it('valida o teamId', async () => {
      await expect(createCoreContext(sql, ['teams:read']).teams!.get('x')).rejects.toThrow();
    });
  });

  describe('members:identity', () => {
    const team = '8d1c0b1e-5e55-4f3f-9a35-6e2a2f3d4a10';
    const rows = [{ id: 'u1', email: 'a@x.com', badgeNumber: '123' }];
    const capture = () => {
      const calls: { text: string; values: unknown[] }[] = [];
      const fake = ((strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push({ text: strings.join('?'), values });
        return Promise.resolve(rows);
      }) as unknown as Sql;
      return { fake, calls };
    };

    it('não existe sem o escopo, nem com members:read ou members:email', () => {
      expect(
        createCoreContext(sql, ['members:read', 'members:email']).members?.listIdentities,
      ).toBe(undefined);
      expect(createCoreContext(sql, ['members:identity']).members).toBeUndefined();
    });

    it('existe com o escopo e members:read, sem alargar o list', async () => {
      const { fake, calls } = capture();
      const core = createCoreContext(fake, ['members:read', 'members:identity']);
      expect(core.members!.listIdentities).toBeTypeOf('function');
      await expect(core.members!.listIdentities!(team)).resolves.toEqual(rows);
      expect(calls[0]!.values).toEqual([team]);
      await core.members!.list(team);
      expect(calls[1]!.text).not.toMatch(/email|badge_number/);
    });

    it('exclui o master e ordena de forma estável', async () => {
      const { fake, calls } = capture();
      await createCoreContext(fake, ['members:read', 'members:identity']).members!.listIdentities!(
        team,
      );
      expect(calls[0]!.text).toMatch(/where not u\.is_master/);
      expect(calls[0]!.text).toMatch(/order by lower\(u\.name\), u\.id/);
    });

    it('valida o teamId antes de consultar', async () => {
      const { fake, calls } = capture();
      const core = createCoreContext(fake, ['members:read', 'members:identity']);
      await expect(core.members!.listIdentities!('x')).rejects.toThrow();
      expect(calls).toHaveLength(0);
      await expect(
        core.members!.listIdentities!('00000000-0000-0000-0000-000000000001'),
      ).resolves.toEqual(rows);
    });
  });
});

describe.skipIf(!TEST_DATABASE_URL)('members:identity e convites', () => {
  const team = '00000000-0000-0000-0000-000000000001';
  const ids: Record<string, string> = {};
  let t: TestDb;

  beforeAll(async () => {
    t = await createTestDb();
    for (const status of ['accepted', 'pending', 'declined']) {
      const { id } = await loginAs(t.sql, { email: `${status}@x.com` });
      await t.sql`update team_members set status = ${status} where user_id = ${id}`;
      ids[status] = id;
    }
  });

  afterAll(async () => {
    await t?.drop();
  });

  const members = () => createCoreContext(t.sql, ['members:read', 'members:identity']).members!;

  it('listIdentities só devolve quem aceitou o convite', async () => {
    await expect(members().listIdentities!(team)).resolves.toEqual([
      { id: ids['accepted'], email: 'accepted@x.com', badgeNumber: null },
    ]);
  });

  it('list segue devolvendo todos os vínculos com o status', async () => {
    const rows = await members().list(team);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({
      [ids['accepted']!]: 'accepted',
      [ids['pending']!]: 'pending',
      [ids['declined']!]: 'declined',
    });
  });
});

describe('readAppVersion', () => {
  it('usa a versão da imagem, que na RC difere da do package.json', () => {
    expect(readAppVersion({ APP_VERSION: 'v9.9.9-rc.1' })).toBe('9.9.9-rc.1');
    expect(readAppVersion({})).toMatch(/^\d+\.\d+\.\d+/);
  });
});
