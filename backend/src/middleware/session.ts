import type { Request, RequestHandler } from 'express';
import type { Config } from '../config';
import { csrfTokenFor, sha256Hex } from '../shared/crypto';
import { ConflictError, UnauthenticatedError } from '../shared/errors';
import type { AppContext, AuthContext, AuthMembership } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/** `__Host-` prefix pins the cookie to the exact host over HTTPS (no Domain, Path=/, Secure). */
export function sessionCookieName(config: Pick<Config, 'cookieSecure'>): string {
  return config.cookieSecure ? '__Host-finansii_sid' : 'finansii_sid';
}

export function sessionCookieOptions(config: Config) {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: config.sessionAbsoluteDays * DAY_MS,
  };
}

/** Resolves the session cookie into `req.auth`. Never rejects; use `requireAuth` for that. */
export function sessionMiddleware({ config, prisma }: AppContext): RequestHandler {
  const cookieName = sessionCookieName(config);
  const idleMs = config.sessionIdleDays * DAY_MS;

  return async (req, _res, next) => {
    const token = (req.cookies as Record<string, unknown> | undefined)?.[cookieName];
    if (typeof token !== 'string' || token.length === 0 || token.length > 200) {
      next();
      return;
    }

    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: true },
    });
    const now = Date.now();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      session.lastSeenAt.getTime() + idleMs <= now ||
      !session.user.isActive
    ) {
      next();
      return;
    }

    let membership = null;
    if (session.activeHouseholdId) {
      // Membership is re-checked on every request so removed members lose access immediately.
      const member = await prisma.householdMember.findFirst({
        where: {
          userId: session.userId,
          householdId: session.activeHouseholdId,
          household: { deletedAt: null },
        },
        include: { household: true },
      });
      if (member) {
        membership = {
          memberId: member.id,
          role: member.role,
          household: {
            id: member.household.id,
            name: member.household.name,
            baseCurrency: member.household.baseCurrency as 'MKD',
            isDemo: member.household.isDemo,
          },
        };
      }
    }

    if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(now) },
      });
    }

    req.auth = {
      user: {
        id: session.user.id,
        email: session.user.email,
        displayName: session.user.displayName,
      },
      sessionId: session.id,
      membership,
      csrfToken: csrfTokenFor(config.sessionSecret, session.id),
    };
    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new UnauthenticatedError();
  next();
};

/** For handlers behind `requireAuth`. */
export function authOf(req: Request): AuthContext {
  if (!req.auth) throw new UnauthenticatedError();
  return req.auth;
}

/** For handlers behind `requireHousehold`: the caller's identity and membership in the active household. */
export function householdOf(req: Request): { auth: AuthContext; membership: AuthMembership } {
  const auth = authOf(req);
  if (!auth.membership) {
    throw new ConflictError('NO_ACTIVE_HOUSEHOLD', 'Create or select a household first.');
  }
  return { auth, membership: auth.membership };
}

/** Requires an authenticated user with an active household. Household id always comes from the session. */
export const requireHousehold: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new UnauthenticatedError();
  if (!req.auth.membership) {
    throw new ConflictError('NO_ACTIVE_HOUSEHOLD', 'Create or select a household first.');
  }
  next();
};
