import type { Role } from '#src/generated/prisma/enums.ts';

/** Usuario autenticado que el middleware `authenticate` deja en `req.auth`. */
export interface AuthUser {
  id: string;
  businessId: string;
  role: Role;
  installationId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}
