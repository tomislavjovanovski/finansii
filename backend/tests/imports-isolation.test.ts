import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csv, statementRows, type Cell } from './helpers/fixtures';
import { createTestApp, firstBankId, resetDatabase, signUp, type TestApp } from './helpers/testApp';

/** Household isolation for the import endpoints: nothing about another household or a private account may leak. */

let t: TestApp;
let bankId: string;
beforeAll(async () => {
  t = createTestApp();
  bankId = await firstBankId(t.prisma);
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.prisma));

const row = (date: string, description: string, amount: string): Cell[] => [
  date,
  description,
  amount,
  'MKD',
  '',
];
const file = (rows: Cell[][]) => csv(statementRows(rows));

async function twoHouseholds() {
  const a = await signUp(t.app, { household: 'Household A', name: 'Alice' });
  const b = await signUp(t.app, { household: 'Household B', name: 'Bob' });
  const accountA = (
    await a.client.post('/accounts', {
      name: 'A account',
      type: 'CHECKING',
      bankId,
      currency: 'MKD',
    })
  ).body.id as string;
  const accountB = (
    await b.client.post('/accounts', {
      name: 'B account',
      type: 'CHECKING',
      bankId,
      currency: 'MKD',
    })
  ).body.id as string;
  const batchA = (
    await a.client.upload(
      accountA,
      'a.csv',
      file([row('10.01.2026', 'SECRET A', '-100,00'), row('11.01.2026', 'DUP', '-5,00')]),
    )
  ).body;
  return { a, b, accountA, accountB, batchA };
}

