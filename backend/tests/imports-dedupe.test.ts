import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csv, type Cell } from './helpers/fixtures';
import { createTestApp, firstBankId, resetDatabase, signUp, type TestApp } from './helpers/testApp';

/**
 * Duplicate detection is the riskiest part of the import engine, so every scenario from the brief has
 * its own end-to-end test against the real database.
 */

let t: TestApp;
let bankId: string;
beforeAll(async () => {
  t = createTestApp();
  bankId = await firstBankId(t.prisma);
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.prisma));

type Owner = Awaited<ReturnType<typeof signUp>>;

async function setup(visibility = 'SHARED') {
  const owner = await signUp(t.app, { household: 'Dedupe Household', name: 'Owner' });
  const account = await owner.client.post('/accounts', {
    name: 'Main',
    type: 'CHECKING',
    bankId,
    currency: 'MKD',
    visibility,
  });
  return { owner, accountId: account.body.id as string };
}

const row = (
  date: string,
  description: string,
  amount: string,
  reference = '',
  status = '',
): Cell[] => [date, description, amount, 'MKD', reference, status];
const HEADERS = ['Date', 'Description', 'Amount', 'Currency', 'Reference', 'Status'];
const file = (rows: Cell[][]) => csv([HEADERS, ...rows]);

async function upload(owner: Owner, accountId: string, rows: Cell[][], name = 'f.csv') {
  const res = await owner.client.upload(accountId, name, file(rows));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Record<string, any>;
}

async function importRows(owner: Owner, accountId: string, rows: Cell[][], name?: string) {
  const preview = await upload(owner, accountId, rows, name);
  const done = await owner.client.post(`/imports/${preview.id}/commit`, { confirmReimport: true });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return { preview, done: done.body as Record<string, any> };
}

const txs = (accountId: string) =>
  t.prisma.transaction.findMany({
    where: { accountId },
    orderBy: [{ transactionDate: 'asc' }, { createdAt: 'asc' }],
  });

describe('same file twice', () => {
  it('is recognised by its hash, needs explicit confirmation, and never creates duplicate transactions', async () => {
    const { owner, accountId } = await setup();
    const rows = [row('10.01.2026', 'LIDL', '-100,00'), row('11.01.2026', 'KAM', '-50,00')];
    const first = await importRows(owner, accountId, rows, 'jan.csv');
    expect(first.done.rowsImported).toBe(2);

    const again = await upload(owner, accountId, rows, 'jan-copy.csv');
    expect(again.fileAlreadyImported).toBe(true);
    expect(again).toMatchObject({ rowsDetected: 2, rowsDuplicate: 2, rowsValid: 2 });
    const blocked = await owner.client.post(`/imports/${again.id}/commit`, {});
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('FILE_ALREADY_IMPORTED');

    const forced = await owner.client.post(`/imports/${again.id}/commit`, {
      confirmReimport: true,
    });
    expect(forced.body).toMatchObject({ rowsImported: 0, rowsSkippedDuplicate: 2 });
    expect(await txs(accountId)).toHaveLength(2);
  });

  it('treats the same content under another file name as the same file', async () => {
    const { owner, accountId } = await setup();
    const rows = [row('10.01.2026', 'LIDL', '-100,00')];
    await importRows(owner, accountId, rows, 'a.csv');
    const again = await upload(owner, accountId, rows, 'completely-different-name.csv');
    expect(again.fileAlreadyImported).toBe(true);
  });
});

