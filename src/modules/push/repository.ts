import type { Prisma } from '#src/generated/prisma/client.ts';
import type { PushKind } from '#src/generated/prisma/enums.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import type { PushMessage } from '#src/infra/push/PushSender.ts';

type Tx = Prisma.TransactionClient;

export const pushRepository = {
  /** Encola un push ligado a un negocio. Acepta `tx` para crearlo con el pago. */
  enqueue(
    data: { businessId: string; kind: PushKind; paymentId?: string; message: PushMessage },
    tx: Tx = prisma,
  ) {
    return tx.pushJob.create({
      data: {
        businessId: data.businessId,
        kind: data.kind,
        paymentId: data.paymentId,
        payload: data.message as unknown as Prisma.InputJsonValue,
      },
    });
  },

  /**
   * Reclama jobs vencidos con `FOR UPDATE SKIP LOCKED`: si algún día hay
   * varias instancias de la API, cada job lo procesa una sola.
   */
  async claimDue(limit: number, lockMs = 30_000) {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      UPDATE push_jobs
         SET locked_until = now() + (${lockMs}::int * interval '1 millisecond')
       WHERE id IN (
         SELECT id FROM push_jobs
          WHERE status = 'PENDING'
            AND next_attempt_at <= now()
            AND (locked_until IS NULL OR locked_until < now())
          ORDER BY created_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
      RETURNING id`;
    if (rows.length === 0) return [];
    return prisma.pushJob.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      orderBy: { createdAt: 'asc' },
    });
  },

  markSent(id: string, attempts: number) {
    return prisma.pushJob.update({
      where: { id },
      data: { status: 'SENT', attempts, sentAt: new Date(), lockedUntil: null, lastError: null },
    });
  },

  markRetry(id: string, attempts: number, nextAttemptAt: Date, error: string) {
    return prisma.pushJob.update({
      where: { id },
      data: { attempts, nextAttemptAt, lockedUntil: null, lastError: error.slice(0, 500) },
    });
  },

  markFailed(id: string, attempts: number, error: string) {
    return prisma.pushJob.update({
      where: { id },
      data: { status: 'FAILED', attempts, lockedUntil: null, lastError: error.slice(0, 500) },
    });
  },

  recent(limit = 50) {
    return prisma.pushJob.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  },
};
