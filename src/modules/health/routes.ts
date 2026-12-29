import { Router } from 'express';

import { prisma } from '#src/infra/db/prisma.ts';

export const healthRoutes = Router();

/** Liveness + conexión a la BD. Público (para el monitor/proxy). */
healthRoutes.get('/health', async (_req, res) => {
  let db = 'up';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = 'down';
  }
  res.status(db === 'up' ? 200 : 503).json({
    status: db === 'up' ? 'ok' : 'degraded',
    db,
    uptimeSec: Math.round(process.uptime()),
    time: new Date().toISOString(),
  });
});
