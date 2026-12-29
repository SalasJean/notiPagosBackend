import { defineConfig } from 'prisma/config';

// Las variables llegan con `node --env-file=...` (ver scripts db:* en package.json).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // eslint-disable-next-line no-process-env
    url: process.env.DATABASE_URL ?? '',
  },
});