describe('overlapping exports', () => {
  it('imports only the rows that are new when date ranges overlap', async () => {
    const { owner, accountId } = await setup();
    const days = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) =>
        row(
          `${String(from + i).padStart(2, '0')}.01.2026`,
          `PURCHASE ${from + i}`,
          `-${10 + from + i},00`,
        ),
      );

    await importRows(owner, accountId, days(1, 10), 'first.csv');
    const second = await upload(owner, accountId, days(6, 15), 'second.csv');
    expect(second).toMatchObject({ rowsDetected: 10, rowsDuplicate: 5, rowsNeedsReview: 0 });
    const done = await owner.client.post(`/imports/${second.id}/commit`, {});
    expect(done.body).toMatchObject({ rowsImported: 5, rowsSkippedDuplicate: 5 });
    expect(await txs(accountId)).toHaveLength(15);
  });

  it('is order-independent: importing the later export first gives the same final set', async () => {
    const { owner, accountId } = await setup();
    const a = [
      row('01.01.2026', 'A', '-1,00'),
      row('02.01.2026', 'B', '-2,00'),
      row('03.01.2026', 'C', '-3,00'),
    ];
    const b = [
      row('02.01.2026', 'B', '-2,00'),
      row('03.01.2026', 'C', '-3,00'),
      row('04.01.2026', 'D', '-4,00'),
    ];
    await importRows(owner, accountId, b, 'b.csv');
    await importRows(owner, accountId, a, 'a.csv');
    expect((await txs(accountId)).map((x) => x.description)).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('legitimate identical transactions', () => {
  it('keeps two identical purchases on the same day, and does not duplicate them on re-import', async () => {
    const { owner, accountId } = await setup();
    const rows = [
      row('10.01.2026', 'COFFEE SHOP', '-120,00'),
      row('10.01.2026', 'COFFEE SHOP', '-120,00'),
      row('11.01.2026', 'OTHER', '-5,00'),
    ];
    const first = await importRows(owner, accountId, rows, 'a.csv');
    expect(first.done.rowsImported).toBe(3);
    const stored = await txs(accountId);
    expect(
      stored
        .filter((x) => x.description === 'COFFEE SHOP')
        .map((x) => x.fingerprintSeq)
        .sort(),
    ).toEqual([1, 2]);

    const again = await importRows(owner, accountId, rows, 'b.csv');
    expect(again.done).toMatchObject({ rowsImported: 0, rowsSkippedDuplicate: 3 });
    expect(await txs(accountId)).toHaveLength(3);
  });

  it('adds only the extra occurrence when a later export shows one more identical purchase', async () => {
    const { owner, accountId } = await setup();
    await importRows(owner, accountId, [row('10.01.2026', 'COFFEE SHOP', '-120,00')], 'a.csv');
    const later = await importRows(
      owner,
      accountId,
      [row('10.01.2026', 'COFFEE SHOP', '-120,00'), row('10.01.2026', 'COFFEE SHOP', '-120,00')],
      'b.csv',
    );
    expect(later.done).toMatchObject({ rowsImported: 1, rowsSkippedDuplicate: 1 });
    expect(await txs(accountId)).toHaveLength(2);
  });

  it('keeps identical-looking rows that carry different bank references', async () => {
    const { owner, accountId } = await setup();
    const rows = [
      row('10.01.2026', 'COFFEE SHOP', '-120,00', 'REF-1'),
      row('10.01.2026', 'COFFEE SHOP', '-120,00', 'REF-2'),
    ];
    expect((await importRows(owner, accountId, rows, 'a.csv')).done.rowsImported).toBe(2);
    expect((await importRows(owner, accountId, rows, 'b.csv')).done).toMatchObject({
      rowsImported: 0,
      rowsSkippedDuplicate: 2,
    });
  });
});

describe('bank references', () => {
  it('skips a re-exported transaction even when its description text changed', async () => {
    const { owner, accountId } = await setup();
    await importRows(
      owner,
      accountId,
      [row('10.01.2026', 'LIDL SKOPJE 0042', '-100,00', 'REF-1')],
      'a.csv',
    );
    const res = await upload(
      owner,
      accountId,
      [row('10.01.2026', 'Lidl Skopje', '-100,00', 'REF-1')],
      'b.csv',
    );
    expect(res).toMatchObject({ rowsDuplicate: 1, rowsNeedsReview: 0 });
  });

  it('sends a changed amount for a known reference to review, and the user decides', async () => {
    const { owner, accountId } = await setup();
    await importRows(owner, accountId, [row('10.01.2026', 'LIDL', '-100,00', 'REF-1')], 'a.csv');
    const preview = await upload(
      owner,
      accountId,
      [row('10.01.2026', 'LIDL', '-110,00', 'REF-1')],
      'b.csv',
    );
    expect(preview).toMatchObject({ rowsNeedsReview: 1, unresolvedReviewRows: 1 });
    const review = (await owner.client.get(`/imports/${preview.id}/rows?decision=NEEDS_REVIEW`))
      .body.data[0];
    expect(review).toMatchObject({ reviewReason: 'REFERENCE_CONFLICT', resolution: null });
    expect(review.matchedTransactionId).toBeTruthy();

    const blocked = await owner.client.post(`/imports/${preview.id}/commit`, {});
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('REVIEW_REQUIRED');

    // UPDATE_EXISTING is not offered for a reference conflict
    expect(
      (
        await owner.client.patch(`/imports/${preview.id}/rows/${review.id}`, {
          resolution: 'UPDATE_EXISTING',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await owner.client.patch(`/imports/${preview.id}/rows/${review.id}`, {
          resolution: 'IMPORT_AS_NEW',
        })
      ).body.resolution,
    ).toBe('IMPORT_AS_NEW');
    const done = await owner.client.post(`/imports/${preview.id}/commit`, {});
    expect(done.body).toMatchObject({ rowsImported: 1 });
    const stored = await txs(accountId);
    expect(stored).toHaveLength(2);
    // the unique reference stays on the original; the new row keeps it as a plain external reference
    expect(stored.map((x) => [x.bankReference, x.externalReference])).toEqual([
      ['REF-1', null],
      [null, 'REF-1'],
    ]);
  });

  it('lets the user skip a conflicting row instead', async () => {
    const { owner, accountId } = await setup();
    await importRows(owner, accountId, [row('10.01.2026', 'LIDL', '-100,00', 'REF-1')], 'a.csv');
    const preview = await upload(
      owner,
      accountId,
      [row('10.01.2026', 'LIDL', '-110,00', 'REF-1')],
      'b.csv',
    );
    const review = (await owner.client.get(`/imports/${preview.id}/rows?decision=NEEDS_REVIEW`))
      .body.data[0];
    await owner.client.patch(`/imports/${preview.id}/rows/${review.id}`, { resolution: 'SKIP' });
    expect((await owner.client.post(`/imports/${preview.id}/commit`, {})).body).toMatchObject({
      rowsImported: 0,
      rowsSkippedByUser: 1,
    });
    expect(await txs(accountId)).toHaveLength(1);
  });

  it('flags a reference repeated inside one file instead of importing it twice', async () => {
    const { owner, accountId } = await setup();
    const res = await upload(owner, accountId, [
      row('10.01.2026', 'A', '-1,00', 'REF-1'),
      row('11.01.2026', 'B', '-2,00', 'REF-1'),
    ]);
    expect(res).toMatchObject({ rowsDuplicate: 1 });
    expect((await owner.client.post(`/imports/${res.id}/commit`, {})).body).toMatchObject({
      rowsImported: 1,
      rowsSkippedDuplicate: 1,
    });
  });
});

describe('pending transactions that later complete', () => {
  const mapStatus = (owner: Owner, id: string) =>
    owner.client.patch(`/imports/${id}/mapping`, {
      date: 0,
      description: 1,
      amount: 2,
      currency: 3,
      reference: 4,
      status: 5,
    });

  async function importPending(owner: Owner, accountId: string) {
    const preview = await upload(
      owner,
      accountId,
      [row('10.01.2026', 'LIDL SKOPJE CARD', '-100,00', '', 'Pending')],
      'pending.csv',
    );
    expect(preview.mapping.status).toBe(5);
    await owner.client.post(`/imports/${preview.id}/commit`, {});
    expect((await txs(accountId))[0]?.status).toBe('PENDING');
  }

  it('offers to complete the pending transaction instead of importing a second copy', async () => {
    const { owner, accountId } = await setup();
    await importPending(owner, accountId);

    const preview = await upload(
      owner,
      accountId,
      [row('12.01.2026', 'LIDL SKOPJE', '-100,00', '', 'Booked')],
      'booked.csv',
    );
    expect(preview).toMatchObject({ rowsNeedsReview: 1, rowsDuplicate: 0 });
    const review = (await owner.client.get(`/imports/${preview.id}/rows?decision=NEEDS_REVIEW`))
      .body.data[0];
    expect(review.reviewReason).toBe('PENDING_COMPLETION');

    await owner.client.patch(`/imports/${preview.id}/rows/${review.id}`, {
      resolution: 'UPDATE_EXISTING',
    });
    const done = await owner.client.post(`/imports/${preview.id}/commit`, {});
    expect(done.body).toMatchObject({ rowsImported: 0, rowsUpdated: 1 });
    const stored = await txs(accountId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      status: 'COMPLETED',
      originalDescription: 'LIDL SKOPJE CARD',
    });
    const rows = await t.prisma.importRow.findMany({ where: { batchId: preview.id } });
    expect(rows[0]).toMatchObject({ outcome: 'UPDATED_EXISTING', transactionId: stored[0]?.id });
  });

  it('can import the completed row as a separate transaction, or skip it', async () => {
    const { owner, accountId } = await setup();
    await importPending(owner, accountId);
    const preview = await upload(
      owner,
      accountId,
      [row('12.01.2026', 'LIDL SKOPJE', '-100,00', '', 'Booked')],
      'booked.csv',
    );
    const review = (await owner.client.get(`/imports/${preview.id}/rows?decision=NEEDS_REVIEW`))
      .body.data[0];
    await owner.client.patch(`/imports/${preview.id}/rows/${review.id}`, {
      resolution: 'IMPORT_AS_NEW',
    });
    expect((await owner.client.post(`/imports/${preview.id}/commit`, {})).body.rowsImported).toBe(
      1,
    );
    expect(await txs(accountId)).toHaveLength(2);
  });

  it('does not offer a completion when the pending row is unrelated or far away', async () => {
    const { owner, accountId } = await setup();
    await importPending(owner, accountId);
    const far = await upload(
      owner,
      accountId,
      [row('25.01.2026', 'LIDL SKOPJE', '-100,00', '', 'Booked')],
      'far.csv',
    );
    expect(far.rowsNeedsReview).toBe(0);
    const other = await upload(
      owner,
      accountId,
      [row('11.01.2026', 'SALARY PAYMENT', '-100,00', '', 'Booked')],
      'other.csv',
    );
    expect(other.rowsNeedsReview).toBe(0);
    void mapStatus;
  });
});

describe('refunds and reversals', () => {
  it('imports a refund of the same amount and description as its own transaction', async () => {
    const { owner, accountId } = await setup();
    await importRows(owner, accountId, [row('10.01.2026', 'SHOP XYZ', '-100,00')], 'purchase.csv');
    const refund = await upload(
      owner,
      accountId,
      [row('10.01.2026', 'SHOP XYZ', '100,00')],
      'refund.csv',
    );
    expect(refund).toMatchObject({ rowsDuplicate: 0, rowsNeedsReview: 0, rowsValid: 1 });
    await owner.client.post(`/imports/${refund.id}/commit`, {});
    const stored = await txs(accountId);
    expect(stored.map((x) => [x.type, x.amount.toFixed(2)])).toEqual([
      ['EXPENSE', '-100.00'],
      ['INCOME', '100.00'],
    ]);
  });

  it('imports a reversal on a later date', async () => {
    const { owner, accountId } = await setup();
    await importRows(
      owner,
      accountId,
      [row('10.01.2026', 'SHOP XYZ', '-100,00', 'REF-1')],
      'purchase.csv',
    );
    const res = await importRows(
      owner,
      accountId,
      [row('12.01.2026', 'REVERSAL SHOP XYZ', '100,00', 'REF-2')],
      'reversal.csv',
    );
    expect(res.done.rowsImported).toBe(1);
  });
});

describe('probable duplicates are reviewed, never silently dropped', () => {
  it('flags same day, same amount and a near-identical description from a different source', async () => {
    const { owner, accountId } = await setup();
    await t.prisma.transaction.create({
      data: {
        householdId: owner.householdId!,
        accountId,
        type: 'EXPENSE',
        direction: 'OUTFLOW',
        amount: '-100.00',
        currency: 'MKD',
        transactionDate: new Date('2026-01-10T00:00:00Z'),
        description: 'LIDL SKOPJE',
        originalDescription: 'LIDL SKOPJE',
        fingerprint: 'a'.repeat(64),
        source: 'MANUAL',
      },
    });
    const preview = await upload(owner, accountId, [
      row('10.01.2026', 'LIDL SKOPJE 0042', '-100,00'),
    ]);
    expect(preview.rowsNeedsReview).toBe(1);
    const review = (await owner.client.get(`/imports/${preview.id}/rows?decision=NEEDS_REVIEW`))
      .body.data[0];
    expect(review.reviewReason).toBe('POSSIBLE_DUPLICATE');
    await owner.client.patch(`/imports/${preview.id}/rows/${review.id}`, {
      resolution: 'IMPORT_AS_NEW',
    });
    expect((await owner.client.post(`/imports/${preview.id}/commit`, {})).body.rowsImported).toBe(
      1,
    );
    expect(await txs(accountId)).toHaveLength(2);
  });

  it('only allows resolving rows that are flagged for review', async () => {
    const { owner, accountId } = await setup();
    const preview = await upload(owner, accountId, [row('10.01.2026', 'A', '-1,00')]);
    const rows = (await owner.client.get(`/imports/${preview.id}/rows`)).body.data;
    const res = await owner.client.patch(`/imports/${preview.id}/rows/${rows[0].id}`, {
      resolution: 'SKIP',
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ROW_NOT_REVIEWABLE');
  });
});

describe('transactions the user deleted', () => {
  it('are recognised on re-import and not silently resurrected', async () => {
    const { owner, accountId } = await setup();
    const rows = [
      row('10.01.2026', 'LIDL', '-100,00', 'REF-1'),
      row('11.01.2026', 'KAM', '-50,00'),
    ];
    await importRows(owner, accountId, rows, 'a.csv');
    const list = (await owner.client.get('/transactions')).body.data as { id: string }[];
    for (const tx of list)
      expect((await owner.client.delete(`/transactions/${tx.id}`)).status).toBe(204);
    expect((await owner.client.get('/transactions')).body.total).toBe(0);

    const again = await importRows(owner, accountId, rows, 'b.csv');
    expect(again.done).toMatchObject({ rowsImported: 0, rowsSkippedDuplicate: 2 });
    expect((await owner.client.get('/transactions')).body.total).toBe(0);
  });
});

describe('concurrent imports', () => {
  it('never create duplicates when two batches with the same rows are committed at the same time', async () => {
    const { owner, accountId } = await setup();
    const rows = Array.from({ length: 30 }, (_, i) =>
      row(
        `${String((i % 28) + 1).padStart(2, '0')}.01.2026`,
        `PURCHASE ${i}`,
        `-${10 + i},00`,
        i % 2 === 0 ? `REF-${i}` : '',
      ),
    );
    // both previews are computed while the account is still empty, so both think every row is new
    const a = await upload(owner, accountId, rows, 'a.csv');
    const b = await upload(owner, accountId, rows, 'b.csv');
    expect(a.rowsDuplicate).toBe(0);
    expect(b.rowsDuplicate).toBe(0);

    const [ra, rb] = await Promise.all([
      owner.client.post(`/imports/${a.id}/commit`, { confirmReimport: true }),
      owner.client.post(`/imports/${b.id}/commit`, { confirmReimport: true }),
    ]);
    expect([ra.status, rb.status]).toEqual([200, 200]);
    expect(ra.body.rowsImported + rb.body.rowsImported).toBe(30);
    expect(ra.body.rowsSkippedDuplicate + rb.body.rowsSkippedDuplicate).toBe(30);
    expect(await txs(accountId)).toHaveLength(30);
  });

  it('commits one batch only once when the same commit is sent twice at the same time', async () => {
    const { owner, accountId } = await setup();
    const preview = await upload(owner, accountId, [
      row('10.01.2026', 'A', '-1,00', 'R1'),
      row('11.01.2026', 'B', '-2,00'),
    ]);
    const results = await Promise.all([
      owner.client.post(`/imports/${preview.id}/commit`, {}),
      owner.client.post(`/imports/${preview.id}/commit`, {}),
      owner.client.post(`/imports/${preview.id}/commit`, {}),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(results.every((r) => r.body.status === 'COMMITTED' && r.body.rowsImported === 2)).toBe(
      true,
    );
    expect(await txs(accountId)).toHaveLength(2);
    const audits = await t.prisma.auditLog.count({ where: { action: 'imports.committed' } });
    expect(audits).toBe(1);
  });

  it('keeps identical rows distinct when the same legitimate purchases arrive in two concurrent files', async () => {
    const { owner, accountId } = await setup();
    const rows = [row('10.01.2026', 'COFFEE', '-120,00'), row('10.01.2026', 'COFFEE', '-120,00')];
    const a = await upload(owner, accountId, rows, 'a.csv');
    const b = await upload(owner, accountId, rows, 'b.csv');
    await Promise.all([
      owner.client.post(`/imports/${a.id}/commit`, { confirmReimport: true }),
      owner.client.post(`/imports/${b.id}/commit`, { confirmReimport: true }),
    ]);
    const stored = await txs(accountId);
    expect(stored).toHaveLength(2);
    expect(stored.map((x) => x.fingerprintSeq).sort()).toEqual([1, 2]);
  });
});

describe('database-level protection', () => {
  const base = (householdId: string, accountId: string) => ({
    householdId,
    accountId,
    type: 'EXPENSE' as const,
    direction: 'OUTFLOW' as const,
    amount: '-10.00',
    currency: 'MKD',
    transactionDate: new Date('2026-01-10T00:00:00Z'),
    description: 'X',
    originalDescription: 'X',
    fingerprint: 'b'.repeat(64),
    source: 'IMPORT' as const,
  });

  it('rejects inconsistent money data and duplicates even if the application layer is bypassed', async () => {
    const { owner, accountId } = await setup();
    const hh = owner.householdId!;
    await expect(
      t.prisma.transaction.create({ data: { ...base(hh, accountId), amount: '10.00' } }),
    ).rejects.toThrow(); // sign vs direction
    await expect(
      t.prisma.transaction.create({ data: { ...base(hh, accountId), type: 'INCOME' } }),
    ).rejects.toThrow(); // type vs sign
    await expect(
      t.prisma.transaction.create({
        data: { ...base(hh, accountId), amount: '0', direction: 'INFLOW' },
      }),
    ).rejects.toThrow();
    await expect(
      t.prisma.transaction.create({ data: { ...base(hh, accountId), currency: 'mkd' } }),
    ).rejects.toThrow();
    await expect(
      t.prisma.transaction.create({ data: { ...base(hh, accountId), fingerprint: 'nothex' } }),
    ).rejects.toThrow();

    await t.prisma.transaction.create({ data: base(hh, accountId) });
    await expect(t.prisma.transaction.create({ data: base(hh, accountId) })).rejects.toThrow(); // same fingerprint + seq
    await t.prisma.transaction.create({ data: { ...base(hh, accountId), fingerprintSeq: 2 } });

    await t.prisma.transaction.create({
      data: { ...base(hh, accountId), fingerprint: 'c'.repeat(64), bankReference: 'R' },
    });
    await expect(
      t.prisma.transaction.create({
        data: { ...base(hh, accountId), fingerprint: 'd'.repeat(64), bankReference: 'R' },
      }),
    ).rejects.toThrow(); // same reference
  });

  it('refuses an account from another household', async () => {
    const { owner, accountId } = await setup();
    const other = await signUp(t.app, { household: 'Other' });
    await expect(
      t.prisma.transaction.create({ data: base(other.householdId!, accountId) }),
    ).rejects.toThrow();
    void owner;
  });
});
