import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csv } from './helpers/fixtures';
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

type User = Awaited<ReturnType<typeof signUp>>;

async function setup() {
  const owner = await signUp(t.app, { household: 'Transfer Household', name: 'Owner' });
  const mk = async (name: string, currency = 'MKD', visibility = 'SHARED', client = owner.client) =>
    (await client.post('/accounts', { name, type: 'CHECKING', bankId, currency, visibility })).body
      .id as string;
  return { owner, mk };
}

const addTx = (
  client: TestClient,
  accountId: string,
  date: string,
  description: string,
  amount: string,
) => client.post('/transactions', { accountId, transactionDate: date, description, amount });

async function member(owner: User, role: 'ADMIN' | 'MEMBER' | 'VIEWER') {
  const email = `${role.toLowerCase()}-tr@example.test`;
  const invited = await owner.client.post('/members/invitations', { email, role });
  const user = await signUp(t.app, { email, name: role });
  await user.client.post('/members/invitations/accept', { inviteToken: invited.body.inviteToken });
  return user;
}

const detect = (client: TestClient) => client.post('/transfers/detect', {});
const typeOf = async (client: TestClient, id: string) =>
  (await client.get(`/transactions/${id}`)).body.type as string;

describe('transfer detection', () => {
  it('auto-confirms a same-day pair with transfer wording and excludes both legs from income/expense', async () => {
    const { owner, mk } = await setup();
    const checking = await mk('Checking');
    const savings = await mk('Savings');
    const out = await addTx(
      owner.client,
      checking,
      '2026-03-01',
      'Transfer to savings',
      '-5000.00',
    );
    const inn = await addTx(
      owner.client,
      savings,
      '2026-03-01',
      'Transfer from checking',
      '5000.00',
    );

    const result = await detect(owner.client);
    expect(result.body).toEqual({ confirmed: 1, suggested: 0, conversions: 0, ambiguous: 0 });
    expect(await typeOf(owner.client, out.body.id)).toBe('TRANSFER');
    expect(await typeOf(owner.client, inn.body.id)).toBe('TRANSFER');

    const list = (await owner.client.get('/transfers')).body;
    expect(list.total).toBe(1);
    expect(list.data[0].status).toBe('CONFIRMED');
    expect(list.data[0].from.accountName).toBe('Checking');
    expect(list.data[0].to.amount.amount).toBe('5000.00');

    const asTx = (await owner.client.get(`/transactions/${out.body.id}`)).body;
    expect(asTx.transfer.status).toBe('CONFIRMED');
    expect(asTx.transfer.counterpartTransactionId).toBe(inn.body.id);
  });

  it('only suggests a pair without wording or on different days, and leaves types untouched', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Payment 77', '-1200.00');
    const inn = await addTx(owner.client, b, '2026-03-02', 'Deposit 88', '1200.00');
    const result = await detect(owner.client);
    expect(result.body).toEqual({ confirmed: 0, suggested: 1, conversions: 0, ambiguous: 0 });
    expect(await typeOf(owner.client, out.body.id)).toBe('EXPENSE');
    expect(await typeOf(owner.client, inn.body.id)).toBe('INCOME');

    const suggestion = (await owner.client.get('/transfers?status=SUGGESTED')).body.data[0];
    const confirmed = await owner.client.post(`/transfers/${suggestion.id}/confirm`, {});
    expect(confirmed.body.status).toBe('CONFIRMED');
    expect(await typeOf(owner.client, out.body.id)).toBe('TRANSFER');
    expect(await typeOf(owner.client, inn.body.id)).toBe('TRANSFER');
  });

  it('never guesses between ambiguous candidates', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const c = await mk('C');
    await addTx(owner.client, a, '2026-03-01', 'Out', '-700.00');
    await addTx(owner.client, b, '2026-03-01', 'In one', '700.00');
    await addTx(owner.client, c, '2026-03-01', 'In two', '700.00');
    const result = await detect(owner.client);
    expect(result.body.confirmed + result.body.suggested).toBe(0);
    expect(result.body.ambiguous).toBe(1);
  });

  it('ignores different amounts, currencies, accounts and distant dates', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const eur = await mk('Euro', 'EUR');
    await addTx(owner.client, a, '2026-03-01', 'Out', '-100.00');
    await addTx(owner.client, b, '2026-03-01', 'Different amount', '100.01');
    await addTx(owner.client, eur, '2026-03-01', 'Other currency', '100.00');
    await addTx(owner.client, b, '2026-03-20', 'Too late', '100.00');
    await addTx(owner.client, a, '2026-03-01', 'Same account', '100.00');
    const result = await detect(owner.client);
    expect(result.body).toEqual({ confirmed: 0, suggested: 0, conversions: 0, ambiguous: 0 });
  });

  it('is idempotent and does not re-suggest a rejected pair', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    await addTx(owner.client, a, '2026-03-01', 'Payment', '-300.00');
    await addTx(owner.client, b, '2026-03-02', 'Deposit', '300.00');
    await detect(owner.client);
    const again = await detect(owner.client);
    expect(again.body).toEqual({ confirmed: 0, suggested: 0, conversions: 0, ambiguous: 0 });

    const suggestion = (await owner.client.get('/transfers')).body.data[0];
    expect((await owner.client.delete(`/transfers/${suggestion.id}`)).status).toBe(204);
    const afterReject = await detect(owner.client);
    expect(afterReject.body.suggested).toBe(0);
    expect((await owner.client.get('/transfers')).body.total).toBe(0);
  });

  it('runs automatically after an import commit', async () => {
    const { owner, mk } = await setup();
    const checking = await mk('Checking');
    const savings = await mk('Savings');
    await addTx(owner.client, checking, '2026-04-01', 'Transfer out', '-2000.00');
    const file = csv([
      ['Date', 'Description', 'Amount', 'Currency'],
      ['2026-04-01', 'Transfer in', '2000.00', 'MKD'],
    ]);
    const batch = await owner.client.upload(savings, 'in.csv', file);
    expect(batch.status).toBe(201);
    expect((await owner.client.post(`/imports/${batch.body.id}/commit`, {})).status).toBe(200);
    const list = (await owner.client.get('/transfers')).body;
    expect(list.total).toBe(1);
    expect(list.data[0].status).toBe('CONFIRMED');
  });
});

