import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  firstBankId,
  resetDatabase,
  signUp,
  TestClient,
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

const Q = 'from=2026-03-01&to=2026-03-31';

async function household() {
  const owner = await signUp(t.app, { household: 'Analytics Household', name: 'Owner' });
  const invited = await owner.client.post('/members/invitations', {
    email: 'second-an@example.test',
    role: 'MEMBER',
  });
  const second = await signUp(t.app, { email: 'second-an@example.test', name: 'Second' });
  await second.client.post('/members/invitations/accept', {
    inviteToken: invited.body.inviteToken,
  });
  return { owner, second };
}

const account = async (client: TestClient, name: string, visibility: string, extra = {}) =>
  (
    await client.post('/accounts', {
      name,
      type: 'CHECKING',
      bankId,
      currency: 'MKD',
      visibility,
      ...extra,
    })
  ).body.id as string;

const add = (
  client: TestClient,
  accountId: string,
  date: string,
  description: string,
  amount: string,
) => client.post('/transactions', { accountId, transactionDate: date, description, amount });

describe('analytics overview', () => {
  it('computes exact figures and excludes transfers from income and expenses', async () => {
    const { owner } = await household();
    const main = await account(owner.client, 'Main', 'SHARED');
    const savings = await account(owner.client, 'Savings', 'SHARED', { type: 'SAVINGS' });
    await add(owner.client, main, '2026-03-02', 'Salary', '60000.00');
    await add(owner.client, main, '2026-03-05', 'Shop A', '-1250.50');
    await add(owner.client, main, '2026-03-06', 'Shop B', '-0.25');
    await add(owner.client, main, '2026-03-10', 'Transfer to savings', '-6000.00');
    await add(owner.client, savings, '2026-03-10', 'Transfer from main', '6000.00');
    await owner.client.post('/transfers/detect', {});

    const res = await owner.client.get(`/analytics/overview?scope=personal&${Q}`);
    expect(res.status).toBe(200);
    expect(res.body.currency).toBe('MKD');
    expect(res.body.summary).toMatchObject({
      income: '60000.00',
      expenses: '1250.75',
      net: '58749.25',
      saved: '6000.00',
      savingsRate: '10.0',
    });
    expect(res.body.transfersExcluded).toEqual({ count: 1, amount: '6000.00' });
    expect(res.body.granularity).toBe('day');
    expect(res.body.trend).toHaveLength(31);
  });

  it('keeps private accounts out of the family view but in the owner’s personal view', async () => {
    const { owner, second } = await household();
    const shared = await account(owner.client, 'Shared', 'SHARED');
    const privateOwn = await account(owner.client, 'Owner private', 'PRIVATE');
    const privateOther = await account(second.client, 'Second private', 'PRIVATE');
    await add(owner.client, shared, '2026-03-02', 'Shared salary', '1000.00');
    await add(owner.client, privateOwn, '2026-03-03', 'Owner private pay', '200.00');
    await add(second.client, privateOther, '2026-03-04', 'Second private pay', '70.00');

    const family = await owner.client.get(`/analytics/overview?scope=family&${Q}`);
    expect(family.body.summary.income).toBe('1000.00');

    const mine = await owner.client.get(`/analytics/overview?scope=personal&${Q}`);
    expect(mine.body.summary.income).toBe('1200.00');

    const theirs = await second.client.get(`/analytics/overview?scope=personal&${Q}`);
    expect(theirs.body.summary.income).toBe('70.00');
    // Nothing from the other member's private account can ever show up.
    const theirFamily = await second.client.get(`/analytics/overview?scope=family&${Q}`);
    expect(theirFamily.body.summary.income).toBe('1000.00');
  });

  it('never mixes currencies and lets the caller switch between them', async () => {
    const { owner } = await household();
    const mkd = await account(owner.client, 'MKD account', 'SHARED');
    const eur = await account(owner.client, 'EUR account', 'SHARED', { currency: 'EUR' });
    await add(owner.client, mkd, '2026-03-02', 'MKD pay', '5000.00');
    await add(owner.client, eur, '2026-03-02', 'EUR pay', '100.00');

    const def = await owner.client.get(`/analytics/overview?scope=family&${Q}`);
    expect(def.body.currency).toBe('MKD');
    expect(def.body.currencies).toEqual(['EUR', 'MKD']);
    expect(def.body.summary.income).toBe('5000.00');
    const euro = await owner.client.get(`/analytics/overview?scope=family&${Q}&currency=EUR`);
    expect(euro.body.summary.income).toBe('100.00');
  });

  it('breaks spending down by category and reports uncategorized spending', async () => {
    const { owner } = await household();
    const main = await account(owner.client, 'Main', 'SHARED');
    await add(owner.client, main, '2026-03-02', 'OKTA PETROL', '-3000.00');
    await add(owner.client, main, '2026-03-03', 'ZZZ UNKNOWN', '-1000.00');
    const res = await owner.client.get(`/analytics/overview?scope=personal&${Q}`);
    const [first, second] = res.body.categories;
    expect(first).toMatchObject({
      name: 'Fuel',
      parentName: 'Transportation',
      amount: '3000.00',
      share: '75.0',
    });
    expect(second).toMatchObject({ categoryId: null, amount: '1000.00' });
    expect(res.body.uncategorized).toEqual({ count: 1, amount: '1000.00' });
  });

  it('validates the query', async () => {
    const { owner } = await household();
    expect((await owner.client.get('/analytics/overview?scope=personal')).status).toBe(400);
    expect(
      (await owner.client.get('/analytics/overview?from=2026-03-31&to=2026-03-01')).status,
    ).toBe(400);
    expect(
      (await owner.client.get('/analytics/overview?from=2020-01-01&to=2026-03-01')).status,
    ).toBe(400);
    expect((await owner.client.get(`/analytics/overview?scope=other&${Q}`)).status).toBe(400);
  });

  it('is isolated between households and requires a session and household', async () => {
    const { owner } = await household();
    const main = await account(owner.client, 'Main', 'SHARED');
    await add(owner.client, main, '2026-03-02', 'Salary', '9000.00');

    const stranger = await signUp(t.app, { household: 'Stranger', name: 'Stranger' });
    const theirs = await stranger.client.get(`/analytics/overview?scope=family&${Q}`);
    expect(theirs.body.summary.income).toBe('0.00');
    // An account id from another household is not found, never silently accepted.
    expect(
      (await stranger.client.get(`/analytics/overview?scope=family&${Q}&accountId=${main}`)).status,
    ).toBe(404);

    const anonymous = await signUp(t.app, {});
    expect((await anonymous.client.get(`/analytics/overview?scope=family&${Q}`)).status).toBe(409);
    expect((await new TestClient(t.app).get(`/analytics/overview?scope=family&${Q}`)).status).toBe(
      401,
    );
  });

  it('only allows an account filter that belongs to the chosen scope', async () => {
    const { owner, second } = await household();
    const secondPrivate = await account(second.client, 'Second private', 'PRIVATE');
    await add(second.client, secondPrivate, '2026-03-04', 'Pay', '70.00');
    const res = await owner.client.get(
      `/analytics/overview?scope=personal&${Q}&accountId=${secondPrivate}`,
    );
    expect(res.status).toBe(404);
    const family = await owner.client.get(
      `/analytics/overview?scope=family&${Q}&accountId=${secondPrivate}`,
    );
    expect(family.status).toBe(404);
  });
});
