import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  firstBankId,
  resetDatabase,
  signUp,
  type TestApp,
  type TestClient,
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
const HINT = 'Електронско уплата на ТРС во друга валута';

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

/** The user's flow: $3500 arrives, $3000 is converted to MKD in two steps, then MKD is spent. */
async function scenario() {
  const owner = await signUp(t.app, { household: 'Foreign Income', name: 'Owner' });
  const mkd = await account(owner.client, 'MKD account', 'MKD');
  const usd = await account(owner.client, 'USD account', 'USD');
  await add(owner.client, usd, '2026-03-01', 'Monthly income abroad', '3500.00');
  await add(owner.client, usd, '2026-03-05', 'Currency exchange', '-1000.00');
  await add(owner.client, mkd, '2026-03-05', HINT, '55000.00');
  await add(owner.client, usd, '2026-03-20', 'Currency exchange', '-2000.00');
  await add(owner.client, mkd, '2026-03-20', HINT, '112000.00');
  await add(owner.client, mkd, '2026-03-22', 'KUMANOVO OKTA PETROL', '-30000.00');
  await add(owner.client, mkd, '2026-03-25', 'KUMANOVO VERO MARKET', '-24000.00');
  return { owner, mkd, usd };
}

describe('currency conversions', () => {
  it('suggests cross-currency pairs (never confirms them) and shows the implied rate', async () => {
    const { owner } = await scenario();
    const result = await owner.client.post('/transfers/detect', {});
    expect(result.body).toMatchObject({ confirmed: 0, suggested: 2, conversions: 2, ambiguous: 0 });

    const list = (await owner.client.get('/transfers?status=SUGGESTED')).body.data;
    expect(list).toHaveLength(2);
    const sorted = [...list].sort((a: any, b: any) =>
      a.from.transactionDate.localeCompare(b.from.transactionDate),
    );
    expect(sorted[0]).toMatchObject({ isConversion: true, rate: '55.0000' });
    expect(sorted[0].from.amount).toEqual({ amount: '-1000.00', currency: 'USD' });
    expect(sorted[0].to.amount).toEqual({ amount: '55000.00', currency: 'MKD' });
    expect(sorted[1].rate).toBe('56.0000');
  });

  it('does not propose a pair without exchange wording or in the same currency', async () => {
    const owner = await signUp(t.app, { household: 'No Hint', name: 'Owner' });
    const mkd = await account(owner.client, 'MKD', 'MKD');
    const usd = await account(owner.client, 'USD', 'USD');
    await add(owner.client, usd, '2026-03-05', 'Payment 1', '-1000.00');
    await add(owner.client, mkd, '2026-03-05', 'Deposit 2', '55000.00');
    const result = await owner.client.post('/transfers/detect', {});
    expect(result.body).toMatchObject({ suggested: 0, conversions: 0 });
  });

  it('counts converted money as labelled income in MKD and shows the other side in USD', async () => {
    const { owner } = await scenario();
    await owner.client.post('/transfers/detect', {});
    const ids = (await owner.client.get('/transfers?status=SUGGESTED')).body.data.map(
      (x: any) => x.id,
    );
    for (const id of ids) await owner.client.post(`/transfers/${id}/confirm`, {});

    const mkdView = (await owner.client.get(`/analytics/overview?scope=personal&${Q}&currency=MKD`))
      .body;
    expect(mkdView.summary).toMatchObject({
      income: '167000.00',
      incomeConverted: '167000.00',
      expenses: '54000.00',
      net: '113000.00',
    });
    expect(mkdView.conversionsIn).toEqual([
      { currency: 'USD', amount: '167000.00', otherAmount: '3000.00', rate: '55.6667', count: 2 },
    ]);

    const usdView = (await owner.client.get(`/analytics/overview?scope=personal&${Q}&currency=USD`))
      .body;
    // The original income is USD 3500; converting it is neither income nor spending in USD.
    expect(usdView.summary).toMatchObject({
      income: '3500.00',
      incomeConverted: '0.00',
      expenses: '0.00',
    });
    expect(usdView.conversionsOut).toEqual([
      { currency: 'MKD', amount: '3000.00', otherAmount: '167000.00', rate: '55.6667', count: 2 },
    ]);
    // The two currencies are never added together.
    expect(usdView.summary.income).not.toBe('170500.00');
  });

  it('tracks how much of the foreign income was converted and spent', async () => {
    const { owner } = await scenario();
    await owner.client.post('/transfers/detect', {});
    const ids = (await owner.client.get('/transfers?status=SUGGESTED')).body.data.map(
      (x: any) => x.id,
    );
    for (const id of ids) await owner.client.post(`/transfers/${id}/confirm`, {});

    const res = await owner.client.get(`/analytics/foreign-income?scope=personal&${Q}`);
    expect(res.status).toBe(200);
    expect(res.body.sources).toHaveLength(1);
    const usd = res.body.sources[0];
    expect(usd).toMatchObject({
      currency: 'USD',
      received: '3500.00',
      convertedOut: '3000.00',
      convertedShare: '85.7',
      remaining: '500.00',
    });
    expect(usd.conversions).toEqual([
      {
        currency: 'MKD',
        foreignAmount: '3000.00',
        localAmount: '167000.00',
        rate: '55.6667',
        count: 2,
      },
    ]);
    // 54 000 MKD spent at the average 167 000 / 3 000 -> 970.06 USD (integer arithmetic, truncated).
    expect(usd.spent).toEqual({ currency: 'MKD', amount: '54000.00', foreignEquivalent: '970.05' });
  });

  it('keeps foreign income private: a private USD account never reaches the family view', async () => {
    const owner = await signUp(t.app, { household: 'Private USD', name: 'Owner' });
    const mkd = await account(owner.client, 'MKD shared', 'MKD', 'SHARED');
    const usd = await account(owner.client, 'USD private', 'USD', 'PRIVATE');
    await add(owner.client, usd, '2026-03-01', 'Income abroad', '3500.00');
    await add(owner.client, usd, '2026-03-05', 'Currency exchange', '-1000.00');
    await add(owner.client, mkd, '2026-03-05', HINT, '55000.00');
    await owner.client.post('/transfers/detect', {});
    const ids = (await owner.client.get('/transfers?status=SUGGESTED')).body.data.map(
      (x: any) => x.id,
    );
    for (const id of ids) await owner.client.post(`/transfers/${id}/confirm`, {});

    const family = await owner.client.get(`/analytics/foreign-income?scope=family&${Q}`);
    expect(family.body.sources).toEqual([]);
    const familyMkd = (await owner.client.get(`/analytics/overview?scope=family&${Q}&currency=MKD`))
      .body;
    // The shared MKD account received money, but the sending account is private: no amount leaks.
    expect(familyMkd.conversionsIn).toEqual([]);
    expect(familyMkd.summary.incomeConverted).toBe('0.00');

    const personal = await owner.client.get(`/analytics/foreign-income?scope=personal&${Q}`);
    expect(personal.body.sources[0]).toMatchObject({ currency: 'USD', received: '3500.00' });
  });

  it('is isolated between households', async () => {
    const { owner } = await scenario();
    await owner.client.post('/transfers/detect', {});
    const stranger = await signUp(t.app, { household: 'Stranger', name: 'Stranger' });
    expect(
      (await stranger.client.get(`/analytics/foreign-income?scope=personal&${Q}`)).body.sources,
    ).toEqual([]);
    expect((await stranger.client.get('/transfers')).body.total).toBe(0);
  });
});
