import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csv, statementRows, type Cell } from './helpers/fixtures';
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

const row = (date: string, description: string, amount: string): Cell[] => [
  date,
  description,
  amount,
  'MKD',
  '',
];

async function household() {
  const owner = await signUp(t.app, { household: 'Tx Household', name: 'Owner' });
  const mk = async (name: string, visibility = 'SHARED', currency = 'MKD') =>
    (await owner.client.post('/accounts', { name, type: 'CHECKING', bankId, currency, visibility }))
      .body.id as string;
  return { owner, mk };
}

async function members(owner: Awaited<ReturnType<typeof signUp>>) {
  const result: Record<string, Awaited<ReturnType<typeof signUp>>> = {};
  for (const role of ['ADMIN', 'MEMBER', 'VIEWER'] as const) {
    const email = `${role.toLowerCase()}@example.test`;
    const invited = await owner.client.post('/members/invitations', { email, role });
    const user = await signUp(t.app, { email, name: role });
    const accepted = await user.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    result[role] = {
      ...user,
      householdId: owner.householdId,
      memberId: accepted.body.memberships[0].memberId,
    };
  }
  return result;
}

const create = (client: TestClient, accountId: string, overrides: Record<string, unknown> = {}) =>
  client.post('/transactions', {
    accountId,
    transactionDate: '2026-01-15',
    description: 'Manual entry',
    amount: '-100.00',
    ...overrides,
  });

