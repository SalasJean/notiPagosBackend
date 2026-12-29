import { env } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';
import { getPushSender } from '#src/infra/push/index.ts';
import type { PushMessage } from '#src/infra/push/PushSender.ts';
import { devicesRepository } from '#src/modules/devices/repository.ts';
import { minutes, seconds } from '#src/shared/time.ts';

import { pushRepository } from './repository.ts';

/** Espera antes de cada reintento (backoff exponencial con tope). */
const BACKOFF_MS = [
  seconds(5),
  seconds(15),
  minutes(1),
  minutes(2),
  minutes(5),
  minutes(10),
  minutes(30),
];

export const backoffFor = (attempt: number) =>
  BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];

/** Formato visible del monto: 2550 -> "S/ 25.50" */
export const formatSoles = (cents: number) => `S/ ${(cents / 100).toFixed(2)}`;

export const pushService = {
  /**
   * Procesa los jobs pendientes una vez. Cada job se envía ÚNICAMENTE a los
   * celulares CASHIER APROBADOS de su mismo `businessId`.
   */
  async processDueJobs(batchSize = 20): Promise<number> {
    const jobs = await pushRepository.claimDue(batchSize);
    const sender = getPushSender();

    for (const job of jobs) {
      const attempts = job.attempts + 1;
      try {
        const tokens = await devicesRepository.fcmTokensByBusinessAndRole(
          job.businessId,
          'CASHIER',
        );
        const message = job.payload as unknown as PushMessage;
        const result =
          tokens.length === 0
            ? { successCount: 0, invalidTokens: [], error: 'No hay celulares de cajero aprobados con FCM' }
            : await sender.send(tokens, message);

        if (result.invalidTokens.length > 0) {
          await devicesRepository.removeInvalidTokens(result.invalidTokens);
        }

        if (result.successCount > 0) {
          await pushRepository.markSent(job.id, attempts);
        } else {
          await failOrRetry(job.id, attempts, result.error ?? 'Envío fallido');
        }
      } catch (err) {
        await failOrRetry(job.id, attempts, (err as Error).message);
      }
    }
    return jobs.length;
  },
};

async function failOrRetry(id: string, attempts: number, error: string) {
  if (attempts >= env.PUSH_MAX_ATTEMPTS) {
    logger.warn({ jobId: id, attempts, error }, 'push FAILED definitivamente');
    await pushRepository.markFailed(id, attempts, error);
  } else {
    const next = new Date(Date.now() + backoffFor(attempts));
    logger.info({ jobId: id, attempts, next, error }, 'push reintentará');
    await pushRepository.markRetry(id, attempts, next, error);
  }
}
