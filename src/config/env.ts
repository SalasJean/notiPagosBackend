/* eslint-disable no-process-env */
import { z } from 'zod';

/**
 * Variables de entorno validadas con Zod al arrancar.
 * Si falta algo o es inválido, la app NO arranca (falla rápido y claro).
 */

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(1).max(65535),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  TRUST_PROXY: bool.default(false),

  DATABASE_URL: z.string().startsWith('postgresql://'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET: mínimo 32 caracteres'),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  LOGIN_RATE_LIMIT_WINDOW_MIN: z.coerce.number().int().min(1).default(15),

  LATE_THRESHOLD_SEC: z.coerce.number().int().min(1).default(60),
  OWNER_OFFLINE_THRESHOLD_MIN: z.coerce.number().int().min(1).default(35),
  WATCHDOG_INTERVAL_SEC: z.coerce.number().int().min(5).default(30),
  RAW_TEXT_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),

  PUSH_PROVIDER: z.enum(['mock', 'fcm']).default('mock'),
  PUSH_POLL_INTERVAL_MS: z.coerce.number().int().min(200).default(2000),
  PUSH_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(8),

  ENABLE_DEV_ROUTES: bool.default(false),
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Variables de entorno inválidas:\n${issues}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.ENABLE_DEV_ROUTES) {
    throw new Error('ENABLE_DEV_ROUTES no puede estar activo en producción');
  }
  return parsed.data;
}

export const env = loadEnv();

export const isTest = env.NODE_ENV === 'test';
export const isProd = env.NODE_ENV === 'production';
