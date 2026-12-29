import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import { env, isTest } from '#src/config/env.ts';
import { logger } from '#src/config/logger.ts';
import { healthRoutes } from '#src/modules/health/routes.ts';
import { errorHandler, notFoundHandler } from '#src/shared/middlewares/errorHandler.ts';
import { apiLimiter } from '#src/shared/middlewares/rateLimit.ts';

import { apiRouter } from './routes.ts';

/** Construye la app Express (sin escuchar puerto: así la usan las pruebas). */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  // Seguridad y límites
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));

  // Log de cada request (sin body ni headers sensibles)
  if (!isTest) {
    app.use(
      pinoHttp({
        logger,
        customLogLevel: (_req, res, err) =>
          err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        serializers: {
          req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url }),
          res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        },
      }),
    );
  }

  app.use(healthRoutes); // GET /health (para el proxy/monitor)
  app.use('/api/v1', isTest ? [] : [apiLimiter], apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
