import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type TestClient,
  createTestApp,
  firstBankId,
  resetDatabase,
  signUp,
  uniqueEmail,
  type TestApp,
} from './helpers/testApp';

let t: TestApp;
let bankId: string;
beforeAll(async () => {
  t = createTestApp();
  bankId = await firstBankId(t.prisma);
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.prisma));

/** Owner with a household, plus helpers to add members with a chosen role. */
async function householdWith(roles: ('ADMIN' | 'MEMBER' | 'VIEWER')[] = []) {
  const owner = await signUp(t.app, { household: 'Test Household', name: 'Owner' });
  const members: Record<string, Awaited<ReturnType<typeof signUp>>> = {};
  for (const role of roles) {
    const email = uniqueEmail(role.toLowerCase());
    const invited = await owner.client.post('/members/invitations', { email, role });
    expect(invited.status).toBe(201);
    const user = await signUp(t.app, { email, name: role });
    const accepted = await user.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    expect(accepted.status).toBe(200);
    members[role] = {
      ...user,
      householdId: owner.householdId,
      memberId: accepted.body.memberships[0].memberId,
    };
  }
  return { owner, members };
}

const account = (overrides: Record<string, unknown> = {}) => ({
  name: `Account ${Math.random().toString(36).slice(2, 8)}`,
  type: 'CHECKING',
  bankId,
  currency: 'MKD',
  openingBalance: '1500.50',
  ...overrides,
});

describe('households', () => {
  it('creates a household with the caller as OWNER and activates it', async () => {
    const { client } = await signUp(t.app);
    const res = await client.post('/households', { name: 'Petrovski Family' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      role: 'OWNER',
      household: { name: 'Petrovski Family', baseCurrency: 'MKD', isDemo: false },
    });

    const me = await client.get('/auth/me');
    expect(me.body.activeHouseholdId).toBe(res.body.household.id);
    const current = await client.get('/households/current');
    expect(current.body.household.id).toBe(res.body.household.id);
  });

  it('reports NO_ACTIVE_HOUSEHOLD for household endpoints before one exists', async () => {
    const { client } = await signUp(t.app);
    for (const path of ['/households/current', '/members', '/accounts']) {
      const res = await client.get(path);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('NO_ACTIVE_HOUSEHOLD');
    }
  });

  it('validates household input and rejects client-supplied ownership fields', async () => {
    const { client } = await signUp(t.app);
    expect((await client.post('/households', { name: '' })).status).toBe(400);
    expect((await client.post('/households', { name: 'X', baseCurrency: 'XXX' })).status).toBe(400);
    expect((await client.post('/households', { name: 'X', ownerId: 'abc' })).status).toBe(400);
  });

  it('lets only owners and admins rename', async () => {
    const { owner, members } = await householdWith(['ADMIN', 'MEMBER', 'VIEWER']);
    expect((await owner.client.patch('/households/current', { name: 'Renamed' })).status).toBe(200);
    expect(
      (await members['ADMIN']!.client.patch('/households/current', { name: 'By Admin' })).status,
    ).toBe(200);
    expect(
      (await members['MEMBER']!.client.patch('/households/current', { name: 'Nope' })).status,
    ).toBe(403);
    expect(
      (await members['VIEWER']!.client.patch('/households/current', { name: 'Nope' })).status,
    ).toBe(403);
  });

  it('supports several households per user and switching the active one', async () => {
    const { client } = await signUp(t.app, { household: 'First' });
    const second = await client.post('/households', { name: 'Second' });
    expect((await client.get('/households/current')).body.household.name).toBe('Second');

    const me = await client.get('/auth/me');
    const first = (me.body.memberships as { household: { id: string; name: string } }[]).find(
      (m) => m.household.name === 'First',
    );
    const switched = await client.post('/auth/active-household', {
      householdId: first?.household.id,
    });
    expect(switched.status).toBe(200);
    expect((await client.get('/households/current')).body.household.name).toBe('First');
    expect(second.status).toBe(201);
  });
});

