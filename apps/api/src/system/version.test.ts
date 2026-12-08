import { describe, expect, it } from 'vitest';
import { resolveVersionInfo } from './version.js';

describe('resolveVersionInfo', () => {
  it('usa as variáveis da imagem e tira o "v" da versão', () => {
    expect(
      resolveVersionInfo({
        APP_VERSION: 'v1.33.0-rc.2',
        APP_COMMIT: 'abcdef1234567890',
        APP_BUILT_AT: '2026-12-07T10:00:00Z',
      }),
    ).toEqual({
      version: '1.33.0-rc.2',
      build: { commit: 'abcdef1234567890', builtAt: '2026-12-07T10:00:00Z' },
    });
  });

  it('sem variáveis cai no package.json e deixa o build vazio', () => {
    const info = resolveVersionInfo(
      {},
      () => '1.2.3',
      () => null,
    );
    expect(info).toEqual({ version: '1.2.3', build: { commit: null, builtAt: null } });
  });

  it('o package.json real da API tem uma versão', () => {
    expect(resolveVersionInfo({}).version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('ignora valores vazios e data inválida', () => {
    expect(
      resolveVersionInfo(
        { APP_VERSION: ' ', APP_COMMIT: '', APP_BUILT_AT: 'ontem' },
        () => '1.0.0',
        () => null,
      ),
    ).toEqual({ version: '1.0.0', build: { commit: null, builtAt: null } });
  });

  it('sem APP_COMMIT usa o commit e a data do git', () => {
    const git = { commit: 'abc1234def', builtAt: '2026-12-08T10:00:00-03:00' };
    expect(
      resolveVersionInfo(
        {},
        () => '1.0.0',
        () => git,
      ).build,
    ).toEqual(git);
  });

  it('APP_COMMIT definido tem prioridade e não consulta o git', () => {
    const git = () => {
      throw new Error('não deveria consultar o git');
    };
    expect(resolveVersionInfo({ APP_COMMIT: 'fromenv' }, () => '1.0.0', git).build).toEqual({
      commit: 'fromenv',
      builtAt: null,
    });
  });

  it('o git real deste checkout devolve commit e data válidos', () => {
    const { build } = resolveVersionInfo({});
    if (build.commit === null) return; // sem git neste ambiente
    expect(build.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(build.builtAt).not.toBeNull();
  });
});
