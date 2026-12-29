import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Config } from '../config';
import { TooManyRequestsError } from '../shared/errors';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function clientKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? '0.0.0.0');
}

function limiter(options: {
  windowMs: number;
  limit: number;
  key: (req: Request) => string;
  skipSuccessfulRequests?: boolean;
}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: options.skipSuccessfulRequests ?? false,
    keyGenerator: options.key,
    handler: (_req, _res, next) => {
      next(new TooManyRequestsError());
    },
  });
}

export interface RateLimiters {
  general: RequestHandler;
  /** Per client IP, on register/login. */
  authIp: RequestHandler;
  /** Per target account, counting failed logins only — slows credential stuffing across IPs. */
  loginAccount: RequestHandler;
  /** Per client IP on file uploads. */
  upload: RequestHandler;
}

export function createRateLimiters(config: Pick<Config, 'rateLimits'>): RateLimiters {
  return {
    upload: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: config.rateLimits.uploadMax,
      key: clientKey,
    }),
    general: limiter({ windowMs: 60 * 1000, limit: config.rateLimits.generalMax, key: clientKey }),
    authIp: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: config.rateLimits.authMax,
      key: clientKey,
    }),
    loginAccount: limiter({
      windowMs: FIFTEEN_MINUTES,
      limit: config.rateLimits.loginFailuresMax,
      skipSuccessfulRequests: true,
      key: (req) => {
        const body: unknown = req.body;
        const email =
          typeof body === 'object' &&
          body !== null &&
          'email' in body &&
          typeof body.email === 'string'
            ? body.email.trim().toLowerCase().slice(0, 254)
            : '';
        return email ? `login:${email}` : clientKey(req);
      },
    }),
  };
}