describe('transactions: create, read, update, delete', () => {
  it('creates a manual transaction with exact decimals and derived type/direction', async () => {
    const { owner, mk } = await household();
    const account = await mk('Main');
    const expense = await create(owner.client, account, {
      amount: '-1250.50',
      counterpartyName: 'Shop',
    });
    expect(expense.status).toBe(201);
    expect(expense.body).toMatchObject({
      type: 'EXPENSE',
      status: 'COMPLETED',
      direction: 'OUTFLOW',
      amount: { amount: '-1250.50', currency: 'MKD' },
      source: 'MANUAL',
      transactionDate: '2026-01-15',
      bookingDate: null,
      accountName: 'Main',
      originalDescription: 'Manual entry',
      counterpartyName: 'Shop',
    });
    const income = await create(owner.client, account, { amount: '0.30', description: 'Salary' });
    expect(income.body).toMatchObject({
      type: 'INCOME',
      direction: 'INFLOW',
      amount: { amount: '0.30' },
    });
    expect((await owner.client.get(`/transactions/${income.body.id}`)).body.id).toBe(
      income.body.id,
    );
  });

  it('validates input: precision, zero, sign/type agreement, dates, unknown fields', async () => {
    const { owner, mk } = await household();
    const account = await mk('Main');
    const bad = async (overrides: Record<string, unknown>, status = 400) => {
      const res = await create(owner.client, account, overrides);
      expect(res.status, JSON.stringify(overrides)).toBe(status);
      return res;
    };
    await bad({ amount: '10.123' });
    await bad({ amount: '0' });
    await bad({ amount: 'abc' });
    await bad({ amount: '-5.00', type: 'INCOME' });
    await bad({ amount: '5.00', type: 'EXPENSE' });
    await bad({ amount: '5.00', type: 'REFUND' }, 201);
    await bad({ amount: '-5.00', type: 'TRANSFER' }, 201);
    await bad({ transactionDate: '2026-02-30' });
    await bad({ transactionDate: '15.01.2026' });
    await bad({ description: '' });
    await bad({ currency: 'EUR' });
    await bad({ householdId: owner.householdId });
    await bad({ importBatchId: '00000000-0000-4000-8000-000000000000' });
  });

  it('refuses inactive accounts and unknown accounts', async () => {
    const { owner, mk } = await household();
    const account = await mk('Main');
    await owner.client.patch(`/accounts/${account}`, { isArchived: true });
    const inactive = await create(owner.client, account);
    expect(inactive.status).toBe(409);
    expect(inactive.body.code).toBe('ACCOUNT_INACTIVE');
    expect((await create(owner.client, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('updates description, notes, type and status but never the amount, date or original text', async () => {
    const { owner, mk } = await household();
    const account = await mk('Main');
    const id = (await create(owner.client, account, { status: 'PENDING' })).body.id as string;
    const updated = await owner.client.patch(`/transactions/${id}`, {
      description: 'Renamed',
      notes: 'memo',
      status: 'COMPLETED',
      type: 'TRANSFER',
    });
    expect(updated.body).toMatchObject({
      description: 'Renamed',
      originalDescription: 'Manual entry',
      notes: 'memo',
      status: 'COMPLETED',
      type: 'TRANSFER',
      amount: { amount: '-100.00' },
    });
    expect((await owner.client.patch(`/transactions/${id}`, { amount: '5.00' })).status).toBe(400);
    expect((await owner.client.patch(`/transactions/${id}`, { type: 'INCOME' })).status).toBe(400);
    expect(
      (await owner.client.patch(`/transactions/${id}`, { notes: null })).body.notes,
    ).toBeNull();
  });

  it('soft-deletes: hidden from lists, row kept for audit', async () => {
    const { owner, mk } = await household();
    const account = await mk('Main');
    const id = (await create(owner.client, account)).body.id as string;
    expect((await owner.client.delete(`/transactions/${id}`)).status).toBe(204);
    expect((await owner.client.get(`/transactions/${id}`)).status).toBe(404);
    expect((await owner.client.get('/transactions')).body.total).toBe(0);
    expect(await t.prisma.transaction.count({ where: { id } })).toBe(1);
  });
});

describe('transactions: listing, filtering, sorting, pagination', () => {
  async function seed() {
    const { owner, mk } = await household();
    const main = await mk('Main');
    const eur = await mk('Euro', 'SHARED', 'EUR');
    const add = (
      account: string,
      date: string,
      amount: string,
      description: string,
      extra: Record<string, unknown> = {},
    ) => create(owner.client, account, { transactionDate: date, amount, description, ...extra });
    await add(main, '2026-01-05', '-100.00', 'LIDL Skopje');
    await add(main, '2026-01-10', '-250.50', 'Kam Market');
    await add(main, '2026-01-15', '60000.00', 'Salary January');
    await add(main, '2026-02-01', '-20.00', 'Coffee', { status: 'PENDING' });
    await add(eur, '2026-01-20', '-12.00', 'Online shop', { counterpartyName: 'Shop GmbH' });
    return { owner, main, eur };
  }

  it('paginates with a total and stable ordering', async () => {
    const { owner } = await seed();
    const page1 = await owner.client.get('/transactions?pageSize=2&page=1');
    const page2 = await owner.client.get('/transactions?pageSize=2&page=2');
    const page3 = await owner.client.get('/transactions?pageSize=2&page=3');
    expect(page1.body).toMatchObject({ total: 5, page: 1, pageSize: 2 });
    const all = [...page1.body.data, ...page2.body.data, ...page3.body.data].map(
      (tx: any) => tx.transactionDate,
    );
    expect(all).toEqual(['2026-02-01', '2026-01-20', '2026-01-15', '2026-01-10', '2026-01-05']);
    expect(page3.body.data).toHaveLength(1);
  });

  it('sorts by date or amount in both directions', async () => {
    const { owner } = await seed();
    const amounts = async (query: string) =>
      (await owner.client.get(`/transactions?${query}`)).body.data.map(
        (tx: any) => tx.amount.amount,
      );
    expect((await amounts('sort=amount&dir=asc&currency=MKD'))[0]).toBe('-250.50');
    expect((await amounts('sort=amount&dir=desc&currency=MKD'))[0]).toBe('60000.00');
    expect((await amounts('sort=date&dir=asc')).slice(0, 2)).toEqual(['-100.00', '-250.50']);
  });

  it('filters by account, date range, type, status, currency, amount and text', async () => {
    const { owner, main, eur } = await seed();
    const total = async (query: string) =>
      (await owner.client.get(`/transactions?${query}`)).body.total as number;
    expect(await total(`accountId=${eur}`)).toBe(1);
    expect(await total(`accountId=${main}`)).toBe(4);
    expect(await total('from=2026-01-10&to=2026-01-20')).toBe(3);
    expect(await total('type=INCOME')).toBe(1);
    expect(await total('type=EXPENSE')).toBe(4);
    expect(await total('status=PENDING')).toBe(1);
    expect(await total('currency=EUR')).toBe(1);
    expect(await total('minAmount=-120&maxAmount=0')).toBe(3);
    expect(await total('q=lidl')).toBe(1);
    expect(await total('q=gmbh')).toBe(1);
    expect(await total('q=nothing-matches')).toBe(0);
    expect(await total(`accountId=${main}&currency=EUR`)).toBe(0);
  });

  it('rejects malformed query parameters', async () => {
    const { owner } = await seed();
    for (const query of [
      'page=0',
      'pageSize=500',
      'sort=description',
      'from=2026-13-01',
      'type=GIFT',
      'currency=XXX',
      'unknown=1',
      'minAmount=abc',
    ]) {
      expect((await owner.client.get(`/transactions?${query}`)).status, query).toBe(400);
    }
  });
});

describe('transactions: authorization and privacy', () => {
  it('hides transactions of PRIVATE accounts from everyone but the owner, including owners/admins', async () => {
    const { owner, mk } = await household();
    const team = await members(owner);
    const mine = (
      await team['MEMBER']!.client.post('/accounts', {
        name: 'Private',
        type: 'CHECKING',
        bankId,
        currency: 'MKD',
        visibility: 'PRIVATE',
      })
    ).body.id as string;
    const txId = (await create(team['MEMBER']!.client, mine)).body.id as string;
    const shared = await mk('Shared');
    await create(owner.client, shared);

    expect((await team['MEMBER']!.client.get('/transactions')).body.total).toBe(2);
    for (const who of [owner, team['ADMIN']!, team['VIEWER']!]) {
      expect((await who.client.get('/transactions')).body.total).toBe(1);
      expect((await who.client.get(`/transactions/${txId}`)).status).toBe(404);
      expect((await who.client.patch(`/transactions/${txId}`, { description: 'x' })).status).toBe(
        404,
      );
      expect((await who.client.delete(`/transactions/${txId}`)).status).toBe(404);
      // viewers are rejected on role before any account is looked up; others cannot even see the account
      expect((await create(who.client, mine)).status).toBe(who === team['VIEWER'] ? 403 : 404);
      expect((await who.client.get(`/transactions?accountId=${mine}`)).body.total).toBe(0);
    }
  });

  it('applies role rules: viewers read only; members write only on their own or admin-managed shared accounts', async () => {
    const { owner, mk } = await household();
    const team = await members(owner);
    const shared = await mk('Shared');
    const txId = (await create(owner.client, shared)).body.id as string;

    expect((await team['VIEWER']!.client.get(`/transactions/${txId}`)).status).toBe(200);
    expect((await create(team['VIEWER']!.client, shared)).status).toBe(403);
    expect(
      (await team['VIEWER']!.client.patch(`/transactions/${txId}`, { description: 'x' })).status,
    ).toBe(403);
    expect((await team['VIEWER']!.client.delete(`/transactions/${txId}`)).status).toBe(403);

    // a MEMBER cannot change a shared account owned by someone else; an ADMIN can
    expect((await create(team['MEMBER']!.client, shared)).status).toBe(403);
    expect((await team['MEMBER']!.client.delete(`/transactions/${txId}`)).status).toBe(403);
    expect((await create(team['ADMIN']!.client, shared)).status).toBe(201);
    expect((await team['ADMIN']!.client.delete(`/transactions/${txId}`)).status).toBe(204);
  });

  it('never reveals transactions across households', async () => {
    const a = await household();
    const b = await household();
    const accountA = await a.mk('A account');
    const txA = (await create(a.owner.client, accountA)).body.id as string;
    expect((await b.owner.client.get('/transactions')).body.total).toBe(0);
    expect((await b.owner.client.get(`/transactions/${txA}`)).status).toBe(404);
    expect((await b.owner.client.patch(`/transactions/${txA}`, { description: 'x' })).status).toBe(
      404,
    );
    expect((await b.owner.client.delete(`/transactions/${txA}`)).status).toBe(404);
    expect((await create(b.owner.client, accountA)).status).toBe(404);
    expect((await b.owner.client.get(`/transactions?accountId=${accountA}`)).body.total).toBe(0);
    expect(
      (await b.owner.client.get(`/transactions?householdId=${a.owner.householdId}`)).status,
    ).toBe(400);
    expect((await a.owner.client.get(`/transactions/${txA}`)).status).toBe(200);
  });

  it('requires authentication and an active household', async () => {
    const { owner } = await household();
    const anon = new TestClient(t.app);
    expect((await anon.get('/transactions')).status).toBe(401);
    const lonely = await signUp(t.app);
    expect((await lonely.client.get('/transactions')).status).toBe(409);
    void owner;
    void csv;
    void statementRows;
    void row;
  });
});
