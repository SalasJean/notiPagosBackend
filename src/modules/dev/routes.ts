import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '#src/infra/db/prisma.ts';
import { getPushSender } from '#src/infra/push/index.ts';
import { MockPushSender } from '#src/infra/push/MockPushSender.ts';
import { pushRepository } from '#src/modules/push/repository.ts';
import { pushService } from '#src/modules/push/service.ts';
import { statusService } from '#src/modules/status/service.ts';
import { Errors } from '#src/shared/errors.ts';
import { parseInput } from '#src/shared/middlewares/validate.ts';

/**
 * Herramientas SOLO para desarrollo/pruebas manuales en Postman.
 * Se montan únicamente si ENABLE_DEV_ROUTES=true (prohibido en producción).
 */
export const devRoutes = Router();

function mockSender() {
  const sender = getPushSender();
  if (!(sender instanceof MockPushSender)) {
    throw Errors.badRequest('Solo disponible con PUSH_PROVIDER=mock');
  }
  return sender;
}

/** Notificaciones que "habría recibido" el cajero + estado del outbox. */
devRoutes.get('/push-log', async (_req, res) => {
  const sender = mockSender();
  const jobs = await pushRepository.recent(20);
  res.json({
    mode: sender.mode,
    delivered: sender.log,
    outbox: jobs.map((j) => ({
      id: j.id,
      kind: j.kind,
      status: j.status,
      attempts: j.attempts,
      nextAttemptAt: j.nextAttemptAt,
      lastError: j.lastError,
      sentAt: j.sentAt,
    })),
  });
});

/** Simular caída de FCM ("fail") o recuperación ("ok"). */
devRoutes.put('/push-mode', (req, res) => {
  const { mode } = parseInput(z.object({ mode: z.enum(['ok', 'fail']) }), req.body);
  mockSender().mode = mode;
  res.json({ mode });
});

/** Forzar ahora el procesamiento del outbox (ignora la espera del backoff). */
devRoutes.post('/push-retry-now', async (_req, res) => {
  await prisma.pushJob.updateMany({
    where: { status: 'PENDING' },
    data: { nextAttemptAt: new Date(), lockedUntil: null },
  });
  res.json({ processed: await pushService.processDueJobs(100) });
});

/** Ejecutar el watchdog de todos los negocios. `minutesAhead` simula el paso del tiempo. */
devRoutes.post('/watchdog/run', async (req, res) => {
  const { minutesAhead } = parseInput(
    z.object({ minutesAhead: z.number().min(0).max(10_000).default(0) }),
    req.body,
  );
  const now = new Date(Date.now() + minutesAhead * 60_000);
  res.json({ results: await statusService.checkAllBusinessesPresence(now) });
});