describe('members and invitations', () => {
  it('lists members for every role', async () => {
    const { owner, members } = await householdWith(['MEMBER', 'VIEWER']);
    for (const client of [owner.client, members['MEMBER']!.client, members['VIEWER']!.client]) {
      const res = await client.get('/members');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(3);
    }
  });

  it('enforces who may invite whom', async () => {
    const { owner, members } = await householdWith(['ADMIN', 'MEMBER', 'VIEWER']);
    const invite = (client: TestClient, role: string) =>
      client.post('/members/invitations', { email: uniqueEmail('x'), role });

    expect((await invite(owner.client, 'ADMIN')).status).toBe(201);
    expect((await invite(members['ADMIN']!.client, 'MEMBER')).status).toBe(201);
    expect((await invite(members['ADMIN']!.client, 'ADMIN')).status).toBe(403);
    expect((await invite(members['MEMBER']!.client, 'VIEWER')).status).toBe(403);
    expect((await invite(members['VIEWER']!.client, 'VIEWER')).status).toBe(403);
    expect((await invite(owner.client, 'OWNER')).status).toBe(400);
  });

  it('prevents duplicate open invitations and invitations to existing members', async () => {
    const { owner, members } = await householdWith(['MEMBER']);
    const email = uniqueEmail('dup');
    expect(
      (await owner.client.post('/members/invitations', { email, role: 'VIEWER' })).status,
    ).toBe(201);
    const again = await owner.client.post('/members/invitations', { email, role: 'VIEWER' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('INVITATION_EXISTS');

    const existing = await owner.client.post('/members/invitations', {
      email: members['MEMBER']!.email,
      role: 'VIEWER',
    });
    expect(existing.body.code).toBe('ALREADY_MEMBER');
  });

  it('stores only a hash of the invitation token and never lists it again', async () => {
    const { owner } = await householdWith();
    const created = await owner.client.post('/members/invitations', {
      email: uniqueEmail(),
      role: 'MEMBER',
    });
    const stored = await t.prisma.householdInvitation.findFirstOrThrow();
    expect(stored.tokenHash).not.toBe(created.body.inviteToken);
    const listed = await owner.client.get('/members/invitations');
    expect(listed.body.data).toHaveLength(1);
    expect(JSON.stringify(listed.body)).not.toContain(created.body.inviteToken);
  });

  it('rejects acceptance by a different email, an expired or a revoked invitation', async () => {
    const { owner } = await householdWith();
    const email = uniqueEmail('guest');
    const invited = await owner.client.post('/members/invitations', { email, role: 'MEMBER' });

    const stranger = await signUp(t.app);
    const wrong = await stranger.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    expect(wrong.status).toBe(400);

    await t.prisma.householdInvitation.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const guest = await signUp(t.app, { email });
    expect(
      (
        await guest.client.post('/members/invitations/accept', {
          inviteToken: invited.body.inviteToken,
        })
      ).status,
    ).toBe(400);

    const fresh = await owner.client.post('/members/invitations', {
      email: uniqueEmail('rev'),
      role: 'MEMBER',
    });
    expect((await owner.client.delete(`/members/invitations/${fresh.body.id}`)).status).toBe(204);
    const revokedUser = await signUp(t.app, { email: fresh.body.email });
    expect(
      (
        await revokedUser.client.post('/members/invitations/accept', {
          inviteToken: fresh.body.inviteToken,
        })
      ).status,
    ).toBe(400);
  });

  it('changes roles within the allowed hierarchy', async () => {
    const { owner, members } = await householdWith(['ADMIN', 'MEMBER']);
    const admin = members['ADMIN']!;
    const member = members['MEMBER']!;

    expect(
      (await admin.client.patch(`/members/${member.memberId}`, { role: 'VIEWER' })).status,
    ).toBe(200);
    expect(
      (await admin.client.patch(`/members/${member.memberId}`, { role: 'ADMIN' })).status,
    ).toBe(403);
    expect(
      (await admin.client.patch(`/members/${admin.memberId}`, { role: 'MEMBER' })).status,
    ).toBe(403);
    expect(
      (await member.client.patch(`/members/${member.memberId}`, { role: 'ADMIN' })).status,
    ).toBe(403);
    expect(
      (await owner.client.patch(`/members/${admin.memberId}`, { role: 'MEMBER' })).status,
    ).toBe(200);
    expect(
      (await owner.client.patch(`/members/${owner.memberId}`, { role: 'MEMBER' })).status,
    ).toBe(403);
  });

  it('protects the owner: nobody can remove them and they cannot leave', async () => {
    const { owner, members } = await householdWith(['ADMIN']);
    expect((await members['ADMIN']!.client.delete(`/members/${owner.memberId}`)).status).toBe(403);
    const leave = await owner.client.delete(`/members/${owner.memberId}`);
    expect(leave.status).toBe(403);
    expect(leave.body.code).toBe('OWNER_CANNOT_LEAVE');
  });

  it('lets members leave, and removed members lose access immediately', async () => {
    const { owner, members } = await householdWith(['MEMBER', 'VIEWER']);
    expect((await members['VIEWER']!.client.get('/accounts')).status).toBe(200);
    expect((await owner.client.delete(`/members/${members['VIEWER']!.memberId}`)).status).toBe(204);
    expect((await members['VIEWER']!.client.get('/accounts')).status).toBe(409);

    expect(
      (await members['MEMBER']!.client.delete(`/members/${members['MEMBER']!.memberId}`)).status,
    ).toBe(204);
    expect((await members['MEMBER']!.client.get('/members')).status).toBe(409);
  });

  it('refuses to remove a member who still owns accounts', async () => {
    const { owner, members } = await householdWith(['MEMBER']);
    await members['MEMBER']!.client.post('/accounts', account());
    const res = await owner.client.delete(`/members/${members['MEMBER']!.memberId}`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('MEMBER_OWNS_ACCOUNTS');
  });
});

describe('bank accounts', () => {
  it('lists the seeded banks to any authenticated user', async () => {
    const { client } = await signUp(t.app);
    const res = await client.get('/banks');
    expect(res.status).toBe(200);
    expect((res.body.data as { code: string }[]).map((b) => b.code)).toEqual(
      expect.arrayContaining(['NLB_MK', 'STOPANSKA', 'KOMERCIJALNA', 'CASH']),
    );
  });

  it('creates and reads account metadata with exact decimal money', async () => {
    const { owner } = await householdWith();
    const created = await owner.client.post(
      '/accounts',
      account({
        name: 'Main',
        ibanLast4: 'ab12',
        openingBalance: '1500.5',
        openingBalanceDate: '2026-01-31',
      }),
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: 'Main',
      type: 'CHECKING',
      currency: 'MKD',
      ibanLast4: 'AB12',
      openingBalance: { amount: '1500.50', currency: 'MKD' },
      openingBalanceDate: '2026-01-31',
      visibility: 'SHARED',
      isDemo: false,
      ownerName: 'Owner',
    });
    expect(created.body.bank.id).toBe(bankId);

    const fetched = await owner.client.get(`/accounts/${created.body.id}`);
    expect(fetched.body.id).toBe(created.body.id);
    const list = await owner.client.get('/accounts');
    expect(list.body.data).toHaveLength(1);
  });

  it('keeps precision for amounts that floats cannot represent', async () => {
    const { owner } = await householdWith();
    const created = await owner.client.post('/accounts', account({ openingBalance: '0.30' }));
    expect(created.body.openingBalance.amount).toBe('0.30');
    const big = await owner.client.post(
      '/accounts',
      account({ openingBalance: '123456789012345.67' }),
    );
    expect(big.body.openingBalance.amount).toBe('123456789012345.67');
  });

  it('validates input', async () => {
    const { owner } = await householdWith();
    const bad = (overrides: Record<string, unknown>) =>
      owner.client.post('/accounts', account(overrides));
    expect((await bad({ name: '' })).status).toBe(400);
    expect((await bad({ currency: 'XYZ' })).status).toBe(400);
    expect((await bad({ openingBalance: '10.123' })).status).toBe(400);
    expect((await bad({ openingBalance: 'abc' })).status).toBe(400);
    expect((await bad({ type: 'CRYPTO' })).status).toBe(400);
    expect((await bad({ ibanLast4: '12' })).status).toBe(400);
    expect((await bad({ householdId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    const unknownBank = await bad({ bankId: '00000000-0000-4000-8000-000000000000' });
    expect(unknownBank.status).toBe(400);
    expect(unknownBank.body.errors[0].path).toBe('bankId');
  });

  it('enforces unique names per household (case-insensitive) but allows reuse after deletion', async () => {
    const { owner } = await householdWith();
    const first = await owner.client.post('/accounts', account({ name: 'Savings' }));
    const dup = await owner.client.post('/accounts', account({ name: 'savings' }));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('ACCOUNT_NAME_TAKEN');
    expect((await owner.client.delete(`/accounts/${first.body.id}`)).status).toBe(204);
    expect((await owner.client.post('/accounts', account({ name: 'Savings' }))).status).toBe(201);
  });

  it('archives, restores and soft-deletes', async () => {
    const { owner } = await householdWith();
    const created = await owner.client.post('/accounts', account());
    const id = created.body.id as string;

    expect(
      (await owner.client.patch(`/accounts/${id}`, { isArchived: true })).body.isArchived,
    ).toBe(true);
    expect((await owner.client.get('/accounts')).body.data).toHaveLength(0);
    expect((await owner.client.get('/accounts?includeArchived=true')).body.data).toHaveLength(1);
    expect((await owner.client.patch(`/accounts/${id}`, { isArchived: false })).status).toBe(200);

    expect((await owner.client.delete(`/accounts/${id}`)).status).toBe(204);
    expect((await owner.client.get(`/accounts/${id}`)).status).toBe(404);
    expect(await t.prisma.bankAccount.count({ where: { id } })).toBe(1);
  });

  it('applies role rules to account creation and changes', async () => {
    const { owner, members } = await householdWith(['MEMBER', 'VIEWER']);
    expect((await members['VIEWER']!.client.post('/accounts', account())).status).toBe(403);

    const mine = await members['MEMBER']!.client.post('/accounts', account());
    expect(mine.status).toBe(201);
    expect(mine.body.ownerMemberId).toBe(members['MEMBER']!.memberId);

    // viewer can read shared accounts but not change them
    expect((await members['VIEWER']!.client.get(`/accounts/${mine.body.id}`)).status).toBe(200);
    expect(
      (await members['VIEWER']!.client.patch(`/accounts/${mine.body.id}`, { name: 'X' })).status,
    ).toBe(403);
    expect((await members['VIEWER']!.client.delete(`/accounts/${mine.body.id}`)).status).toBe(403);

    // a plain member cannot create accounts for someone else; an owner can (shared only)
    const forOther = (client: TestClient, visibility = 'SHARED') =>
      client.post('/accounts', account({ ownerMemberId: owner.memberId, visibility }));
    expect((await forOther(members['MEMBER']!.client)).status).toBe(403);
    expect((await forOther(owner.client)).status).toBe(201);
    const onBehalf = await owner.client.post(
      '/accounts',
      account({ ownerMemberId: members['MEMBER']!.memberId }),
    );
    expect(onBehalf.status).toBe(201);
    expect(
      (
        await owner.client.post(
          '/accounts',
          account({ ownerMemberId: members['MEMBER']!.memberId, visibility: 'PRIVATE' }),
        )
      ).status,
    ).toBe(400);

    // owner/admin can edit SHARED accounts of others
    expect(
      (await owner.client.patch(`/accounts/${mine.body.id}`, { name: 'Renamed by owner' })).status,
    ).toBe(200);
  });

  it('hides PRIVATE accounts from everyone except their owner', async () => {
    const { owner, members } = await householdWith(['ADMIN', 'MEMBER']);
    const priv = await members['MEMBER']!.client.post(
      '/accounts',
      account({ visibility: 'PRIVATE', name: 'Secret' }),
    );
    expect(priv.status).toBe(201);
    const id = priv.body.id as string;

    for (const client of [owner.client, members['ADMIN']!.client]) {
      expect((await client.get('/accounts')).body.data).toHaveLength(0);
      expect((await client.get(`/accounts/${id}`)).status).toBe(404);
      expect((await client.patch(`/accounts/${id}`, { name: 'x' })).status).toBe(404);
      expect((await client.delete(`/accounts/${id}`)).status).toBe(404);
    }
    expect((await members['MEMBER']!.client.get('/accounts')).body.data).toHaveLength(1);

    // only the owner can change visibility
    expect(
      (await members['MEMBER']!.client.patch(`/accounts/${id}`, { visibility: 'SHARED' })).status,
    ).toBe(200);
    const shared = await owner.client.patch(`/accounts/${id}`, { visibility: 'PRIVATE' });
    expect(shared.status).toBe(403);
  });
});
