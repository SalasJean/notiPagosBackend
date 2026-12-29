import type { NextFunction, Request, Response } from 'express';

import type { Role } from '#src/generated/prisma/enums.ts';
import { Errors } from '#src/shared/errors.ts';

/** Autorización por rol. Usar siempre después de `authenticate`. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) throw Errors.unauthorized();
    if (!roles.includes(req.auth.role)) {
      throw Errors.forbidden(`Solo permitido para: ${roles.join(', ')}`);
    }
    next();
  };
}
