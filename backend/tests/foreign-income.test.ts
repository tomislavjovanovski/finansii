import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  TestClient,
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

const MARCH = 'from=2026-03-01&to=2026-03-31';

/** The month before today, as `YYYY-MM` and a date in it: the month list only shows recent months. */
const previous = (() => {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 1);
  const month = date.toISOString().slice(0, 7);
  return { month, day: `${month}-04` };
})();

const account = async (client: TestClient, name: string, currency: string, visibility = 'SHARED') =>
  (await client.post('/accounts', { name, type: 'CHECKING', bankId, currency, visibility })).body
    .id as string;
const add = (
  client: TestClient,
  accountId: string,
  date: string,
  description: string,
  amount: string,
) => client.post('/transactions', { accountId, transactionDate: date, description, amount });
const source = (client: TestClient, overrides: Record<string, unknown> = {}) =>
  client.post('/foreign-income/sources', {
    name: 'Salary abroad',
    currency: 'USD',
    amount: '3500.00',
    dayOfMonth: 5,
    startMonth: '2026-01',
    ...overrides,
  });
const overview = async (client: TestClient, currency: string, scope = 'personal') =>
  (await client.get(`/analytics/overview?scope=${scope}&${MARCH}&currency=${currency}`)).body;

async function setup() {
  const owner = await signUp(t.app, { household: 'Declared Income', name: 'Owner' });
  const mkd = await account(owner.client, 'MKD account', 'MKD');
  return { owner, mkd };
}

describe('declaring monthly foreign income', () => {
  it('counts it as income in its own currency, every month from the start month', async () => {
    const { owner } = await setup();
    const created = await source(owner.client);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      currency: 'USD',
      amount: '3500.00',
      dayOfMonth: 5,
      startMonth: '2026-01',
    });

    const usd = await overview(owner.client, 'USD');
    expect(usd.currencies).toContain('USD');
    expect(usd.summary).toMatchObject({
      income: '3500.00',
      incomeDeclared: '3500.00',
      expenses: '0.00',
    });
    // The year view counts one payment per month since January (12 by December 5th, today is later).
    const year = (
      await owner.client.get(
        '/analytics/overview?scope=personal&from=2026-01-01&to=2026-12-31&currency=USD',
      )
    ).body;
    expect(year.summary.income).toBe('42000.00');
    // Before the start month nothing is counted.
    const earlier = (
      await owner.client.get(
        '/analytics/overview?scope=personal&from=2025-06-01&to=2025-12-31&currency=USD',
      )
    ).body;
    expect(earlier.summary.income).toBe('0.00');
  });

  it('never counts a month that is not due yet', async () => {
    const { owner } = await setup();
    await source(owner.client, { startMonth: '2027-01' });
    const future = (
      await owner.client.get(
        '/analytics/overview?scope=personal&from=2027-01-01&to=2027-01-31&currency=USD',
      )
    ).body;
    expect(future.summary.income).toBe('0.00');
  });

  it('lets a single month be corrected, and the correction be removed again', async () => {
    const { owner } = await setup();
    const { body } = await source(owner.client);
    const set = await owner.client.put(`/foreign-income/sources/${body.id}/months/2026-03`, {
      amount: '3800.00',
    });
    expect(set.status).toBe(200);
    expect((await overview(owner.client, 'USD')).summary.income).toBe('3800.00');
    const recent = await owner.client.put(
      `/foreign-income/sources/${body.id}/months/${previous.month}`,
      { amount: '3900.00' },
    );
    expect(recent.body.months.find((m: any) => m.month === previous.month)).toMatchObject({
      amount: '3900.00',
      adjusted: true,
      status: 'counted',
    });

    const zero = await owner.client.put(`/foreign-income/sources/${body.id}/months/2026-03`, {
      amount: '0.00',
    });
    expect(zero.status).toBe(200);
    expect((await overview(owner.client, 'USD')).summary.income).toBe('0.00');

    const cleared = await owner.client.delete(`/foreign-income/sources/${body.id}/months/2026-03`);
    expect(cleared.status).toBe(200);
    expect((await overview(owner.client, 'USD')).summary.income).toBe('3500.00');
  });

  it('yields to the real income when it was imported, so nothing is counted twice', async () => {
    const { owner } = await setup();
    await source(owner.client);
    const usd = await account(owner.client, 'USD account', 'USD');
    await add(owner.client, usd, '2026-03-04', 'Salary March', '3500.00');
    const march = await overview(owner.client, 'USD');
    expect(march.summary).toMatchObject({ income: '3500.00', incomeDeclared: '0.00' });
    // Other months still use the declared amount.
    const april = (
      await owner.client.get(
        '/analytics/overview?scope=personal&from=2026-04-01&to=2026-04-30&currency=USD',
      )
    ).body;
    expect(april.summary).toMatchObject({ income: '3500.00', incomeDeclared: '3500.00' });
    // The same rule in the month list people see (recent months).
    await add(owner.client, usd, previous.day, 'Salary last month', '3500.00');
    const list = (await owner.client.get('/foreign-income/sources')).body.data[0];
    expect(list.months.find((m: any) => m.month === previous.month).status).toBe('replaced');
  });

  it('validates input', async () => {
    const { owner } = await setup();
    expect((await source(owner.client, { amount: '0' })).status).toBe(400);
    expect((await source(owner.client, { amount: '-5' })).status).toBe(400);
    expect((await source(owner.client, { dayOfMonth: 32 })).status).toBe(400);
    expect((await source(owner.client, { startMonth: '2026-13' })).status).toBe(400);
    expect(
      (await source(owner.client, { startMonth: '2026-05', endMonth: '2026-04' })).status,
    ).toBe(400);
    expect((await source(owner.client, { amount: '1.234' })).status).toBe(400);
  });
});

