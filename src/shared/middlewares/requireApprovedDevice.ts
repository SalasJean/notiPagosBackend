import type { NextFunction, Request, Response } from 'express';

import { devicesRepository } from '#src/modules/devices/repository.ts';
import { Errors } from '#src/shared/errors.ts';

/**
 * Exige que el dispositivo del usuario esté APROBADO por el dueño del negocio.
 * - CASHIER siempre necesita `installationId` aprobado (si no -> 403).
 * - OWNER con `installationId` también valida que su dispositivo no haya sido revocado.
 */
export async function requireApprovedDevice(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const auth = req.auth;
  if (!auth) throw Errors.unauthorized();

  if (!auth.installationId) {
    if (auth.role === 'CASHIER') {
      throw Errors.forbidden(
        'Debes iniciar sesión desde un móvil identificado para continuar',
        'DEVICE_REQUIRED',
      );
    }
    return next();
  }

  const device = await devicesRepository.findByInstallation(auth.installationId);
  if (!device || device.businessId !== auth.businessId) {
    throw Errors.forbidden(
      'Este móvil aún no está autorizado por el dueño',
      'DEVICE_NOT_AUTHORIZED',
    );
  }
  if (device.status === 'REVOKED') {
    throw Errors.forbidden(
      'Este móvil fue revocado por el dueño del negocio',
      'DEVICE_REVOKED',
    );
  }
  if (device.status !== 'APPROVED') {
    throw Errors.forbidden(
      'Este móvil está pendiente de aprobación por el dueño',
      'DEVICE_NOT_AUTHORIZED',
    );
  }

  next();
}
