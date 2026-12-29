import type { Role } from '#src/generated/prisma/enums.ts';
import { prisma } from '#src/infra/db/prisma.ts';

export const devicesRepository = {
  /**
   * Registra/actualiza un móvil al hacer login:
   * - OWNER: queda APPROVED automáticamente.
   * - CASHIER habilitado (creado por el dueño): su móvil queda APPROVED
   *   automáticamente para entrar sin fricción, SALVO que ese móvil haya sido
   *   explícitamente REVOKED por el dueño (en cuyo caso sigue REVOKED).
   */
  async registerOnLogin(data: {
    businessId: string;
    userId: string;
    role: Role;
    installationId: string;
    deviceName?: string;
    appVersion?: string;
  }) {
    const now = new Date();
    const existing = await prisma.device.findUnique({
      where: { installationId: data.installationId },
    });

    if (data.role === 'OWNER') {
      return prisma.device.upsert({
        where: { installationId: data.installationId },
        create: {
          businessId: data.businessId,
          userId: data.userId,
          installationId: data.installationId,
          deviceName: data.deviceName,
          appVersion: data.appVersion,
          status: 'APPROVED',
          approvedAt: now,
          approvedById: data.userId,
          lastSeenAt: now,
        },
        update: {
          businessId: data.businessId,
          userId: data.userId,
          deviceName: existing?.deviceName ?? data.deviceName,
          appVersion: data.appVersion ?? existing?.appVersion,
          status: 'APPROVED',
          approvedAt: existing?.approvedAt ?? now,
          approvedById: existing?.approvedById ?? data.userId,
          revokedAt: null,
          lastSeenAt: now,
          ...(existing && existing.businessId !== data.businessId ? { fcmToken: null } : {}),
        },
      });
    }

    // CASHIER: si el mismo móvil ya fue revocado en este negocio/usuario, mantener REVOKED
    if (
      existing &&
      existing.businessId === data.businessId &&
      existing.userId === data.userId &&
      existing.status === 'REVOKED'
    ) {
      return existing;
    }

    // Si el cajero ya está habilitado por el dueño, su móvil queda APPROVED directo
    const keepCustomName =
      existing && existing.businessId === data.businessId && existing.userId === data.userId
        ? existing.deviceName
        : null;

    return prisma.device.upsert({
      where: { installationId: data.installationId },
      create: {
        businessId: data.businessId,
        userId: data.userId,
        installationId: data.installationId,
        deviceName: data.deviceName,
        appVersion: data.appVersion,
        status: 'APPROVED',
        approvedAt: now,
        lastSeenAt: now,
      },
      update: {
        businessId: data.businessId,
        userId: data.userId,
        deviceName: keepCustomName ?? data.deviceName,
        appVersion: data.appVersion ?? existing?.appVersion,
        status: 'APPROVED',
        approvedAt: existing?.approvedAt ?? now,
        revokedAt: null,
        lastSeenAt: now,
        ...(existing && existing.businessId !== data.businessId ? { fcmToken: null } : {}),
      },
    });
  },

  /**
   * Actualiza el token FCM de un celular YA autorizado. Deduplica el token si
   * estaba asociado a otro registro.
   */
  upsertFcmToken(data: {
    businessId: string;
    userId: string;
    role: Role;
    installationId: string;
    fcmToken: string;
    appVersion?: string;
    deviceName?: string;
  }) {
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      await tx.device.updateMany({
        where: { fcmToken: data.fcmToken, NOT: { installationId: data.installationId } },
        data: { fcmToken: null },
      });
      return tx.device.upsert({
        where: { installationId: data.installationId },
        create: {
          businessId: data.businessId,
          userId: data.userId,
          installationId: data.installationId,
          fcmToken: data.fcmToken,
          appVersion: data.appVersion,
          deviceName: data.deviceName,
          status: data.role === 'OWNER' ? 'APPROVED' : 'PENDING',
          approvedAt: data.role === 'OWNER' ? now : null,
          approvedById: data.role === 'OWNER' ? data.userId : null,
          lastSeenAt: now,
        },
        update: {
          userId: data.userId,
          fcmToken: data.fcmToken,
          appVersion: data.appVersion,
          ...(data.deviceName ? { deviceName: data.deviceName } : {}),
          lastSeenAt: now,
        },
      });
    });
  },

  /** Heartbeat del dueño: guarda señal de vida en su negocio. */
  recordHeartbeat(data: {
    businessId: string;
    userId: string;
    installationId: string;
    clockOffsetMs: number;
    listenerEnabled?: boolean;
    pendingQueue?: number;
    appVersion?: string;
    at: Date;
  }) {
    const fields = {
      businessId: data.businessId,
      userId: data.userId,
      lastSeenAt: data.at,
      clockOffsetMs: data.clockOffsetMs,
      listenerEnabled: data.listenerEnabled,
      pendingQueue: data.pendingQueue,
      appVersion: data.appVersion,
    };
    return prisma.device.upsert({
      where: { installationId: data.installationId },
      create: {
        installationId: data.installationId,
        status: 'APPROVED',
        approvedAt: data.at,
        approvedById: data.userId,
        ...fields,
      },
      update: fields,
    });
  },

  findByInstallation(installationId: string) {
    return prisma.device.findUnique({ where: { installationId } });
  },

  findInBusiness(businessId: string, id: string) {
    return prisma.device.findFirst({
      where: { id, businessId },
      include: { user: { select: { id: true, username: true, displayName: true, role: true } } },
    });
  },

  listByBusiness(businessId: string) {
    return prisma.device.findMany({
      where: { businessId },
      include: { user: { select: { id: true, username: true, displayName: true, role: true } } },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });
  },

  updateName(id: string, deviceName: string) {
    return prisma.device.update({
      where: { id },
      data: { deviceName },
      include: { user: { select: { id: true, username: true, displayName: true, role: true } } },
    });
  },

  approvePendingForUser(userId: string, approvedById: string) {
    return prisma.device.updateMany({
      where: { userId, status: 'PENDING' },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedById, revokedAt: null },
    });
  },

  approve(id: string, approvedById: string) {
    return prisma.device.update({
      where: { id },
      data: {
        status: 'APPROVED',
        approvedAt: new Date(),
        approvedById,
        revokedAt: null,
      },
      include: { user: { select: { id: true, username: true, displayName: true, role: true } } },
    });
  },

  revoke(id: string) {
    return prisma.device.update({
      where: { id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        fcmToken: null,
      },
      include: { user: { select: { id: true, username: true, displayName: true, role: true } } },
    });
  },

  clearFcmToken(userId: string, installationId: string) {
    return prisma.device.updateMany({
      where: { userId, installationId },
      data: { fcmToken: null },
    });
  },

  clearAllFcmTokensForUser(userId: string) {
    return prisma.device.updateMany({
      where: { userId },
      data: { fcmToken: null },
    });
  },

  /** Tokens FCM activos SOLO de móviles APROBADOS del negocio y rol indicados. */
  async fcmTokensByBusinessAndRole(businessId: string, role: Role): Promise<string[]> {
    const rows = await prisma.device.findMany({
      where: {
        businessId,
        status: 'APPROVED',
        user: { role, isActive: true },
        fcmToken: { not: null },
      },
      select: { fcmToken: true },
    });
    return rows.map((r) => r.fcmToken!).filter(Boolean);
  },

  removeInvalidTokens(tokens: string[]) {
    if (tokens.length === 0) return Promise.resolve({ count: 0 });
    return prisma.device.updateMany({
      where: { fcmToken: { in: tokens } },
      data: { fcmToken: null },
    });
  },

  /** Dispositivo aprobado del rol que se reportó más recientemente en un negocio. */
  latestSeenByBusinessAndRole(businessId: string, role: Role) {
    return prisma.device.findFirst({
      where: {
        businessId,
        status: 'APPROVED',
        user: { role },
        lastSeenAt: { not: null },
      },
      orderBy: { lastSeenAt: 'desc' },
    });
  },
};