describe('payments converted from foreign income', () => {
  async function converted() {
    const { owner, mkd } = await setup();
    const { body } = await source(owner.client);
    const pay = await add(owner.client, mkd, '2026-03-10', 'Converted salary', '55000.00');
    await add(owner.client, mkd, '2026-03-12', 'KUMANOVO VERO MARKET', '-11000.00');
    const mark = await owner.client.post('/foreign-income/conversions', {
      transactionId: pay.body.id,
      sourceId: body.id,
      foreignAmount: '1000.00',
    });
    return { owner, mkd, source: body, pay: pay.body, mark };
  }

  it('labels the payment as converted income and shows the rate', async () => {
    const { owner, pay, mark } = await converted();
    expect(mark.status).toBe(200);
    expect(mark.body).toMatchObject({
      currency: 'USD',
      amount: '1000.00',
      sourceName: 'Salary abroad',
    });
    const tx = (await owner.client.get(`/transactions/${pay.id}`)).body;
    expect(tx.foreignConversion).toMatchObject({ currency: 'USD', amount: '1000.00' });

    const mkd = await overview(owner.client, 'MKD');
    expect(mkd.summary).toMatchObject({
      income: '55000.00',
      incomeConverted: '55000.00',
      expenses: '11000.00',
    });
    expect(mkd.conversionsIn).toEqual([
      { currency: 'USD', amount: '55000.00', otherAmount: '1000.00', rate: '55.0000', count: 1 },
    ]);
  });

  it('feeds the tracker: received, converted, rate and what the spending is worth', async () => {
    const { owner } = await converted();
    const res = await owner.client.get(`/analytics/foreign-income?scope=personal&${MARCH}`);
    const usd = res.body.sources.find((s: any) => s.currency === 'USD');
    expect(usd).toMatchObject({
      received: '3500.00',
      convertedOut: '1000.00',
      convertedShare: '28.6',
      remaining: '2500.00',
    });
    expect(usd.conversions).toEqual([
      {
        currency: 'MKD',
        foreignAmount: '1000.00',
        localAmount: '55000.00',
        rate: '55.0000',
        count: 1,
      },
    ]);
    // 11 000 MKD spent at 55 MKD per USD is 200 USD.
    expect(usd.spent).toEqual({ currency: 'MKD', amount: '11000.00', foreignEquivalent: '200.00' });
  });

  it('can be corrected and removed', async () => {
    const { owner, pay, source: src } = await converted();
    await owner.client.post('/foreign-income/conversions', {
      transactionId: pay.id,
      sourceId: src.id,
      foreignAmount: '1100.00',
    });
    expect((await overview(owner.client, 'MKD')).conversionsIn[0].otherAmount).toBe('1100.00');
    expect((await owner.client.delete(`/foreign-income/conversions/${pay.id}`)).status).toBe(204);
    const after = await overview(owner.client, 'MKD');
    expect(after.conversionsIn).toEqual([]);
    expect(after.summary.incomeConverted).toBe('0.00');
    expect((await owner.client.delete(`/foreign-income/conversions/${pay.id}`)).status).toBe(404);
  });

  it('rejects payments that cannot be converted income', async () => {
    const { owner, mkd } = await setup();
    const { body } = await source(owner.client);
    const usd = await account(owner.client, 'USD account', 'USD');
    const sameCurrency = await add(owner.client, usd, '2026-03-04', 'USD payment', '100.00');
    const spend = await add(owner.client, mkd, '2026-03-05', 'Shop', '-100.00');
    const post = (transactionId: string) =>
      owner.client.post('/foreign-income/conversions', {
        transactionId,
        sourceId: body.id,
        foreignAmount: '10.00',
      });
    expect((await post(sameCurrency.body.id)).status).toBe(400);
    expect((await post(spend.body.id)).status).toBe(400);
    expect(
      (
        await owner.client.post('/foreign-income/conversions', {
          transactionId: spend.body.id,
          sourceId: body.id,
          foreignAmount: '0',
        })
      ).status,
    ).toBe(400);
  });

  it('refuses a payment that is already linked as a transfer', async () => {
    const { owner, mkd } = await setup();
    const { body } = await source(owner.client);
    const usd = await account(owner.client, 'USD account', 'USD');
    await add(owner.client, usd, '2026-03-05', 'Currency exchange', '-1000.00');
    const pay = await add(
      owner.client,
      mkd,
      '2026-03-05',
      'Електронско уплата на ТРС во друга валута',
      '55000.00',
    );
    await owner.client.post('/transfers/detect', {});
    const res = await owner.client.post('/foreign-income/conversions', {
      transactionId: pay.body.id,
      sourceId: body.id,
      foreignAmount: '1000.00',
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALREADY_LINKED');
  });
});

describe('foreign income privacy and permissions', () => {
  async function members() {
    const owner = await signUp(t.app, { household: 'Private Income', name: 'Owner' });
    const invited = await owner.client.post('/members/invitations', {
      email: 'second-fi@example.test',
      role: 'MEMBER',
    });
    const second = await signUp(t.app, { email: 'second-fi@example.test', name: 'Second' });
    await second.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    const viewerInvite = await owner.client.post('/members/invitations', {
      email: 'viewer-fi@example.test',
      role: 'VIEWER',
    });
    const viewer = await signUp(t.app, { email: 'viewer-fi@example.test', name: 'Viewer' });
    await viewer.client.post('/members/invitations/accept', {
      inviteToken: viewerInvite.body.inviteToken,
    });
    return { owner, second, viewer };
  }

  it('keeps a private source out of other members’ lists, family totals and tracker', async () => {
    const { owner, second } = await members();
    const mine = await source(owner.client, { name: 'My private pay', visibility: 'PRIVATE' });
    const shared = await source(owner.client, {
      name: 'Shared pay',
      amount: '100.00',
      visibility: 'SHARED',
    });
    expect(
      (await second.client.get('/foreign-income/sources')).body.data.map((s: any) => s.name),
    ).toEqual(['Shared pay']);
    expect((await owner.client.get('/foreign-income/sources')).body.data).toHaveLength(2);

    expect((await overview(owner.client, 'USD', 'family')).summary.income).toBe('100.00');
    expect((await overview(owner.client, 'USD', 'personal')).summary.income).toBe('3600.00');
    expect((await overview(second.client, 'USD', 'personal')).summary.income).toBe('0.00');
    expect(
      (await second.client.patch(`/foreign-income/sources/${mine.body.id}`, { name: 'x' })).status,
    ).toBe(404);
    expect(
      (await second.client.patch(`/foreign-income/sources/${shared.body.id}`, { name: 'x' }))
        .status,
    ).toBe(403);
  });

  it('does not reveal a private source on a payment the family can see', async () => {
    const { owner, second } = await members();
    const mkd = await account(owner.client, 'Shared MKD', 'MKD');
    const priv = await source(owner.client, { visibility: 'PRIVATE' });
    const pay = await add(owner.client, mkd, '2026-03-10', 'Converted', '55000.00');
    await owner.client.post('/foreign-income/conversions', {
      transactionId: pay.body.id,
      sourceId: priv.body.id,
      foreignAmount: '1000.00',
    });
    expect(
      (await owner.client.get(`/transactions/${pay.body.id}`)).body.foreignConversion,
    ).not.toBeNull();
    expect(
      (await second.client.get(`/transactions/${pay.body.id}`)).body.foreignConversion,
    ).toBeNull();
    const family = await overview(second.client, 'MKD', 'family');
    expect(family.conversionsIn).toEqual([]);
    expect(family.summary.incomeConverted).toBe('0.00');
  });

  it('is read-only for viewers and isolated between households', async () => {
    const { owner, viewer } = await members();
    await source(owner.client);
    expect((await viewer.client.get('/foreign-income/sources')).status).toBe(200);
    expect((await source(viewer.client)).status).toBe(403);

    const stranger = await signUp(t.app, { household: 'Stranger', name: 'Stranger' });
    expect((await stranger.client.get('/foreign-income/sources')).body.data).toEqual([]);
    expect((await overview(stranger.client, 'USD')).summary.income).toBe('0.00');
    const anonymous = new TestClient(t.app);
    expect((await anonymous.get('/foreign-income/sources')).status).toBe(401);
  });
});
