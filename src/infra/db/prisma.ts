import { PrismaPg } from '@prisma/adapter-pg';

import { env } from '#src/config/env.ts';
import { PrismaClient } from '#src/generated/prisma/client.ts';

/**
 * Única instancia de Prisma para todo el proceso (pool de conexiones `pg`).
 */
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL, max: 10 });

export const prisma = new PrismaClient({ adapter });

export type Db = typeof prisma;
