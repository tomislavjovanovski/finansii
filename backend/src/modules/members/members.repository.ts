import type { HouseholdRole } from '@finansii/shared';
import type { PrismaClient } from '../../db';

/** All queries here require `householdId`; there are no unscoped finders for tenant data. */
export class MembersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  listMembers(householdId: string) {
    return this.prisma.householdMember.findMany({
      where: { householdId },
      include: { user: true },
      orderBy: { joinedAt: 'asc' },
    });
  }

  findMember(householdId: string, memberId: string) {
    return this.prisma.householdMember.findFirst({
      where: { id: memberId, householdId },
      include: { user: true },
    });
  }

  listOpenInvitations(householdId: string) {
    return this.prisma.householdInvitation.findMany({
      where: { householdId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
  }

  findInvitation(householdId: string, invitationId: string) {
    return this.prisma.householdInvitation.findFirst({ where: { id: invitationId, householdId } });
  }

  isMemberByEmail(householdId: string, email: string) {
    return this.prisma.householdMember
      .count({ where: { householdId, user: { email } } })
      .then((count) => count > 0);
  }

  countOwnedAccounts(householdId: string, memberId: string) {
    // Includes soft-deleted accounts: the foreign key still references the member.
    return this.prisma.bankAccount.count({ where: { householdId, ownerMemberId: memberId } });
  }

  updateRole(householdId: string, memberId: string, role: HouseholdRole) {
    return this.prisma.householdMember.updateMany({
      where: { id: memberId, householdId },
      data: { role },
    });
  }

  deleteMember(householdId: string, memberId: string) {
    return this.prisma.householdMember.deleteMany({ where: { id: memberId, householdId } });
  }
}
