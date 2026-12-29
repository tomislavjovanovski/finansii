import type {
  CreatedInvitationDto,
  InvitationDto,
  InviteMemberInput,
  MemberDto,
  UpdateMemberInput,
} from '@finansii/shared';
import { Prisma } from '../../db';
import { generateToken, sha256Hex } from '../../shared/crypto';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can, canManageRole } from '../households/policy';
import { MembersRepository } from './members.repository';

const INVITATION_TTL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

export class MembersService {
  private readonly repo: MembersRepository;

  constructor(private readonly ctx: AppContext) {
    this.repo = new MembersRepository(ctx.prisma);
  }

  private audit(
    caller: Caller,
    action: string,
    entityType: string,
    entityId: string,
    metadata?: Prisma.InputJsonObject,
  ) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType,
      entityId,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  async list(caller: Caller): Promise<MemberDto[]> {
    if (!can(caller.membership.role, 'members:read')) throw new ForbiddenError();
    const members = await this.repo.listMembers(caller.membership.household.id);
    return members.map((member) => ({
      id: member.id,
      userId: member.userId,
      email: member.user.email,
      displayName: member.user.displayName,
      role: member.role,
      joinedAt: member.joinedAt.toISOString(),
    }));
  }

  async listInvitations(caller: Caller): Promise<InvitationDto[]> {
    if (!can(caller.membership.role, 'members:invite')) throw new ForbiddenError();
    const invitations = await this.repo.listOpenInvitations(caller.membership.household.id);
    return invitations.map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt.toISOString(),
      createdAt: invitation.createdAt.toISOString(),
    }));
  }

  async invite(caller: Caller, input: InviteMemberInput): Promise<CreatedInvitationDto> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'members:invite') || !canManageRole(role, input.role))
      throw new ForbiddenError();
    if (await this.repo.isMemberByEmail(household.id, input.email)) {
      throw new ConflictError(
        'ALREADY_MEMBER',
        'This person is already a member of the household.',
      );
    }

    const inviteToken = generateToken();
    try {
      const invitation = await this.ctx.prisma.householdInvitation.create({
        data: {
          householdId: household.id,
          email: input.email,
          role: input.role,
          tokenHash: sha256Hex(inviteToken),
          invitedByMemberId: memberId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * DAY_MS),
        },
      });
      await this.audit(caller, 'members.invited', 'HouseholdInvitation', invitation.id, {
        role: input.role,
      });
      return {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
        createdAt: invitation.createdAt.toISOString(),
        inviteToken,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictError(
          'INVITATION_EXISTS',
          'An open invitation for this email already exists. Revoke it first.',
        );
      }
      throw error;
    }
  }

  async revokeInvitation(caller: Caller, invitationId: string): Promise<void> {
    if (!can(caller.membership.role, 'members:invite')) throw new ForbiddenError();
    const invitation = await this.repo.findInvitation(caller.membership.household.id, invitationId);
    if (!invitation || invitation.acceptedAt || invitation.revokedAt) throw new NotFoundError();
    // Revoking an ADMIN invitation requires the same authority as issuing it.
    if (!canManageRole(caller.membership.role, invitation.role)) throw new ForbiddenError();
    await this.ctx.prisma.householdInvitation.update({
      where: { id: invitation.id },
      data: { revokedAt: new Date() },
    });
    await this.audit(caller, 'members.invitation_revoked', 'HouseholdInvitation', invitation.id);
  }

  /** An already-registered user accepts an invitation addressed to their email. */
  async acceptInvitation(
    userId: string,
    userEmail: string,
    sessionId: string,
    token: string,
    ip: string | undefined,
  ): Promise<string> {
    const invitation = await this.ctx.prisma.householdInvitation.findUnique({
      where: { tokenHash: sha256Hex(token) },
    });
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt.getTime() <= Date.now() ||
      invitation.email !== userEmail
    ) {
      throw new AppError(
        400,
        'INVALID_INVITATION',
        'Invalid invitation',
        'The invitation is invalid, expired, or was issued to a different email address.',
      );
    }

    try {
      await this.ctx.prisma.$transaction(async (tx) => {
        const member = await tx.householdMember.create({
          data: { householdId: invitation.householdId, userId, role: invitation.role },
        });
        await tx.householdInvitation.update({
          where: { id: invitation.id },
          data: { acceptedAt: new Date(), acceptedByUserId: userId },
        });
        await tx.session.update({
          where: { id: sessionId },
          data: { activeHouseholdId: invitation.householdId },
        });
        await writeAudit(tx, this.ctx.config.sessionSecret, {
          action: 'members.invitation_accepted',
          entityType: 'HouseholdMember',
          entityId: member.id,
          householdId: invitation.householdId,
          actorUserId: userId,
          metadata: { role: invitation.role },
          ip,
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictError('ALREADY_MEMBER', 'You are already a member of this household.');
      }
      throw error;
    }
    return invitation.householdId;
  }

  async changeRole(caller: Caller, memberId: string, input: UpdateMemberInput): Promise<MemberDto> {
    const { role, household } = caller.membership;
    if (!can(role, 'members:manage')) throw new ForbiddenError();
    const target = await this.repo.findMember(household.id, memberId);
    if (!target) throw new NotFoundError();
    if (!canManageRole(role, target.role) || !canManageRole(role, input.role))
      throw new ForbiddenError();

    await this.repo.updateRole(household.id, target.id, input.role);
    await this.audit(caller, 'members.role_changed', 'HouseholdMember', target.id, {
      from: target.role,
      to: input.role,
    });
    return {
      id: target.id,
      userId: target.userId,
      email: target.user.email,
      displayName: target.user.displayName,
      role: input.role,
      joinedAt: target.joinedAt.toISOString(),
    };
  }

  async remove(caller: Caller, memberId: string): Promise<void> {
    const { role, household, memberId: ownMemberId } = caller.membership;
    const target = await this.repo.findMember(household.id, memberId);
    if (!target) throw new NotFoundError();

    if (target.id === ownMemberId) {
      // Leaving: any member except the OWNER.
      if (target.role === 'OWNER') {
        throw new ForbiddenError(
          'The household owner cannot leave the household.',
          'OWNER_CANNOT_LEAVE',
        );
      }
    } else if (!can(role, 'members:manage') || !canManageRole(role, target.role)) {
      throw new ForbiddenError();
    }

    if ((await this.repo.countOwnedAccounts(household.id, target.id)) > 0) {
      throw new ConflictError(
        'MEMBER_OWNS_ACCOUNTS',
        'This member still owns bank accounts. Archive or reassign them first.',
      );
    }

    await this.repo.deleteMember(household.id, target.id);
    await this.audit(caller, 'members.removed', 'HouseholdMember', target.id, {
      role: target.role,
    });
  }
}
