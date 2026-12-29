import { Router } from 'express';

import { env } from '#src/config/env.ts';
import { authRoutes } from '#src/modules/auth/routes.ts';
import { cashiersRoutes } from '#src/modules/cashiers/routes.ts';
import { devRoutes } from '#src/modules/dev/routes.ts';
import { devicesRoutes } from '#src/modules/devices/routes.ts';
import { healthRoutes } from '#src/modules/health/routes.ts';
import { paymentsRoutes } from '#src/modules/payments/routes.ts';
import { statusRoutes } from '#src/modules/status/routes.ts';

/**
 * Mapa de rutas de la API (/api/v1). Cada módulo es dueño de sus rutas:
 * para agregar uno nuevo (p. ej. Plin), se crea su carpeta y se monta aquí.
 */
export const apiRouter = Router();

apiRouter.use(healthRoutes); //           GET  /health
apiRouter.use('/auth', authRoutes); //    POST /auth/register | /login | /refresh | /logout
apiRouter.use('/cashiers', cashiersRoutes); // CRUD /cashiers (solo OWNER)
apiRouter.use('/devices', devicesRoutes); // GET /me, PUT /fcm-token, GET|POST approve/revoke (OWNER)
apiRouter.use('/payments', paymentsRoutes); // POST|GET /payments, POST /payments/:id/delivered
apiRouter.use(statusRoutes); //           POST /heartbeat, GET /status

if (env.ENABLE_DEV_ROUTES) {
  apiRouter.use('/dev', devRoutes); //    Herramientas de prueba (solo desarrollo)
}
