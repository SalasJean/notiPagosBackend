import type { Prisma } from '#src/generated/prisma/client.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import type { PushMessage } from '#src/infra/push/PushSender.ts';
import { pushRepository } from '#src/modules/push/repository.ts';

export interface NewPaymentData {
  businessId: string;
  clientId: string;
  payerName: string;
  amountCents: number;
  rawText?: string;
  capturedAt: Date;
  deviceCapturedAt: Date;
  receivedAt: Date;
  isLate: boolean;
  createdById: string;
}

export const paymentsRepository = {
  findByClientId(businessId: string, clientId: string) {
    return prisma.payment.findUnique({
      where: { businessId_clientId: { businessId, clientId } },
    });
  },

  findInBusiness(businessId: string, id: string) {
    return prisma.payment.findFirst({ where: { id, businessId } });
  },

  /** Pago + job de notificación en UNA transacción (patrón outbox). */
  createWithPush(
    data: NewPaymentData,
    buildMessage: (p: { id: string; seq: bigint }) => PushMessage,
  ) {
    return prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({ data });
      await pushRepository.enqueue(
        {
          businessId: data.businessId,
          kind: 'PAYMENT_RECEIVED',
          paymentId: payment.id,
          message: buildMessage(payment),
        },
        tx,
      );
      return payment;
    });
  },

  listAfter(params: {
    businessId: string;
    after: number;
    limit: number;
    range?: { start: Date; end: Date };
  }) {
    const where: Prisma.PaymentWhereInput = {
      businessId: params.businessId,
      seq: { gt: BigInt(params.after) },
    };
    if (params.range) {
      where.capturedAt = { gte: params.range.start, lt: params.range.end };
    }
    return prisma.payment.findMany({
      where,
      orderBy: { seq: 'asc' },
      take: params.limit + 1,
    });
  },

  daySummary(businessId: string, range: { start: Date; end: Date }) {
    return prisma.payment.aggregate({
      where: { businessId, capturedAt: { gte: range.start, lt: range.end } },
      _count: { _all: true },
      _sum: { amountCents: true },
    });
  },

  /** Marca entregado solo la primera vez y solo dentro del mismo negocio (idempotente). */
  markDelivered(businessId: string, id: string, at: Date) {
    return prisma.payment.updateMany({
      where: { id, businessId, deliveredAt: null },
      data: { deliveredAt: at },
    });
  },

  /** Minimización de datos: borra el texto crudo de pagos antiguos. */
  purgeRawTextBefore(date: Date) {
    return prisma.payment.updateMany({
      where: { receivedAt: { lt: date }, rawText: { not: null } },
      data: { rawText: null },
    });
  },
};
