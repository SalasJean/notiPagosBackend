import { logger } from '#src/config/logger.ts';
import { authRepository } from '#src/modules/auth/repository.ts';
import { Errors } from '#src/shared/errors.ts';
import type { AuthUser } from '#src/shared/types.ts';

import { devicesRepository } from './repository.ts';
import type { RegisterFcmTokenInput, UpdateDeviceInput } from './schema.ts';

type DeviceWithUser = NonNullable<Awaited<ReturnType<typeof devicesRepository.findInBusiness>>>;

function toDeviceDto(d: DeviceWithUser) {
  return {
    id: d.id,
    installationId: d.installationId,
    deviceName: d.deviceName,
    status: d.status,
    appVersion: d.appVersion,
    approvedAt: d.approvedAt?.toISOString() ?? null,
    revokedAt: d.revokedAt?.toISOString() ?? null,
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
    user: d.user,
  };
}

export const devicesService = {
  async getMyDevice(auth: AuthUser) {
    if (!auth.installationId) {
      return { installationId: null, status: auth.role === 'OWNER' ? 'APPROVED' : 'PENDING' };
    }
    const device = await devicesRepository.findByInstallation(auth.installationId);
    if (!device || device.businessId !== auth.businessId) {
      return { installationId: auth.installationId, status: 'PENDING' };
    }
    return {
      id: device.id,
      installationId: device.installationId,
      deviceName: device.deviceName,
      status: device.status,
      approvedAt: device.approvedAt?.toISOString() ?? null,
      revokedAt: device.revokedAt?.toISOString() ?? null,
    };
  },

  async registerFcmToken(auth: AuthUser, input: RegisterFcmTokenInput) {
    if (auth.installationId && auth.installationId !== input.installationId) {
      throw Errors.forbidden(
        'installationId no coincide con la sesión actual',
        'DEVICE_MISMATCH',
      );
    }
    const device = await devicesRepository.upsertFcmToken({
      businessId: auth.businessId,
      userId: auth.id,
      role: auth.role,
      ...input,
    });
    return {
      id: device.id,
      installationId: device.installationId,
      status: device.status,
      appVersion: device.appVersion,
      lastSeenAt: device.lastSeenAt,
    };
  },

  async listBusinessDevices(businessId: string) {
    const rows = await devicesRepository.listByBusiness(businessId);
    return { items: rows.map(toDeviceDto) };
  },

  async update(owner: AuthUser, deviceId: string, input: UpdateDeviceInput) {
    const device = await devicesRepository.findInBusiness(owner.businessId, deviceId);
    if (!device) throw Errors.notFound('Dispositivo no encontrado');
    const updated = await devicesRepository.updateName(device.id, input.deviceName);
    logger.info({ businessId: owner.businessId, deviceId: device.id }, 'móvil editado por dueño');
    return toDeviceDto(updated);
  },

  async approve(owner: AuthUser, deviceId: string) {
    const device = await devicesRepository.findInBusiness(owner.businessId, deviceId);
    if (!device) throw Errors.notFound('Dispositivo no encontrado');
    const updated = await devicesRepository.approve(device.id, owner.id);
    logger.info({ businessId: owner.businessId, deviceId: device.id }, 'móvil aprobado por dueño');
    return toDeviceDto(updated);
  },

  async revoke(owner: AuthUser, deviceId: string) {
    const device = await devicesRepository.findInBusiness(owner.businessId, deviceId);
    if (!device) throw Errors.notFound('Dispositivo no encontrado');
    if (owner.installationId && device.installationId === owner.installationId) {
      throw Errors.badRequest('No puedes revocar tu propio móvil activo');
    }
    const updated = await devicesRepository.revoke(device.id);
    await authRepository.revokeByInstallation(device.installationId);
    logger.info({ businessId: owner.businessId, deviceId: device.id }, 'móvil revocado por dueño');
    return toDeviceDto(updated);
  },
};
