import type { RequestHandler } from 'express';
import type { Config } from '../config';
import { safeEqual } from '../shared/crypto';
import { ForbiddenError } from '../shared/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defense for cookie sessions:
 * 1. A browser-supplied Origin must be on the allow-list.
 * 2. Authenticated state-changing requests must echo the per-session token in `X-CSRF-Token`.
 * Must run after the session middleware.
 */
export function csrfProtection(config: Pick<Config, 'allowedOrigins'>): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    if (origin !== undefined && !config.allowedOrigins.includes(origin)) {
      throw new ForbiddenError('Request origin is not allowed.', 'CSRF_ORIGIN');
    }
    if (req.auth) {
      const header = req.get('x-csrf-token');
      if (!header || !safeEqual(header, req.auth.csrfToken)) {
        throw new ForbiddenError('Missing or invalid CSRF token.', 'CSRF_TOKEN');
      }
    }
    next();
  };
}
