import { pino } from 'pino';

import { env, isProd } from './env.ts';

/**
 * Logger estructurado (JSON). Los datos personales y secretos se ocultan
 * con `redact`, aunque alguien los loguee por error.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  '*.password',
  '*.passwordHash',
  '*.accessToken',
  '*.refreshToken',
  '*.fcmToken',
  '*.payerName',
  '*.rawText',
  '*.token',
  '*.tokens',
];

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  base: { service: 'notipagos-api' },
  ...(isProd || env.LOG_LEVEL === 'silent'
    ? {}
    : {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss' },
        },
      }),
});