describe('imports: household isolation', () => {
  it('hides batches, rows and history from other households', async () => {
    const { b, batchA } = await twoHouseholds();
    expect((await b.client.get('/imports')).body.total).toBe(0);
    expect((await b.client.get(`/imports/${batchA.id}`)).status).toBe(404);
    expect((await b.client.get(`/imports/${batchA.id}/rows`)).status).toBe(404);
  });

  it("rejects every write on another household's batch with 404 and changes nothing", async () => {
    const { a, b, batchA } = await twoHouseholds();
    const rows = (await a.client.get(`/imports/${batchA.id}/rows`)).body.data;
    expect(
      (
        await b.client.patch(`/imports/${batchA.id}/mapping`, {
          date: 0,
          description: 1,
          amount: 2,
        })
      ).status,
    ).toBe(404);
    expect(
      (await b.client.patch(`/imports/${batchA.id}/rows/${rows[0].id}`, { resolution: 'SKIP' }))
        .status,
    ).toBe(404);
    expect((await b.client.post(`/imports/${batchA.id}/commit`, {})).status).toBe(404);
    expect((await b.client.delete(`/imports/${batchA.id}`)).status).toBe(404);
    const still = await t.prisma.importBatch.findUniqueOrThrow({ where: { id: batchA.id } });
    expect(still.status).toBe('PREVIEW');
    expect(await t.prisma.transaction.count()).toBe(0);
  });

  it("refuses to upload into another household's account", async () => {
    const { b, accountA } = await twoHouseholds();
    const res = await b.client.upload(accountA, 'x.csv', file([row('10.01.2026', 'X', '-1,00')]));
    expect(res.status).toBe(404);
    expect(await t.prisma.importBatch.count({ where: { accountId: accountA } })).toBe(1);
  });

  it('does not let an upload smuggle in another household id', async () => {
    const { a, b, accountB } = await twoHouseholds();
    const res = await b.client.upload(accountB, 'x.csv', file([row('10.01.2026', 'X', '-1,00')]), {
      householdId: a.householdId!,
    });
    expect(res.status).toBe(400);
  });

  it("keeps imports into one household from touching another household's duplicate detection", async () => {
    const { a, b, accountB } = await twoHouseholds();
    // Household B imports the very same rows: nothing is treated as a duplicate of A's data.
    const preview = (
      await b.client.upload(
        accountB,
        'same.csv',
        file([row('10.01.2026', 'SECRET A', '-100,00'), row('11.01.2026', 'DUP', '-5,00')]),
      )
    ).body;
    expect(preview).toMatchObject({
      rowsDuplicate: 0,
      rowsNeedsReview: 0,
      fileAlreadyImported: false,
    });
    await b.client.post(`/imports/${preview.id}/commit`, {});
    expect(await t.prisma.transaction.count({ where: { householdId: b.householdId! } })).toBe(2);
    expect(await t.prisma.transaction.count({ where: { householdId: a.householdId! } })).toBe(0);
  });

  it('hides imports into PRIVATE accounts from other members, including owners and admins', async () => {
    const owner = await signUp(t.app, { household: 'Family', name: 'Owner' });
    const invited = await owner.client.post('/members/invitations', {
      email: 'member@example.test',
      role: 'MEMBER',
    });
    const member = await signUp(t.app, { email: 'member@example.test', name: 'Member' });
    await member.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });

    const priv = (
      await member.client.post('/accounts', {
        name: 'Private',
        type: 'CHECKING',
        bankId,
        currency: 'MKD',
        visibility: 'PRIVATE',
      })
    ).body.id as string;
    const batch = (
      await member.client.upload(priv, 'p.csv', file([row('10.01.2026', 'PRIVATE ROW', '-100,00')]))
    ).body;
    expect(batch.rowsValid).toBe(1);
    await member.client.post(`/imports/${batch.id}/commit`, {});

    expect((await member.client.get('/imports')).body.total).toBe(1);
    expect((await owner.client.get('/imports')).body.total).toBe(0);
    expect((await owner.client.get(`/imports/${batch.id}`)).status).toBe(404);
    expect((await owner.client.get(`/imports/${batch.id}/rows`)).status).toBe(404);
    expect(
      (await owner.client.upload(priv, 'x.csv', file([row('10.01.2026', 'X', '-1,00')]))).status,
    ).toBe(404);
    expect((await owner.client.get('/transactions')).body.total).toBe(0);
  });

  it('lets a member import only into accounts they may modify', async () => {
    const owner = await signUp(t.app, { household: 'Family', name: 'Owner' });
    const shared = (
      await owner.client.post('/accounts', {
        name: 'Shared',
        type: 'CHECKING',
        bankId,
        currency: 'MKD',
      })
    ).body.id as string;
    const invited = await owner.client.post('/members/invitations', {
      email: 'member@example.test',
      role: 'MEMBER',
    });
    const member = await signUp(t.app, { email: 'member@example.test', name: 'Member' });
    await member.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });

    const res = await member.client.upload(
      shared,
      'x.csv',
      file([row('10.01.2026', 'X', '-1,00')]),
    );
    expect(res.status).toBe(403);
    const preview = (
      await owner.client.upload(shared, 'y.csv', file([row('10.01.2026', 'Y', '-1,00')]))
    ).body;
    // the member can see the shared batch but cannot confirm, change or cancel it
    expect((await member.client.get(`/imports/${preview.id}`)).status).toBe(200);
    expect((await member.client.post(`/imports/${preview.id}/commit`, {})).status).toBe(403);
    expect((await member.client.delete(`/imports/${preview.id}`)).status).toBe(403);
  });

  it('requires authentication for every import endpoint', async () => {
    const { batchA } = await twoHouseholds();
    const { default: request } = await import('supertest');
    for (const [method, path] of [
      ['get', '/imports'],
      ['get', '/imports/formats'],
      ['post', '/imports'],
      ['get', `/imports/${batchA.id}`],
      ['get', `/imports/${batchA.id}/rows`],
      ['patch', `/imports/${batchA.id}/mapping`],
      ['patch', `/imports/${batchA.id}/rows/${batchA.id}`],
      ['post', `/imports/${batchA.id}/commit`],
      ['delete', `/imports/${batchA.id}`],
    ] as const) {
      const res = await request(t.app)[method](`/api/v1${path}`).send({});
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });
});
