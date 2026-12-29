import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API,
  createTestApp,
  firstBankId,
  resetDatabase,
  signUp,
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

/** Two independent households, each with an owner, a shared account and a private account. */
async function twoHouseholds() {
  const a = await signUp(t.app, { household: 'Household A', name: 'Alice' });
  const b = await signUp(t.app, { household: 'Household B', name: 'Bob' });
  const mk = (name: string, visibility: string) => ({
    name,
    type: 'CHECKING',
    bankId,
    currency: 'MKD',
    visibility,
  });
  const sharedA = await a.client.post('/accounts', mk('A shared', 'SHARED'));
  const privateA = await a.client.post('/accounts', mk('A private', 'PRIVATE'));
  const invitationA = await a.client.post('/members/invitations', {
    email: 'guest-a@example.test',
    role: 'MEMBER',
  });
  return {
    a,
    b,
    sharedA: sharedA.body.id as string,
    privateA: privateA.body.id as string,
    invitationA: invitationA.body,
  };
}

describe('unauthenticated access', () => {
  const endpoints: [string, string][] = [
    ['get', '/auth/me'],
    ['get', '/auth/sessions'],
    ['post', '/auth/password'],
    ['post', '/auth/active-household'],
    ['post', '/households'],
    ['get', '/households/current'],
    ['patch', '/households/current'],
    ['get', '/members'],
    ['get', '/members/invitations'],
    ['post', '/members/invitations'],
    ['post', '/members/invitations/accept'],
    ['delete', '/members/invitations/00000000-0000-4000-8000-000000000000'],
    ['patch', '/members/00000000-0000-4000-8000-000000000000'],
    ['delete', '/members/00000000-0000-4000-8000-000000000000'],
    ['get', '/banks'],
    ['get', '/accounts'],
    ['post', '/accounts'],
    ['get', '/accounts/00000000-0000-4000-8000-000000000000'],
    ['patch', '/accounts/00000000-0000-4000-8000-000000000000'],
    ['delete', '/accounts/00000000-0000-4000-8000-000000000000'],
  ];

  it.each(endpoints)('%s %s requires authentication', async (method, path) => {
    const call = request(t.app) as unknown as Record<string, (url: string) => request.Test>;
    const res = await call[method]!(`${API}${path}`).send({});
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });
});

