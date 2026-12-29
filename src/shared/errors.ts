/**
 * Error de negocio/HTTP. Todo error que deba llegar al cliente se lanza así;
 * el errorHandler lo convierte en: { error: { code, message, details? } }
 */
export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  public constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  badRequest: (message: string, details?: unknown) =>
    new AppError(400, 'BAD_REQUEST', message, details),
  validation: (details: unknown) =>
    new AppError(422, 'VALIDATION_ERROR', 'Datos inválidos', details),
  unauthorized: (message = 'No autenticado', code = 'UNAUTHORIZED') =>
    new AppError(401, code, message),
  forbidden: (message = 'No tienes permiso para esta acción', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Recurso no encontrado') =>
    new AppError(404, 'NOT_FOUND', message),
  conflict: (message: string, code = 'CONFLICT') =>
    new AppError(409, code, message),
  tooManyRequests: (message = 'Demasiados intentos, espera un momento') =>
    new AppError(429, 'TOO_MANY_REQUESTS', message),
} as const;
