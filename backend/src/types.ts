import type { HouseholdDto, HouseholdRole } from '@finansii/shared';
import type { Logger } from 'pino';
import type { Config } from './config';
import type { PrismaClient } from './db';

export interface AppContext {
  config: Config;
  prisma: PrismaClient;
  logger: Logger;
}

export interface AuthMembership {
  memberId: string;
  role: HouseholdRole;
  household: HouseholdDto;
}

export interface AuthContext {
  user: { id: string; email: string; displayName: string };
  sessionId: string;
  /** Membership in the session's active household, or null when none is selected / access was lost. */
  membership: AuthMembership | null;
  csrfToken: string;
}

declare global {
  // Express's request augmentation point; this is the documented way to extend it.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
