import type { Prisma } from '#src/generated/prisma/client.ts';
import { prisma } from '#src/infra/db/prisma.ts';

export const statusRepository = {
  async getBusinessPresence(businessId: string) {
    return prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, ownerPresenceOnline: true, ownerPresenceChangedAt: true },
    });
  },

  setBusinessPresence(
    businessId: string,
    online: boolean,
    changedAt: Date,
    tx: Prisma.TransactionClient = prisma,
  ) {
    return tx.business.update({
      where: { id: businessId },
      data: { ownerPresenceOnline: online, ownerPresenceChangedAt: changedAt },
    });
  },

  listAllBusinessIds() {
    return prisma.business.findMany({ select: { id: true } });
  },
};
