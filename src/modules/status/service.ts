import { env } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';
import { prisma } from '#src/infra/db/prisma.ts';
import { devicesRepository } from '#src/modules/devices/repository.ts';
import { pushRepository } from '#src/modules/push/repository.ts';
import { pushWorker } from '#src/modules/push/worker.ts';
import { minutes } from '#src/shared/time.ts';
import type { AuthUser } from '#src/shared/types.ts';

import { statusRepository } from './repository.ts';
import type { HeartbeatInput } from './schema.ts';

const thresholdMs = () => minutes(env.OWNER_OFFLINE_THRESHOLD_MIN);

export const statusService = {
  /** Señal de vida del celular del dueño de su negocio (RF6). */
  async heartbeat(owner: AuthUser, input: HeartbeatInput) {
    const now = new Date();
    const clockOffsetMs = now.getTime() - input.deviceTime.getTime();
    await devicesRepository.recordHeartbeat({
      businessId: owner.businessId,
      userId: owner.id,
      installationId: input.installationId,
      clockOffsetMs,
      listenerEnabled: input.listenerEnabled,
      pendingQueue: input.pendingQueue,
      appVersion: input.appVersion,
      at: now,
    });
    await statusService.checkOwnerPresence(owner.businessId, now);
    return {
      serverTime: now.toISOString(),
      clockOffsetMs,
      offlineThresholdSec: env.OWNER_OFFLINE_THRESHOLD_MIN * 60,
    };
  },

  async getStatus(businessId: string, now = new Date()) {
    const device = await devicesRepository.latestSeenByBusinessAndRole(businessId, 'OWNER');
    const lastSeenAt = device?.lastSeenAt ?? null;
    const sinceMs = lastSeenAt ? now.getTime() - lastSeenAt.getTime() : null;
    return {
      ownerOnline: sinceMs !== null && sinceMs <= thresholdMs(),
      lastSeenAt: lastSeenAt?.toISOString() ?? null,
      secondsSinceLastSeen: sinceMs === null ? null : Math.floor(sinceMs / 1000),
      offlineThresholdSec: env.OWNER_OFFLINE_THRESHOLD_MIN * 60,
      listenerEnabled: device?.listenerEnabled ?? null,
      pendingQueue: device?.pendingQueue ?? null,
      serverTime: now.toISOString(),
    };
  },

  /**
   * Watchdog por negocio: si cambió la presencia del dueño, encola UN aviso
   * push para los cajeros aprobados de ESE negocio.
   */
  async checkOwnerPresence(businessId: string, now = new Date()) {
    const status = await statusService.getStatus(businessId, now);
    if (status.lastSeenAt === null) return { online: false, changed: false };

    const biz = await statusRepository.getBusinessPresence(businessId);
    if (!biz) return { online: false, changed: false };

    if (biz.ownerPresenceOnline === status.ownerOnline) {
      return { online: status.ownerOnline, changed: false };
    }

    if (biz.ownerPresenceOnline === null) {
      await statusRepository.setBusinessPresence(businessId, status.ownerOnline, now);
      return { online: status.ownerOnline, changed: false };
    }

    await prisma.$transaction(async (tx) => {
      await statusRepository.setBusinessPresence(businessId, status.ownerOnline, now, tx);
      await pushRepository.enqueue(
        {
          businessId,
          kind: status.ownerOnline ? 'OWNER_ONLINE' : 'OWNER_OFFLINE',
          message: status.ownerOnline
            ? {
                title: 'Celular del dueño conectado',
                body: 'Los avisos de Yape funcionan otra vez',
                channelId: 'status',
                data: { type: 'OWNER_ONLINE', lastSeenAt: status.lastSeenAt ?? '' },
              }
            : {
                title: '⚠️ Celular del dueño sin señal',
                body: 'Verifica los pagos en Yape por otro medio',
                channelId: 'status',
                data: { type: 'OWNER_OFFLINE', lastSeenAt: status.lastSeenAt ?? '' },
              },
        },
        tx,
      );
    });
    pushWorker.kick();
    logger.warn({ businessId, online: status.ownerOnline }, 'cambio de presencia del dueño');
    return { online: status.ownerOnline, changed: true };
  },

  /** Revisa todos los negocios registrados (invocado por el intervalo del servidor). */
  async checkAllBusinessesPresence(now = new Date()) {
    const businesses = await statusRepository.listAllBusinessIds();
    const results: { businessId: string; online: boolean; changed: boolean }[] = [];
    for (const b of businesses) {
      const r = await statusService.checkOwnerPresence(b.id, now);
      results.push({ businessId: b.id, ...r });
    }
    return results;
  },
};
