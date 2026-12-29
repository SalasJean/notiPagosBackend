import { env } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';

import { pushService } from './service.ts';

/**
 * Worker en el mismo proceso: revisa el outbox cada PUSH_POLL_INTERVAL_MS y,
 * además, se puede "despertar" al instante con kick() tras crear un pago
 * (así el aviso sale en milisegundos sin esperar al siguiente ciclo).
 */
let timer: NodeJS.Timeout | undefined;
let running = false;
let pendingKick = false;

async function tick() {
  if (running) {
    pendingKick = true;
    return;
  }
  running = true;
  try {
    do {
      pendingKick = false;
      while ((await pushService.processDueJobs()) > 0) {
        /* sigue mientras haya trabajo */
      }
    } while (pendingKick);
  } catch (err) {
    logger.error({ err }, 'push worker: error en ciclo');
  } finally {
    running = false;
  }
}

export const pushWorker = {
  start() {
    if (timer) return;
    timer = setInterval(() => void tick(), env.PUSH_POLL_INTERVAL_MS);
    logger.info({ everyMs: env.PUSH_POLL_INTERVAL_MS }, 'push worker iniciado');
  },
  stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
  },
  /** Procesar ya (no bloquea al request que lo llama). */
  kick() {
    if (timer) void tick();
  },
};