describe('manual linking, unlinking and deletion', () => {
  it('links two transactions with different amounts (fees) and unlinks them restoring the types', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Wire', '-1005.00');
    const inn = await addTx(owner.client, b, '2026-03-03', 'Wire in', '1000.00');
    const linked = await owner.client.post('/transfers', {
      fromTransactionId: out.body.id,
      toTransactionId: inn.body.id,
    });
    expect(linked.status).toBe(201);
    expect(linked.body.status).toBe('CONFIRMED');
    expect(await typeOf(owner.client, out.body.id)).toBe('TRANSFER');

    expect((await owner.client.delete(`/transfers/${linked.body.id}`)).status).toBe(204);
    expect(await typeOf(owner.client, out.body.id)).toBe('EXPENSE');
    expect(await typeOf(owner.client, inn.body.id)).toBe('INCOME');
    expect((await owner.client.get(`/transactions/${out.body.id}`)).body.transfer).toBeNull();
  });

  it('validates direction, accounts and double links', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Out', '-10.00');
    const out2 = await addTx(owner.client, b, '2026-03-01', 'Out2', '-10.00');
    const inSame = await addTx(owner.client, a, '2026-03-01', 'In same account', '10.00');
    const inn = await addTx(owner.client, b, '2026-03-01', 'In', '10.00');

    const bothOut = await owner.client.post('/transfers', {
      fromTransactionId: out.body.id,
      toTransactionId: out2.body.id,
    });
    expect(bothOut.status).toBe(400);
    const sameAccount = await owner.client.post('/transfers', {
      fromTransactionId: out.body.id,
      toTransactionId: inSame.body.id,
    });
    expect(sameAccount.status).toBe(400);
    const wrongOrder = await owner.client.post('/transfers', {
      fromTransactionId: inn.body.id,
      toTransactionId: out.body.id,
    });
    expect(wrongOrder.status).toBe(400);

    expect(
      (
        await owner.client.post('/transfers', {
          fromTransactionId: out.body.id,
          toTransactionId: inn.body.id,
        })
      ).status,
    ).toBe(201);
    const again = await owner.client.post('/transfers', {
      fromTransactionId: out.body.id,
      toTransactionId: inn.body.id,
    });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_LINKED');
  });

  it('releases the link when one side is deleted', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Transfer', '-50.00');
    const inn = await addTx(owner.client, b, '2026-03-01', 'Transfer', '50.00');
    await detect(owner.client);
    expect(await typeOf(owner.client, inn.body.id)).toBe('TRANSFER');
    expect((await owner.client.delete(`/transactions/${out.body.id}`)).status).toBe(204);
    expect(await typeOf(owner.client, inn.body.id)).toBe('INCOME');
    expect((await owner.client.get('/transfers')).body.total).toBe(0);
  });

  it('does not let a transfer be categorized', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Transfer', '-50.00');
    await addTx(owner.client, b, '2026-03-01', 'Transfer', '50.00');
    await detect(owner.client);
    const cats = (await owner.client.get('/categories')).body.data as { id: string }[];
    const res = await owner.client.post(`/transactions/${out.body.id}/category`, {
      categoryId: cats[0]?.id,
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TRANSFER_NOT_CATEGORIZABLE');
  });
});

