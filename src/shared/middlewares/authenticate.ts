import type { NextFunction, Request, Response } from 'express';

import { verifyAccessToken } from '#src/modules/auth/tokens.ts';
import { Errors } from '#src/shared/errors.ts';

/** Exige `Authorization: Bearer <accessToken>` válido y deja `req.auth`. */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw Errors.unauthorized('Falta el token de acceso');
  }
  req.auth = await verifyAccessToken(header.slice('Bearer '.length).trim());
  next();
}
