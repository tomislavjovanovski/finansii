import { describe, expect, it } from 'vitest';
import {
  can,
  canChangeVisibility,
  canManageRole,
  canModifyAccount,
  canViewAccount,
  type Actor,
} from './policy';

const owner: Actor = { memberId: 'm-owner', role: 'OWNER' };
const admin: Actor = { memberId: 'm-admin', role: 'ADMIN' };
const member: Actor = { memberId: 'm-member', role: 'MEMBER' };
const viewer: Actor = { memberId: 'm-viewer', role: 'VIEWER' };

describe('can()', () => {
  it.each([
    ['OWNER', 'household:update', true],
    ['ADMIN', 'household:update', true],
    ['MEMBER', 'household:update', false],
    ['VIEWER', 'household:update', false],
    ['MEMBER', 'members:invite', false],
    ['ADMIN', 'members:manage', true],
    ['MEMBER', 'accounts:create', true],
    ['VIEWER', 'accounts:create', false],
    ['VIEWER', 'accounts:read', true],
    ['VIEWER', 'members:read', true],
  ] as const)('%s / %s → %s', (role, action, expected) => {
    expect(can(role, action)).toBe(expected);
  });
});

describe('canManageRole()', () => {
  it('never allows managing an OWNER', () => {
    for (const actor of ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'] as const) {
      expect(canManageRole(actor, 'OWNER')).toBe(false);
    }
  });

  it('lets owners manage everyone else, admins only members and viewers', () => {
    expect(canManageRole('OWNER', 'ADMIN')).toBe(true);
    expect(canManageRole('ADMIN', 'ADMIN')).toBe(false);
    expect(canManageRole('ADMIN', 'MEMBER')).toBe(true);
    expect(canManageRole('ADMIN', 'VIEWER')).toBe(true);
    expect(canManageRole('MEMBER', 'VIEWER')).toBe(false);
    expect(canManageRole('VIEWER', 'VIEWER')).toBe(false);
  });
});

describe('account visibility and modification', () => {
  const shared = { ownerMemberId: member.memberId, visibility: 'SHARED' } as const;
  const priv = { ownerMemberId: member.memberId, visibility: 'PRIVATE' } as const;

  it('shows SHARED accounts to everyone and PRIVATE ones only to the owner', () => {
    for (const actor of [owner, admin, member, viewer])
      expect(canViewAccount(actor, shared)).toBe(true);
    expect(canViewAccount(member, priv)).toBe(true);
    for (const actor of [owner, admin, viewer]) expect(canViewAccount(actor, priv)).toBe(false);
  });

  it('lets owners/admins edit shared accounts of others but never private ones', () => {
    expect(canModifyAccount(owner, shared)).toBe(true);
    expect(canModifyAccount(admin, shared)).toBe(true);
    expect(canModifyAccount(owner, priv)).toBe(false);
    expect(canModifyAccount(admin, priv)).toBe(false);
  });

  it('blocks viewers and unrelated members from modifying', () => {
    expect(canModifyAccount(viewer, shared)).toBe(false);
    expect(canModifyAccount({ memberId: 'other', role: 'MEMBER' }, shared)).toBe(false);
    expect(canModifyAccount(member, shared)).toBe(true);
  });

  it('allows only the owning non-viewer to change visibility', () => {
    expect(canChangeVisibility(member, shared)).toBe(true);
    expect(canChangeVisibility(owner, shared)).toBe(false);
    expect(canChangeVisibility({ memberId: member.memberId, role: 'VIEWER' }, shared)).toBe(false);
  });
});