describe('transfer permissions and isolation', () => {
  it('keeps transfers invisible and untouchable across households', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Transfer', '-50.00');
    const inn = await addTx(owner.client, b, '2026-03-01', 'Transfer', '50.00');
    await detect(owner.client);
    const link = (await owner.client.get('/transfers')).body.data[0];

    const intruder = await signUp(t.app, { household: 'Intruder', name: 'Intruder' });
    expect((await intruder.client.get('/transfers')).body.total).toBe(0);
    expect((await intruder.client.delete(`/transfers/${link.id}`)).status).toBe(404);
    expect((await intruder.client.post(`/transfers/${link.id}/confirm`, {})).status).toBe(404);
    const forged = await intruder.client.post('/transfers', {
      fromTransactionId: out.body.id,
      toTransactionId: inn.body.id,
    });
    expect(forged.status).toBe(404);
    expect((await detect(intruder.client)).body).toEqual({
      confirmed: 0,
      suggested: 0,
      conversions: 0,
      ambiguous: 0,
    });
  });

  it("hides transfers that involve another member's private account", async () => {
    const { owner, mk } = await setup();
    const memberUser = await member(owner, 'MEMBER');
    const shared = await mk('Shared');
    const priv = await mk('Private', 'MKD', 'PRIVATE', memberUser.client);
    await addTx(memberUser.client, priv, '2026-03-01', 'Transfer', '-90.00');
    await addTx(owner.client, shared, '2026-03-01', 'Transfer', '90.00');

    expect((await detect(owner.client)).body).toEqual({
      confirmed: 0,
      suggested: 0,
      conversions: 0,
      ambiguous: 0,
    });
    // A plain member may not modify the owner's shared account, so nothing is linked for them either.
    expect((await detect(memberUser.client)).body).toEqual({
      confirmed: 0,
      suggested: 0,
      conversions: 0,
      ambiguous: 0,
    });
    expect((await owner.client.get('/transfers')).body.total).toBe(0);
  });

  it('viewers can read transfers but cannot detect, link or unlink', async () => {
    const { owner, mk } = await setup();
    const viewer = await member(owner, 'VIEWER');
    const a = await mk('A');
    const b = await mk('B');
    const out = await addTx(owner.client, a, '2026-03-01', 'Transfer', '-50.00');
    const inn = await addTx(owner.client, b, '2026-03-01', 'Transfer', '50.00');
    await detect(owner.client);
    const link = (await owner.client.get('/transfers')).body.data[0];

    expect((await viewer.client.get('/transfers')).body.total).toBe(1);
    expect((await detect(viewer.client)).status).toBe(403);
    expect((await viewer.client.delete(`/transfers/${link.id}`)).status).toBe(403);
    expect(
      (
        await viewer.client.post('/transfers', {
          fromTransactionId: out.body.id,
          toTransactionId: inn.body.id,
        })
      ).status,
    ).toBe(403);
  });

  it('the database rejects a transfer link that crosses households', async () => {
    const { owner, mk } = await setup();
    const a = await mk('A');
    const mine = await addTx(owner.client, a, '2026-03-01', 'Mine', '-10.00');
    const other = await signUp(t.app, { household: 'Other', name: 'Other' });
    const otherAccount = await mk('Theirs', 'MKD', 'SHARED', other.client);
    const theirs = await addTx(other.client, otherAccount, '2026-03-01', 'Theirs', '10.00');
    await expect(
      t.prisma.transferLink.create({
        data: {
          householdId: owner.householdId as string,
          fromTransactionId: mine.body.id,
          toTransactionId: theirs.body.id,
          status: 'CONFIRMED',
          confidence: 100,
          reason: 'forged',
          fromPreviousType: 'EXPENSE',
          toPreviousType: 'INCOME',
        },
      }),
    ).rejects.toThrow();
  });
});
