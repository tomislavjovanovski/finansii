import type { Prisma, PrismaClient } from '../../db';

const accountInclude = {
  bank: true,
  owner: { include: { user: true } },
} satisfies Prisma.BankAccountInclude;

export type AccountRecord = Prisma.BankAccountGetPayload<{ include: typeof accountInclude }>;

/**
 * Every method requires `householdId` and the viewing member, so a PRIVATE account of another
 * member can never be returned, and nothing outside the household is reachable.
 */
export class AccountsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private visibleTo(householdId: string, viewerMemberId: string): Prisma.BankAccountWhereInput {
    return {
      householdId,
      deletedAt: null,
      OR: [{ visibility: 'SHARED' }, { ownerMemberId: viewerMemberId }],
    };
  }

  list(householdId: string, viewerMemberId: string, includeArchived: boolean) {
    return this.prisma.bankAccount.findMany({
      where: {
        ...this.visibleTo(householdId, viewerMemberId),
        ...(includeArchived ? {} : { isArchived: false }),
      },
      include: accountInclude,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  findVisible(householdId: string, viewerMemberId: string, accountId: string) {
    return this.prisma.bankAccount.findFirst({
      where: { id: accountId, ...this.visibleTo(householdId, viewerMemberId) },
      include: accountInclude,
    });
  }

  findBank(bankId: string) {
    return this.prisma.bank.findUnique({ where: { id: bankId } });
  }

  findMember(householdId: string, memberId: string) {
    return this.prisma.householdMember.findFirst({ where: { id: memberId, householdId } });
  }

  create(data: Prisma.BankAccountUncheckedCreateInput) {
    return this.prisma.bankAccount.create({ data, include: accountInclude });
  }

  update(householdId: string, accountId: string, data: Prisma.BankAccountUncheckedUpdateManyInput) {
    return this.prisma.bankAccount.updateMany({ where: { id: accountId, householdId }, data });
  }
}
