import { env } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';
import { Prisma } from '#src/generated/prisma/client.ts';
import type { Role } from '#src/generated/prisma/enums.ts';
import type { PushMessage } from '#src/infra/push/PushSender.ts';
import { devicesRepository } from '#src/modules/devices/repository.ts';
import { formatSoles } from '#src/modules/push/service.ts';
import { pushWorker } from '#src/modules/push/worker.ts';
import { Errors } from '#src/shared/errors.ts';
import { days, limaDateString, limaDayRange, minutes, seconds } from '#src/shared/time.ts';
import type { AuthUser } from '#src/shared/types.ts';

import { paymentsRepository } from './repository.ts';
import type { CreatePaymentInput, ListPaymentsQuery } from './schema.ts';

type PaymentRow = NonNullable<Awaited<ReturnType<typeof paymentsRepository.findInBusiness>>>;

/** Lo que ve la app. `rawText` solo lo ve el dueño (minimización de datos). */
export function toPaymentDto(p: PaymentRow, role: Role) {
  return {
    id: p.id,
    seq: Number(p.seq),
    clientId: p.clientId,
    payerName: p.payerName,
    amountCents: p.amountCents,
    amountText: formatSoles(p.amountCents),
    source: p.source,
    capturedAt: p.capturedAt.toISOString(),
    receivedAt: p.receivedAt.toISOString(),
    deliveredAt: p.deliveredAt?.toISOString() ?? null,
    isLate: p.isLate,
    ...(role === 'OWNER' ? { rawText: p.rawText } : {}),
  };
}

function buildPaymentMessage(
  p: { id: string; seq: bigint },
  input: { payerName: string; amountCents: number; capturedAt: Date; isLate: boolean },
): PushMessage {
  const amount = formatSoles(input.amountCents);
  return {
    title: input.isLate ? 'Yape recibido (atrasado)' : 'Yape recibido',
    body: `${input.payerName} te envió ${amount}`,
    channelId: 'payments',
    data: {
      type: 'PAYMENT_RECEIVED',
      paymentId: p.id,
      seq: String(p.seq),
      payerName: input.payerName,
      amountCents: String(input.amountCents),
      amountText: amount,
      capturedAt: input.capturedAt.toISOString(),
      isLate: String(input.isLate),
    },
  };
}

const sameContent = (a: PaymentRow, b: CreatePaymentInput) =>
  a.payerName === b.payerName &&
  a.amountCents === b.amountCents &&
  a.deviceCapturedAt.getTime() === b.capturedAt.getTime();

const MAX_AGE_MS = days(30);
const MAX_FUTURE_MS = minutes(2);

export const paymentsService = {
  /**
   * Registra un pago de forma IDEMPOTENTE por `(businessId, clientId)`:
   *  - nuevo                         -> 201 { created: true }
   *  - repetido con mismo contenido  -> 200 { created: false } (no duplica)
   *  - repetido con otro contenido   -> 409 CLIENT_ID_CONFLICT
   */
  async create(owner: AuthUser, input: CreatePaymentInput) {
    const existing = await paymentsRepository.findByClientId(owner.businessId, input.clientId);
    if (existing) return resolveDuplicate(existing, input);

    const receivedAt = new Date();

    let clockOffsetMs = 0;
    const iid = input.installationId ?? owner.installationId;
    if (input.sentAt) {
      clockOffsetMs = receivedAt.getTime() - input.sentAt.getTime();
    } else if (iid) {
      const device = await devicesRepository.findByInstallation(iid);
      clockOffsetMs = device?.clockOffsetMs ?? 0;
    }

    let capturedAt = new Date(input.capturedAt.getTime() + clockOffsetMs);
    if (capturedAt.getTime() > receivedAt.getTime() + MAX_FUTURE_MS) {
      capturedAt = receivedAt;
    }
    if (receivedAt.getTime() - capturedAt.getTime() > MAX_AGE_MS) {
      throw Errors.validation([{ field: 'capturedAt', message: 'El pago tiene más de 30 días' }]);
    }

    const isLate =
      input.queued ||
      receivedAt.getTime() - capturedAt.getTime() > seconds(env.LATE_THRESHOLD_SEC);

    try {
      const payment = await paymentsRepository.createWithPush(
        {
          businessId: owner.businessId,
          clientId: input.clientId,
          payerName: input.payerName,
          amountCents: input.amountCents,
          rawText: input.rawText,
          capturedAt,
          deviceCapturedAt: input.capturedAt,
          receivedAt,
          isLate,
          createdById: owner.id,
        },
        (p) => buildPaymentMessage(p, { ...input, capturedAt, isLate }),
      );
      pushWorker.kick();
      logger.info(
        {
          businessId: owner.businessId,
          paymentId: payment.id,
          seq: Number(payment.seq),
          isLate,
          captureToServerMs: receivedAt.getTime() - capturedAt.getTime(),
        },
        'pago registrado',
      );
      return { created: true, payment: toPaymentDto(payment, 'OWNER') };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winner = await paymentsRepository.findByClientId(owner.businessId, input.clientId);
        if (winner) return resolveDuplicate(winner, input);
      }
      throw err;
    }
  },

  async list(auth: AuthUser, query: ListPaymentsQuery) {
    const dayStr = query.day === 'today' ? limaDateString() : query.day;
    const range = dayStr ? limaDayRange(dayStr) : undefined;

    const rows = await paymentsRepository.listAfter({
      businessId: auth.businessId,
      after: query.after,
      limit: query.limit,
      range,
    });
    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit).map((p) => toPaymentDto(p, auth.role));
    const nextCursor = items.length > 0 ? items[items.length - 1].seq : query.after;

    let summary: { day: string; count: number; totalCents: number; totalText: string } | undefined;
    if (range && dayStr) {
      const agg = await paymentsRepository.daySummary(auth.businessId, range);
      const total = agg._sum.amountCents ?? 0;
      summary = { day: dayStr, count: agg._count._all, totalCents: total, totalText: formatSoles(total) };
    }

    return { items, nextCursor, hasMore, ...(summary ? { summary } : {}) };
  },

  async markDelivered(auth: AuthUser, id: string) {
    await paymentsRepository.markDelivered(auth.businessId, id, new Date());
    const payment = await paymentsRepository.findInBusiness(auth.businessId, id);
    if (!payment) throw Errors.notFound('Pago no encontrado');
    return toPaymentDto(payment, 'CASHIER');
  },

  async purgeOldRawText(now = new Date()) {
    const cutoff = new Date(now.getTime() - days(env.RAW_TEXT_RETENTION_DAYS));
    const { count } = await paymentsRepository.purgeRawTextBefore(cutoff);
    if (count > 0) logger.info({ count }, 'raw_text purgado por retención');
    return count;
  },
};

function resolveDuplicate(existing: PaymentRow, input: CreatePaymentInput) {
  if (!sameContent(existing, input)) {
    throw Errors.conflict(
      'Ya existe un pago con ese clientId y datos distintos',
      'CLIENT_ID_CONFLICT',
    );
  }
  return { created: false, payment: toPaymentDto(existing, 'OWNER') };
}
