import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

import { env } from '#src/config/env.ts';
import { Errors } from '#src/shared/errors.ts';

/**
 * Límites de peticiones (store en memoria: válido para 1 instancia).
 * Para escalar a varias instancias, cambiar a un store compartido (Redis).
 */

/** Login: N intentos FALLIDOS por IP + usuario en la ventana. */
export const loginLimiter = rateLimit({
  windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MIN * 60 * 1000,
  limit: env.LOGIN_RATE_LIMIT_MAX,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const body = req.body as { username?: unknown } | undefined;
    const username =
      typeof body?.username === 'string' ? body.username.toLowerCase() : '';
    return `${ipKeyGenerator(req.ip ?? '0.0.0.0')}|${username}`;
  },
  handler: (_req, _res, next) => {
    next(Errors.tooManyRequests('Demasiados intentos de inicio de sesión'));
  },
});

/** Límite general para toda la API (protección básica contra abuso). */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => next(Errors.tooManyRequests()),
});
