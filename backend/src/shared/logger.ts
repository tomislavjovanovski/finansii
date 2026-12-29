import { pino, type Logger } from 'pino';
import type { Config } from '../config';

/** Paths removed from every log line. Financial values must never be logged in the first place. */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.inviteToken',
  '*.csrfToken',
  '*.openingBalance',
  '*.ibanLast4',
];

export function createLogger(config: Pick<Config, 'logLevel' | 'nodeEnv'>): Logger {
  return pino({
    level: config.nodeEnv === 'test' ? 'silent' : config.logLevel,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  });
}
