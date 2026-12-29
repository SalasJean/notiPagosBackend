import { prisma } from '#src/infra/db/prisma.ts';

/** Acceso a datos de usuarios, negocio y refresh tokens. */
export const authRepository = {
  findUserByUsername(username: string) {
    return prisma.user.findUnique({
      where: { username },
      include: { business: true },
    });
  },

  findUserById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      include: { business: true },
    });
  },

  /** Crea negocio + usuario OWNER (+ móvil aprobado si envió installationId) en 1 transacción. */
  createOwnerWithBusiness(data: {
    businessName: string;
    username: string;
    displayName?: string;
    passwordHash: string;
    installationId?: string;
    deviceName?: string;
    appVersion?: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: { name: data.businessName },
      });
      const user = await tx.user.create({
        data: {
          businessId: business.id,
          username: data.username,
          displayName: data.displayName ?? data.businessName,
          passwordHash: data.passwordHash,
          role: 'OWNER',
        },
        include: { business: true },
      });
      if (data.installationId) {
        const now = new Date();
        await tx.device.upsert({
          where: { installationId: data.installationId },
          create: {
            businessId: business.id,
            userId: user.id,
            installationId: data.installationId,
            deviceName: data.deviceName,
            appVersion: data.appVersion,
            status: 'APPROVED',
            approvedAt: now,
            approvedById: user.id,
            lastSeenAt: now,
          },
          update: {
            businessId: business.id,
            userId: user.id,
            deviceName: data.deviceName,
            appVersion: data.appVersion,
            status: 'APPROVED',
            approvedAt: now,
            approvedById: user.id,
            revokedAt: null,
            fcmToken: null,
            lastSeenAt: now,
          },
        });
      }
      return user;
    });
  },

  findRefreshByHash(tokenHash: string) {
    return prisma.refreshToken.findUnique({ where: { tokenHash } });
  },

  createRefresh(data: {
    userId: string;
    installationId?: string | null;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    return prisma.refreshToken.create({ data });
  },

  /**
   * Rota el token de forma atómica: revoca el actual SOLO si sigue activo y
   * crea el reemplazo. Devuelve null si otro request ya lo había usado.
   */
  async rotateRefresh(
    currentId: string,
    next: {
      userId: string;
      installationId?: string | null;
      familyId: string;
      tokenHash: string;
      expiresAt: Date;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({ data: next });
      const { count } = await tx.refreshToken.updateMany({
        where: { id: currentId, revokedAt: null },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
      if (count === 0) {
        await tx.refreshToken.delete({ where: { id: created.id } });
        return null;
      }
      return created;
    });
  },

  revokeFamily(familyId: string) {
    return prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  revokeAllForUser(userId: string) {
    return prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  revokeByInstallation(installationId: string) {
    return prisma.refreshToken.updateMany({
      where: { installationId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
};
