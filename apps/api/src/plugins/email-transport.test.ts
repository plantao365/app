import { describe, expect, it, vi } from 'vitest';
import type { Sql } from '../db.js';
import type { Logger } from '../logger.js';
import { createCoreContext } from './core-access.js';
import { PluginRegistry } from './registry.js';

const registryWith = (rows: { id: string }[]) =>
  new PluginRegistry({
    sql: (() => Promise.resolve(rows)) as unknown as Sql,
    logger: {} as Logger,
    pluginsDir: '.',
  });

describe('transporte de e-mail de plugin', () => {
  it('ctx.core.email só existe com o acesso email:transport', () => {
    const register = vi.fn();
    expect(createCoreContext({} as Sql, [], register).email).toBeUndefined();
    const core = createCoreContext({} as Sql, ['email:transport'], register);
    core.email!.registerTransport({ send: async () => {} });
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('sem plugin autorizado, a entrega é a padrão', async () => {
    await expect(registryWith([]).emailTransport()).resolves.toEqual({ state: 'none' });
  });

  it('plugin autorizado e não ativo deixa a entrega indisponível', async () => {
    await expect(registryWith([{ id: 'email-ses' }]).emailTransport()).resolves.toEqual({
      state: 'unavailable',
      pluginId: 'email-ses',
    });
  });
});
