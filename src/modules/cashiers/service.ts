import { logger } from '#src/config/logger.ts';
import { Prisma } from '#src/generated/prisma/client.ts';
import { authRepository } from '#src/modules/auth/repository.ts';
import { hashPassword } from '#src/modules/auth/service.ts';
import { devicesRepository } from '#src/modules/devices/repository.ts';
import { Errors } from '#src/shared/errors.ts';

import { cashiersRepository } from './repository.ts';
import type { CreateCashierInput, UpdateCashierInput } from './schema.ts';

export const cashiersService = {
  async create(businessId: string, input: CreateCashierInput) {
    const passwordHash = await hashPassword(input.password);
    try {
      const user = await cashiersRepository.create({
        businessId,
        username: input.username,
        displayName: input.displayName ?? input.username,
        passwordHash,
        isActive: input.isActive,
      });
      logger.info({ businessId, cashierId: user.id }, 'cajero creado por dueño');
      return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        isActive: user.isActive,
        createdAt: user.createdAt.toISOString(),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw Errors.conflict('Ese nombre de usuario ya está en uso', 'USERNAME_TAKEN');
      }
      throw err;
    }
  },

  async list(businessId: string) {
    const rows = await cashiersRepository.listByBusiness(businessId);
    return {
      items: rows.map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        isActive: u.isActive,
        createdAt: u.createdAt.toISOString(),
        devices: u.devices.map((d) => ({
          id: d.id,
          installationId: d.installationId,
          deviceName: d.deviceName,
          status: d.status,
          lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
        })),
      })),
    };
  },

  async update(
    businessId: string,
    ownerId: string,
    cashierId: string,
    input: UpdateCashierInput,
  ) {
    const existing = await cashiersRepository.findInBusiness(businessId, cashierId);
    if (!existing) throw Errors.notFound('Cajero no encontrado');

    const passwordHash = input.password ? await hashPassword(input.password) : undefined;
    let updated;
    try {
      updated = await cashiersRepository.update(existing.id, {
        ...(input.username !== undefined ? { username: input.username } : {}),
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(passwordHash ? { passwordHash } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw Errors.conflict('Ese nombre de usuario ya está en uso', 'USERNAME_TAKEN');
      }
      throw err;
    }

    // Si el dueño habilita al cajero, aprobamos cualquier móvil pendiente que tuviera
    if (input.isActive === true) {
      await devicesRepository.approvePendingForUser(existing.id, ownerId);
    }

    // Si se desactiva o cambia contraseña, cerramos sus sesiones activas
    if (input.isActive === false || passwordHash) {
      await authRepository.revokeAllForUser(existing.id);
    }
    if (input.isActive === false) {
      await devicesRepository.clearAllFcmTokensForUser(existing.id);
    }

    return {
      id: updated.id,
      username: updated.username,
      displayName: updated.displayName,
      isActive: updated.isActive,
      createdAt: updated.createdAt.toISOString(),
    };
  },

  async remove(businessId: string, cashierId: string) {
    const existing = await cashiersRepository.findInBusiness(businessId, cashierId);
    if (!existing) throw Errors.notFound('Cajero no encontrado');
    await cashiersRepository.deleteById(existing.id);
    logger.info({ businessId, cashierId }, 'cajero eliminado por dueño');
  },
};
