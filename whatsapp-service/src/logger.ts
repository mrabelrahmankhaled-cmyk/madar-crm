import pino from 'pino';

/**
 * Singleton structured logger using Pino.
 *
 * In development (`LOG_LEVEL=debug` or `NODE_ENV=development`), output is
 * piped through `pino-pretty` for human-readable logs with color.
 * In production, raw JSON lines are emitted for log aggregators.
 *
 * Usage:
 *   import { logger } from './logger.js';
 *   const log = logger.child({ module: 'SessionManager' });
 *   log.info({ phoneAccountId }, 'Session started');
 */

const isDev = process.env.NODE_ENV !== 'production';

export const logger = pino(
  {
    level: process.env.LOG_LEVEL ?? 'info',
    // Redact sensitive fields from all log lines
    redact: {
      paths: [
        'creds',
        'keys',
        'access_token',
        'SUPABASE_SERVICE_ROLE_KEY',
        '*.password',
      ],
      censor: '[REDACTED]',
    },
  },
  isDev
    ? pino.transport({
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:HH:MM:ss',
          ignore: 'pid,hostname',
          messageFormat: '[{module}] {msg}',
        },
      })
    : undefined,
);
