import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';

import { env } from '#src/config/env.ts';
import { Errors } from '#src/shared/errors.ts';
import type { AuthUser } from '#src/shared/types.ts';

const secret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const ISSUER = 'notipagos-api';
const AUDIENCE = 'notipagos-app';

/** Token de acceso corto (JWT HS256). Lleva id, businessId, rol e installationId. */
export async function signAccessToken(user: AuthUser): Promise<string> {
  return new SignJWT({
    bid: user.businessId,
    role: user.role,
    ...(user.installationId ? { iid: user.installationId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SEC}s`)
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    const role = payload.role;
    const bid = payload.bid;
    const iid = payload.iid;
    if (
      !payload.sub ||
      typeof bid !== 'string' ||
      (role !== 'OWNER' && role !== 'CASHIER')
    ) {
      throw Errors.unauthorized('Token inválido', 'INVALID_TOKEN');
    }
    return {
      id: payload.sub,
      businessId: bid,
      role,
      installationId: typeof iid === 'string' ? iid : undefined,
    };
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) {
      throw Errors.unauthorized('El token de acceso expiró', 'TOKEN_EXPIRED');
    }
    throw Errors.unauthorized('Token inválido', 'INVALID_TOKEN');
  }
}
