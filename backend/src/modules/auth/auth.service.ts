import type {
  ChangePasswordInput,
  Currency,
  LoginInput,
  MeDto,
  RegisterInput,
  SessionDto,
} from '@finansii/shared';
import { Prisma } from '../../db';
import { csrfTokenFor, generateToken, sha256Hex } from '../../shared/crypto';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../../shared/errors';
import type { AppContext } from '../../types';
import { writeAudit } from '../audit/audit';
import {
  burnVerification,
  hashPassword,
  passwordPolicyViolation,
  verifyPassword,
} from './password';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AuthResult {
  token: string;
  me: MeDto;
}

type Db = AppContext['prisma'] | Prisma.TransactionClient;

export class AuthService {
  constructor(private readonly ctx: AppContext) {}

  private get secret(): string {
    return this.ctx.config.sessionSecret;
  }

  async register(input: RegisterInput, ip: string | undefined): Promise<AuthResult> {
    const violation = passwordPolicyViolation(input.password, input);
    if (violation) throw new ValidationError([{ path: 'password', message: violation }]);

    const passwordHash = await hashPassword(input.password);

    try {
      return await this.ctx.prisma.$transaction(async (tx) => {
        let invitation = null;
        if (input.inviteToken) {
          invitation = await tx.householdInvitation.findUnique({
            where: { tokenHash: sha256Hex(input.inviteToken) },
          });
          if (!this.isUsableInvitation(invitation, input.email)) {
            throw new AppError(
              400,
              'INVALID_INVITATION',
              'Invalid invitation',
              'The invitation is invalid, expired, or was issued to a different email address.',
            );
          }
        } else if (this.ctx.config.registrationMode === 'invite') {
          if ((await tx.user.count()) > 0) {
            throw new ForbiddenError('Registration is by invitation only.', 'REGISTRATION_CLOSED');
          }
        }

        const user = await tx.user.create({
          data: {
            email: input.email,
            passwordHash,
            displayName: input.displayName,
            lastLoginAt: new Date(),
          },
        });
        await writeAudit(tx, this.secret, {
          action: 'auth.register',
          entityType: 'User',
          entityId: user.id,
          actorUserId: user.id,
          ip,
        });

        let activeHouseholdId: string | null = null;
        if (invitation) {
          const member = await tx.householdMember.create({
            data: { householdId: invitation.householdId, userId: user.id, role: invitation.role },
          });
          await tx.householdInvitation.update({
            where: { id: invitation.id },
            data: { acceptedAt: new Date(), acceptedByUserId: user.id },
          });
          await writeAudit(tx, this.secret, {
            action: 'members.invitation_accepted',
            entityType: 'HouseholdMember',
            entityId: member.id,
            householdId: invitation.householdId,
            actorUserId: user.id,
            metadata: { role: invitation.role },
            ip,
          });
          activeHouseholdId = invitation.householdId;
        }

        const { token, sessionId } = await this.createSession(tx, user.id, activeHouseholdId);
        return { token, me: await this.buildMe(tx, user.id, sessionId, activeHouseholdId) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictError('EMAIL_IN_USE', 'An account with this email already exists.');
      }
      throw error;
    }
  }

  async login(input: LoginInput, ip: string | undefined): Promise<AuthResult> {
    const user = await this.ctx.prisma.user.findUnique({ where: { email: input.email } });
    const valid = user ? await verifyPassword(user.passwordHash, input.password) : false;
    if (!user) await burnVerification(input.password);

    if (!user || !valid || !user.isActive) {
      await writeAudit(this.ctx.prisma, this.secret, {
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user?.id,
        actorUserId: user?.id,
        ip,
      });
      throw new UnauthenticatedError('Invalid email or password.');
    }

    const firstMembership = await this.ctx.prisma.householdMember.findFirst({
      where: { userId: user.id, household: { deletedAt: null } },
      orderBy: { joinedAt: 'asc' },
    });
    const activeHouseholdId = firstMembership?.householdId ?? null;

    return this.ctx.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      const { token, sessionId } = await this.createSession(tx, user.id, activeHouseholdId);
      await writeAudit(tx, this.secret, {
        action: 'auth.login',
        entityType: 'User',
        entityId: user.id,
        actorUserId: user.id,
        householdId: activeHouseholdId,
        ip,
      });
      return { token, me: await this.buildMe(tx, user.id, sessionId, activeHouseholdId) };
    });
  }

