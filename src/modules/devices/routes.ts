import { Router } from 'express';

import { authenticate } from '#src/shared/middlewares/authenticate.ts';
import { requireApprovedDevice } from '#src/shared/middlewares/requireApprovedDevice.ts';
import { requireRole } from '#src/shared/middlewares/requireRole.ts';

import { devicesController } from './controller.ts';

export const devicesRoutes = Router();

devicesRoutes.use(authenticate);

// Un cajero PENDING puede consultar /me para saber si el dueño ya lo aprobó
devicesRoutes.get('/me', devicesController.me);

// Registrar FCM exige que el móvil ya esté aprobado
devicesRoutes.put('/fcm-token', requireApprovedDevice, devicesController.registerFcmToken);

// Gestión de móviles del negocio: solo OWNER
devicesRoutes.get('/', requireRole('OWNER'), requireApprovedDevice, devicesController.list);
devicesRoutes.patch(
  '/:id',
  requireRole('OWNER'),
  requireApprovedDevice,
  devicesController.update,
);
devicesRoutes.post(
  '/:id/approve',
  requireRole('OWNER'),
  requireApprovedDevice,
  devicesController.approve,
);
devicesRoutes.post(
  '/:id/revoke',
  requireRole('OWNER'),
  requireApprovedDevice,
  devicesController.revoke,
);