describe('household isolation', () => {
  it("never shows another household's data in lists", async () => {
    const { a, b } = await twoHouseholds();
    const accounts = await b.client.get('/accounts');
    expect(accounts.body.data).toHaveLength(0);
    const members = await b.client.get('/members');
    expect(members.body.data).toHaveLength(1);
    expect(members.body.data[0].displayName).toBe('Bob');
    expect((await b.client.get('/members/invitations')).body.data).toHaveLength(0);
    expect((await a.client.get('/accounts')).body.data).toHaveLength(2);
  });

  it("returns 404 (not 403) for another household's accounts, for every operation", async () => {
    const { b, sharedA, privateA } = await twoHouseholds();
    for (const id of [sharedA, privateA]) {
      expect((await b.client.get(`/accounts/${id}`)).status).toBe(404);
      expect((await b.client.patch(`/accounts/${id}`, { name: 'hijacked' })).status).toBe(404);
      expect((await b.client.delete(`/accounts/${id}`)).status).toBe(404);
    }
    const untouched = await t.prisma.bankAccount.findUniqueOrThrow({ where: { id: sharedA } });
    expect(untouched.name).toBe('A shared');
    expect(untouched.deletedAt).toBeNull();
  });

  it("returns 404 for another household's members and invitations", async () => {
    const { a, b, invitationA } = await twoHouseholds();
    expect((await b.client.patch(`/members/${a.memberId}`, { role: 'VIEWER' })).status).toBe(404);
    expect((await b.client.delete(`/members/${a.memberId}`)).status).toBe(404);
    expect((await b.client.delete(`/members/invitations/${invitationA.id}`)).status).toBe(404);
    const still = await t.prisma.householdInvitation.findUniqueOrThrow({
      where: { id: invitationA.id as string },
    });
    expect(still.revokedAt).toBeNull();
    expect(await t.prisma.householdMember.count({ where: { id: a.memberId! } })).toBe(1);
  });

  it('ignores household ids supplied by the client', async () => {
    const { a, b } = await twoHouseholds();
    const mk = { name: 'Injected', type: 'CASH', bankId, currency: 'MKD' };
    // strict schemas reject the field outright
    expect((await b.client.post('/accounts', { ...mk, householdId: a.householdId })).status).toBe(
      400,
    );
    expect((await b.client.get(`/accounts?householdId=${a.householdId}`)).status).toBe(400);
    expect(
      (await b.client.get(`/households/current?householdId=${a.householdId}`)).body.household.id,
    ).toBe(b.householdId);
  });

  it('refuses to attach an account to a member of another household', async () => {
    const { a, b } = await twoHouseholds();
    const res = await b.client.post('/accounts', {
      name: 'Cross',
      type: 'CASH',
      bankId,
      currency: 'MKD',
      ownerMemberId: a.memberId,
    });
    expect(res.status).toBe(400);
    expect(await t.prisma.bankAccount.count({ where: { name: 'Cross' } })).toBe(0);
  });

  it('cannot switch into a household the user does not belong to', async () => {
    const { a, b } = await twoHouseholds();
    const res = await b.client.post('/auth/active-household', { householdId: a.householdId });
    expect(res.status).toBe(404);
    expect((await b.client.get('/households/current')).body.household.id).toBe(b.householdId);
  });

  it('cannot accept an invitation addressed to someone else', async () => {
    const { b, invitationA } = await twoHouseholds();
    const res = await b.client.post('/members/invitations/accept', {
      inviteToken: invitationA.inviteToken,
    });
    expect(res.status).toBe(400);
    expect(await t.prisma.householdMember.count({ where: { userId: b.userId } })).toBe(1);
  });

  it('keeps access separate when one user belongs to two households', async () => {
    const { a, b, sharedA } = await twoHouseholds();
    const invited = await a.client.post('/members/invitations', {
      email: 'bob-second@example.test',
      role: 'MEMBER',
    });
    const bob2 = await signUp(t.app, {
      email: 'bob-second@example.test',
      household: 'Bob private',
    });
    expect((await bob2.client.get(`/accounts/${sharedA}`)).status).toBe(404);

    const accepted = await bob2.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    expect(accepted.status).toBe(200);
    expect((await bob2.client.get(`/accounts/${sharedA}`)).status).toBe(200);

    const mine = (accepted.body.memberships as { household: { id: string } }[]).find(
      (m) => m.household.id !== a.householdId,
    );
    await bob2.client.post('/auth/active-household', { householdId: mine?.household.id });
    expect((await bob2.client.get(`/accounts/${sharedA}`)).status).toBe(404);
    expect(b.householdId).not.toBe(a.householdId);
  });

  it('enforces household membership of account owners in the database itself', async () => {
    const { a, b } = await twoHouseholds();
    await expect(
      t.prisma.bankAccount.create({
        data: {
          householdId: b.householdId!,
          ownerMemberId: a.memberId!,
          bankId,
          name: 'Direct insert',
          type: 'CASH',
          currency: 'MKD',
        },
      }),
    ).rejects.toThrow();
  });

  it('writes audit entries scoped to the acting household', async () => {
    const { a, b } = await twoHouseholds();
    const aLogs = await t.prisma.auditLog.findMany({ where: { householdId: a.householdId! } });
    const bLogs = await t.prisma.auditLog.findMany({ where: { householdId: b.householdId! } });
    expect(aLogs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['households.create', 'accounts.created', 'members.invited']),
    );
    expect(bLogs.map((l) => l.action)).not.toContain('members.invited');
    expect(JSON.stringify(aLogs)).not.toMatch(/Household A|A shared|guest-a/);
  });
});
