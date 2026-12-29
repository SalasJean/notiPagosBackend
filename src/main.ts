import { env } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import { paymentsService } from '#src/modules/payments/service.ts';
import { pushWorker } from '#src/modules/push/worker.ts';
import { statusService } from '#src/modules/status/service.ts';
import { minutes } from '#src/shared/time.ts';

import { createApp } from './app.ts';

/**
 * Punto de entrada: conecta la BD, levanta HTTP y arranca los procesos de
 * fondo (worker de push, watchdog del dueño y retención de datos).
 */
async function main() {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;

  const server = createApp().listen(env.PORT, () => {
    logger.info(`🚀 NotiPagos API en http://localhost:${env.PORT}/api/v1 (${env.NODE_ENV})`);
  });

  pushWorker.start();

  const watchdog = setInterval(() => {
    statusService
      .checkAllBusinessesPresence()
      .catch((err: unknown) => logger.error({ err }, 'watchdog'));
  }, env.WATCHDOG_INTERVAL_SEC * 1000);

  const retention = setInterval(() => {
    paymentsService.purgeOldRawText().catch((err: unknown) => logger.error({ err }, 'retención'));
  }, minutes(60));

  // Apagado ordenado (Docker envía SIGTERM)
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'apagando...');
    clearInterval(watchdog);
    clearInterval(retention);
    pushWorker.stop();
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'no se pudo iniciar la API');
  process.exit(1);
});
