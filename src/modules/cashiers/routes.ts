import { Router } from 'express';

import { authenticate } from '#src/shared/middlewares/authenticate.ts';
import { requireApprovedDevice } from '#src/shared/middlewares/requireApprovedDevice.ts';
import { requireRole } from '#src/shared/middlewares/requireRole.ts';

import { cashiersController } from './controller.ts';

/** Gestión de cajeros: EXCLUSIVO del dueño (OWNER) dentro de su negocio. */
export const cashiersRoutes = Router();

cashiersRoutes.use(authenticate, requireRole('OWNER'), requireApprovedDevice);

cashiersRoutes.post('/', cashiersController.create);
cashiersRoutes.get('/', cashiersController.list);
cashiersRoutes.patch('/:id', cashiersController.update);
cashiersRoutes.delete('/:id', cashiersController.remove);
