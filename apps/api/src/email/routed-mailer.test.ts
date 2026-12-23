import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../logger.js';
import { processOutbox } from './outbox.js';
import { createRoutedMailer, type EmailRoute } from './routed-mailer.js';
import type { Mailer } from './types.js';

const message = { to: 'ana@example.com', subject: 'Oi', html: '<p>Oi</p>', text: 'Oi' };
const logger = createLogger({ level: 'silent' });

function setup(route: EmailRoute, timeoutMs?: number) {
  const smtp: Mailer = { kind: 'smtp', send: vi.fn(async () => {}), close: vi.fn() };
  const mailer = createRoutedMailer(smtp, {
    route: async () => route,
    logger,
    from: 'noreply@example.com',
    ...(timeoutMs && { timeoutMs }),
  });
  return { smtp, mailer };
}

describe('mailer roteado', () => {
  it('sem plugin, envia por SMTP', async () => {
    const { smtp, mailer } = setup({ state: 'none' });
    await mailer.send(message);
    expect(smtp.send).toHaveBeenCalledTimes(1);
  });

  it('com plugin ativo, entrega pelo transporte dele com o remetente da instalação', async () => {
    const send = vi.fn(async () => {});
    const { smtp, mailer } = setup({ state: 'ready', pluginId: 'x', transport: { send } });
    await mailer.send(message);
    expect(send).toHaveBeenCalledWith({
      ...message,
      from: 'noreply@example.com',
      attachments: [],
    });
    expect(smtp.send).not.toHaveBeenCalled();
  });

  it('plugin indisponível: não cai no SMTP nem consome a outbox', async () => {
    const { smtp, mailer } = setup({ state: 'unavailable', pluginId: 'x' });
    await expect(mailer.send(message)).rejects.toThrow(/indisponível/);
    expect(smtp.send).not.toHaveBeenCalled();
    const sql = { begin: vi.fn() };
    await processOutbox(sql as never, mailer);
    expect(sql.begin).not.toHaveBeenCalled();
  });

  it('envio do plugin que não responde vira erro', async () => {
    const transport = { send: () => new Promise<void>(() => {}) };
    const { mailer } = setup({ state: 'ready', pluginId: 'x', transport }, 10);
    await expect(mailer.send(message)).rejects.toThrow(/excedeu/);
  });
});
