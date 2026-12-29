import type { AccountVisibility, HouseholdRole } from '@finansii/shared';

/**
 * Pure authorization rules. No I/O, no framework imports. Every route that touches
 * household data asks this module; there are no ad-hoc role checks elsewhere.
 */

export type HouseholdAction =
  | 'household:read'
  | 'household:update'
  | 'members:read'
  | 'members:invite'
  | 'members:manage'
  | 'accounts:read'
  | 'accounts:create'
  | 'imports:manage'
  | 'transactions:write'
  | 'categorization:manage';

const PERMISSIONS: Record<HouseholdAction, readonly HouseholdRole[]> = {
  'household:read': ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'],
  'household:update': ['OWNER', 'ADMIN'],
  'members:read': ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'],
  'members:invite': ['OWNER', 'ADMIN'],
  'members:manage': ['OWNER', 'ADMIN'],
  'accounts:read': ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'],
  'accounts:create': ['OWNER', 'ADMIN', 'MEMBER'],
  'imports:manage': ['OWNER', 'ADMIN', 'MEMBER'],
  'transactions:write': ['OWNER', 'ADMIN', 'MEMBER'],
  'categorization:manage': ['OWNER', 'ADMIN', 'MEMBER'],
};

export function can(role: HouseholdRole, action: HouseholdAction): boolean {
  return PERMISSIONS[action].includes(role);
}

/**
 * Which target roles an actor may invite, change or remove.
 * - Nobody can change an OWNER (ownership transfer is out of scope for Phase 1).
 * - OWNER manages ADMIN/MEMBER/VIEWER.
 * - ADMIN manages MEMBER/VIEWER only (cannot create or demote admins).
 */
export function canManageRole(actor: HouseholdRole, target: HouseholdRole): boolean {
  if (target === 'OWNER') return false;
  if (actor === 'OWNER') return true;
  if (actor === 'ADMIN') return target === 'MEMBER' || target === 'VIEWER';
  return false;
}

export interface AccountRef {
  ownerMemberId: string;
  visibility: AccountVisibility;
}

export interface Actor {
  memberId: string;
  role: HouseholdRole;
}

/** PRIVATE accounts are visible to their owner only — not even to household owners or admins. */
export function canViewAccount(actor: Actor, account: AccountRef): boolean {
  return account.visibility === 'SHARED' || account.ownerMemberId === actor.memberId;
}

export function canModifyAccount(actor: Actor, account: AccountRef): boolean {
  if (!canViewAccount(actor, account) || actor.role === 'VIEWER') return false;
  if (account.ownerMemberId === actor.memberId) return true;
  return account.visibility === 'SHARED' && (actor.role === 'OWNER' || actor.role === 'ADMIN');
}

/** Only the owning member may switch an account between SHARED and PRIVATE. */
export function canChangeVisibility(actor: Actor, account: AccountRef): boolean {
  return account.ownerMemberId === actor.memberId && actor.role !== 'VIEWER';
}