  async logout(userId: string, sessionId: string, ip: string | undefined): Promise<void> {
    await this.revokeSessions({ id: sessionId, userId });
    await writeAudit(this.ctx.prisma, this.secret, {
      action: 'auth.logout',
      entityType: 'Session',
      entityId: sessionId,
      actorUserId: userId,
      ip,
    });
  }

  async me(userId: string, sessionId: string, activeHouseholdId: string | null): Promise<MeDto> {
    return this.buildMe(this.ctx.prisma, userId, sessionId, activeHouseholdId);
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    input: ChangePasswordInput,
    ip: string | undefined,
  ): Promise<void> {
    const user = await this.ctx.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new ValidationError([
        { path: 'currentPassword', message: 'Current password is incorrect.' },
      ]);
    }
    const violation = passwordPolicyViolation(input.newPassword, user);
    if (violation) throw new ValidationError([{ path: 'newPassword', message: violation }]);

    const passwordHash = await hashPassword(input.newPassword);
    await this.ctx.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      // A password change signs out every other device.
      await tx.session.updateMany({
        where: { userId, id: { not: currentSessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(tx, this.secret, {
        action: 'auth.password_changed',
        entityType: 'User',
        entityId: userId,
        actorUserId: userId,
        ip,
      });
    });
  }

  async listSessions(userId: string, currentSessionId: string): Promise<SessionDto[]> {
    const sessions = await this.ctx.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
    });
    return sessions.map((session) => ({
      id: session.id,
      createdAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      current: session.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string, ip: string | undefined): Promise<void> {
    const count = await this.revokeSessions({ id: sessionId, userId });
    if (count === 0) throw new NotFoundError();
    await writeAudit(this.ctx.prisma, this.secret, {
      action: 'auth.session_revoked',
      entityType: 'Session',
      entityId: sessionId,
      actorUserId: userId,
      ip,
    });
  }

  async setActiveHousehold(userId: string, sessionId: string, householdId: string): Promise<void> {
    const membership = await this.ctx.prisma.householdMember.findFirst({
      where: { userId, householdId, household: { deletedAt: null } },
    });
    // Same answer for "does not exist" and "not yours".
    if (!membership) throw new NotFoundError('Household not found.');
    await this.ctx.prisma.session.update({
      where: { id: sessionId },
      data: { activeHouseholdId: householdId },
    });
  }

  private isUsableInvitation(
    invitation: {
      email: string;
      acceptedAt: Date | null;
      revokedAt: Date | null;
      expiresAt: Date;
    } | null,
    email: string,
  ): invitation is NonNullable<typeof invitation> {
    return (
      invitation !== null &&
      invitation.acceptedAt === null &&
      invitation.revokedAt === null &&
      invitation.expiresAt.getTime() > Date.now() &&
      invitation.email === email
    );
  }

  private async revokeSessions(where: { id: string; userId: string }): Promise<number> {
    const result = await this.ctx.prisma.session.updateMany({
      where: { ...where, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }

  private async createSession(
    db: Db,
    userId: string,
    activeHouseholdId: string | null,
  ): Promise<{ token: string; sessionId: string }> {
    const token = generateToken();
    const session = await db.session.create({
      data: {
        userId,
        tokenHash: sha256Hex(token),
        activeHouseholdId,
        expiresAt: new Date(Date.now() + this.ctx.config.sessionAbsoluteDays * DAY_MS),
      },
    });
    return { token, sessionId: session.id };
  }

  private async buildMe(
    db: Db,
    userId: string,
    sessionId: string,
    activeHouseholdId: string | null,
  ): Promise<MeDto> {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const memberships = await db.householdMember.findMany({
      where: { userId, household: { deletedAt: null } },
      include: { household: true },
      orderBy: { joinedAt: 'asc' },
    });
    return {
      user: { id: user.id, email: user.email, displayName: user.displayName },
      memberships: memberships.map((member) => ({
        memberId: member.id,
        role: member.role,
        household: {
          id: member.household.id,
          name: member.household.name,
          baseCurrency: member.household.baseCurrency as Currency,
          isDemo: member.household.isDemo,
        },
      })),
      activeHouseholdId:
        activeHouseholdId && memberships.some((m) => m.householdId === activeHouseholdId)
          ? activeHouseholdId
          : null,
      csrfToken: csrfTokenFor(this.secret, sessionId),
    };
  }
}
