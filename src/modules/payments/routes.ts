import { Router } from 'express';

import { authenticate } from '#src/shared/middlewares/authenticate.ts';
import { requireApprovedDevice } from '#src/shared/middlewares/requireApprovedDevice.ts';
import { requireRole } from '#src/shared/middlewares/requireRole.ts';

import { paymentsController } from './controller.ts';

export const paymentsRoutes = Router();

paymentsRoutes.use(authenticate, requireApprovedDevice);

paymentsRoutes.post('/', requireRole('OWNER'), paymentsController.create);
paymentsRoutes.get('/', requireRole('OWNER', 'CASHIER'), paymentsController.list);
paymentsRoutes.post('/:id/delivered', requireRole('CASHIER'), paymentsController.markDelivered);
