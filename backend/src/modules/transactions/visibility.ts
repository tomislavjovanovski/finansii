import type { Prisma } from '../../db';
import { visibleAccountsWhere } from '../accounts/visibility';

/** Transactions a member may see: not deleted, in an account that is shared or their own. */
export function visibleTransactionsWhere(
  householdId: string,
  viewerMemberId: string,
): Prisma.TransactionWhereInput {
  return {
    householdId,
    deletedAt: null,
    account: { is: visibleAccountsWhere(householdId, viewerMemberId) },
  };
}
