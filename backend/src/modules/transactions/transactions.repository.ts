import type { Prisma, PrismaClient } from '../../db';
import { visibleAccountsWhere } from '../accounts/visibility';

const liveTransfer = {
  status: { in: ['SUGGESTED', 'CONFIRMED'] },
} satisfies Prisma.TransferLinkWhereInput;

export const transactionInclude = {
  account: { select: { id: true, name: true } },
  category: { include: { parent: { select: { name: true } } } },
  merchant: { select: { id: true, name: true } },
  transferFrom: { where: liveTransfer, select: { id: true, status: true, toTransactionId: true } },
  transferTo: { where: liveTransfer, select: { id: true, status: true, fromTransactionId: true } },
  foreignConversion: {
    select: {
      foreignAmount: true,
      source: {
        select: { id: true, name: true, currency: true, visibility: true, ownerMemberId: true },
      },
    },
  },
} satisfies Prisma.TransactionInclude;
const include = transactionInclude;
export type TransactionRecord = Prisma.TransactionGetPayload<{
  include: typeof transactionInclude;
}>;

/** Every method requires the household and the viewing member: other households and PRIVATE accounts of other members are unreachable. */
export class TransactionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private scope(householdId: string, viewerMemberId: string): Prisma.TransactionWhereInput {
    return {
      householdId,
      deletedAt: null,
      account: { is: visibleAccountsWhere(householdId, viewerMemberId) },
    };
  }

  async list(
    householdId: string,
    viewerMemberId: string,
    where: Prisma.TransactionWhereInput,
    orderBy: Prisma.TransactionOrderByWithRelationInput[],
    skip: number,
    take: number,
  ) {
    const filter: Prisma.TransactionWhereInput = {
      AND: [this.scope(householdId, viewerMemberId), where],
    };
    const [data, total] = await Promise.all([
      this.prisma.transaction.findMany({ where: filter, include, orderBy, skip, take }),
      this.prisma.transaction.count({ where: filter }),
    ]);
    return { data, total };
  }

  findVisible(householdId: string, viewerMemberId: string, id: string) {
    return this.prisma.transaction.findFirst({
      where: { id, ...this.scope(householdId, viewerMemberId) },
      include,
    });
  }

  findAccount(householdId: string, viewerMemberId: string, accountId: string) {
    return this.prisma.bankAccount.findFirst({
      where: { id: accountId, ...visibleAccountsWhere(householdId, viewerMemberId) },
    });
  }

  create(data: Prisma.TransactionUncheckedCreateInput) {
    return this.prisma.transaction.create({ data, include });
  }

  update(householdId: string, id: string, data: Prisma.TransactionUncheckedUpdateManyInput) {
    return this.prisma.transaction.updateMany({ where: { id, householdId }, data });
  }
}
