import type { Prisma } from '../../db';

/**
 * The accounts a member may see: every SHARED account plus their own PRIVATE ones. Used by accounts,
 * transactions, imports and analytics so privacy is decided in exactly one place.
 */
export function visibleAccountsWhere(
  householdId: string,
  viewerMemberId: string,
): Prisma.BankAccountWhereInput {
  return {
    householdId,
    deletedAt: null,
    OR: [{ visibility: 'SHARED' }, { ownerMemberId: viewerMemberId }],
  };
}
