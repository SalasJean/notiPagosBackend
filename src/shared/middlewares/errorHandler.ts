import type { NextFunction, Request, Response } from 'express';

import { logger } from '#src/config/logger.ts';
import { AppError, Errors } from '#src/shared/errors.ts';

/** 404 para rutas que no existen. */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(Errors.notFound(`Ruta no encontrada: ${req.method} ${req.path}`));
}

/**
 * Manejador central de errores. Formato único de respuesta:
 *   { "error": { "code": "...", "message": "...", "details": [...] } }
 * Express exige 4 argumentos para reconocerlo como error handler.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
  }

  // Errores del body-parser (JSON mal formado / cuerpo muy grande)
  const type = (err as { type?: string } | null)?.type;
  if (type === 'entity.parse.failed') {
    return res
      .status(400)
      .json({ error: { code: 'INVALID_JSON', message: 'JSON inválido' } });
  }
  if (type === 'entity.too.large') {
    return res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Cuerpo demasiado grande' },
    });
  }

  logger.error({ err, path: req.path, method: req.method }, 'Error no controlado');
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' },
  });
}
