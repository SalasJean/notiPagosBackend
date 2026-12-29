import { prisma } from '#src/infra/db/prisma.ts';

export const cashiersRepository = {
  create(data: {
    businessId: string;
    username: string;
    displayName?: string;
    passwordHash: string;
    isActive: boolean;
  }) {
    return prisma.user.create({
      data: { ...data, role: 'CASHIER' },
      include: { devices: true },
    });
  },

  listByBusiness(businessId: string) {
    return prisma.user.findMany({
      where: { businessId, role: 'CASHIER' },
      orderBy: { createdAt: 'desc' },
      include: {
        devices: {
          orderBy: { updatedAt: 'desc' },
          select: {
            id: true,
            installationId: true,
            deviceName: true,
            status: true,
            lastSeenAt: true,
          },
        },
      },
    });
  },

  findInBusiness(businessId: string, id: string) {
    return prisma.user.findFirst({
      where: { id, businessId, role: 'CASHIER' },
    });
  },

  update(
    id: string,
    data: { username?: string; displayName?: string; passwordHash?: string; isActive?: boolean },
  ) {
    return prisma.user.update({
      where: { id },
      data,
    });
  },

  deleteById(id: string) {
    return prisma.user.delete({ where: { id } });
  },
};
