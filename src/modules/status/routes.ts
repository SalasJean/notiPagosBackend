import { Router } from 'express';

import { authenticate } from '#src/shared/middlewares/authenticate.ts';
import { requireApprovedDevice } from '#src/shared/middlewares/requireApprovedDevice.ts';
import { requireRole } from '#src/shared/middlewares/requireRole.ts';

import { statusController } from './controller.ts';

export const statusRoutes = Router();

statusRoutes.use(authenticate, requireApprovedDevice);

statusRoutes.post('/heartbeat', requireRole('OWNER'), statusController.heartbeat);
statusRoutes.get('/status', requireRole('OWNER', 'CASHIER'), statusController.getStatus);
