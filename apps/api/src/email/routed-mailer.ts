import type { CoreEmailTransport } from '@plantao365/plugin-sdk';
import type { Logger } from '../logger.js';
import { inlineImages } from './mailer.js';
import type { Mailer } from './types.js';

export type EmailRoute =
  | { state: 'none' }
  | { state: 'ready'; pluginId: string; transport: CoreEmailTransport }
  | { state: 'unavailable'; pluginId: string };

export interface RoutedMailerOptions {
  /** Quem entrega agora; consultado a cada ciclo, porque plugins mudam sem reiniciar a API. */
  route: () => Promise<EmailRoute>;
  logger: Logger;
  from?: string | undefined;
  /** Tempo máximo de um envio do plugin. */
  timeoutMs?: number;
}

/** Entrega pelo transporte do plugin ativo; sem plugin, pelo mailer padrão (SMTP). */
export function createRoutedMailer(fallback: Mailer, options: RoutedMailerOptions): Mailer {
  const { route, logger, from, timeoutMs = 20_000 } = options;
  let held: string | undefined;
  return {
    kind: fallback.kind,
    async ready() {
      const current = await route();
      const unavailable = current.state === 'unavailable' ? current.pluginId : undefined;
      if (unavailable && unavailable !== held) {
        logger.error(
          { pluginId: unavailable },
          'Transporte de e-mail do plugin indisponível: envios pendentes até ele voltar ou ser desabilitado',
        );
      }
      held = unavailable;
      return !unavailable;
    },
    async send(message, context) {
      const current = await route();
      if (current.state === 'none') return fallback.send(message, context);
      if (current.state === 'unavailable') {
        throw new Error(`Transporte de e-mail do plugin ${current.pluginId} indisponível`);
      }
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          current.transport.send({
            ...message,
            ...(from && { from }),
            attachments: inlineImages(message.html),
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`Envio pelo plugin excedeu ${timeoutMs} ms`)),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    close: () => fallback.close(),
  };
}
