import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csv, xlsx, statementRows, type Cell } from './helpers/fixtures';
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

type Owner = Awaited<ReturnType<typeof signUp>>;

async function setup(options: { currency?: string; visibility?: string; name?: string } = {}) {
  const owner = await signUp(t.app, { household: 'Import Household', name: 'Owner' });
  const account = await owner.client.post('/accounts', {
    name: options.name ?? 'Main account',
    type: 'CHECKING',
    bankId,
    currency: options.currency ?? 'MKD',
    visibility: options.visibility ?? 'SHARED',
  });
  expect(account.status).toBe(201);
  return { owner, accountId: account.body.id as string };
}

const row = (
  date: string,
  description: string,
  amount: string,
  reference = '',
  currency = 'MKD',
): Cell[] => [date, description, amount, currency, reference];
const file = (rows: Cell[][]) => csv(statementRows(rows));

async function importFile(owner: Owner, accountId: string, buffer: Buffer, name = 'statement.csv') {
  const preview = await owner.client.upload(accountId, name, buffer);
  expect(preview.status).toBe(201);
  return preview.body as Record<string, any>;
}

async function commit(owner: Owner, batchId: string, body: Record<string, unknown> = {}) {
  return owner.client.post(`/imports/${batchId}/commit`, body);
}

const transactionCount = (accountId: string) =>
  t.prisma.transaction.count({ where: { accountId } });

describe('import workflow: upload, preview, commit', () => {
  it('previews a CSV without creating any transaction, then imports it on confirmation', async () => {
    const { owner, accountId } = await setup();
    const preview = await importFile(
      owner,
      accountId,
      file([
        row('31.01.2026', 'LIDL SKOPJE', '-1.250,50', 'R1'),
        row('01.02.2026', 'SALARY JANUARY', '60.000,00', 'R2'),
        row('02.02.2026', 'KAM MARKET', '-320,00', 'R3'),
      ]),
    );

    expect(preview).toMatchObject({
      status: 'PREVIEW',
      accountName: 'Main account',
      currency: 'MKD',
      originalFilename: 'statement.csv',
      fileFormat: 'csv',
      parserKey: 'generic',
      rowsDetected: 3,
      rowsValid: 3,
      rowsInvalid: 0,
      rowsDuplicate: 0,
      rowsNeedsReview: 0,
      periodFrom: '2026-01-31',
      periodTo: '2026-02-02',
      fileAlreadyImported: false,
      mapping: {
        date: 0,
        description: 1,
        amount: 2,
        currency: 3,
        reference: 4,
        dateFormat: 'auto',
        decimalSeparator: 'auto',
      },
    });
    expect(preview.fileHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await transactionCount(accountId)).toBe(0);
    expect((await owner.client.get('/transactions')).body.total).toBe(0);

    const rows = await owner.client.get(`/imports/${preview.id}/rows`);
    expect(rows.body.total).toBe(3);
    expect(rows.body.data[0]).toMatchObject({
      rowIndex: 2,
      decision: 'NEW',
      parsed: {
        transactionDate: '2026-01-31',
        description: 'LIDL SKOPJE',
        amount: '-1250.50',
        currency: 'MKD',
        type: 'EXPENSE',
        status: 'COMPLETED',
        bankReference: 'R1',
      },
      raw: ['31.01.2026', 'LIDL SKOPJE', '-1.250,50', 'MKD', 'R1'],
    });
    expect(rows.body.data[1].parsed).toMatchObject({ amount: '60000.00', type: 'INCOME' });

    const done = await commit(owner, preview.id);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({
      status: 'COMMITTED',
      rowsImported: 3,
      rowsSkippedDuplicate: 0,
      rowsInvalid: 0,
    });
    expect(done.body.committedAt).toBeTruthy();

    const list = await owner.client.get('/transactions?sort=date&dir=asc');
    expect(list.body.total).toBe(3);
    expect(
      list.body.data.map((tx: any) => [tx.transactionDate, tx.amount.amount, tx.type, tx.source]),
    ).toEqual([
      ['2026-01-31', '-1250.50', 'EXPENSE', 'IMPORT'],
      ['2026-02-01', '60000.00', 'INCOME', 'IMPORT'],
      ['2026-02-02', '-320.00', 'EXPENSE', 'IMPORT'],
    ]);
    expect(list.body.data[0]).toMatchObject({
      originalDescription: 'LIDL SKOPJE',
      bankReference: 'R1',
      importBatchId: preview.id,
      direction: 'OUTFLOW',
    });

    // The source rows survive and now point at the transactions they produced.
    const after = await owner.client.get(`/imports/${preview.id}/rows`);
    expect(after.body.data.every((r: any) => r.outcome === 'IMPORTED')).toBe(true);
    expect(after.body.data[0].raw).toEqual(['31.01.2026', 'LIDL SKOPJE', '-1.250,50', 'MKD', 'R1']);
    const stored = await t.prisma.importRow.findMany({ where: { batchId: preview.id } });
    expect(stored.every((r) => r.transactionId !== null)).toBe(true);
  });

  it('imports an XLSX workbook with real Excel dates and numbers', async () => {
    const { owner, accountId } = await setup();
    const buffer = await xlsx(
      statementRows([
        [new Date(Date.UTC(2026, 0, 31)) as never, 'LIDL SKOPJE', -1250.5, 'MKD', 'R1'],
        [new Date(Date.UTC(2026, 1, 1)) as never, 'SALARY', 60000, 'MKD', 'R2'],
      ]),
    );
    const preview = await importFile(owner, accountId, buffer, 'statement.xlsx');
    expect(preview).toMatchObject({
      fileFormat: 'xlsx',
      sheetName: 'Statement',
      rowsValid: 2,
      rowsInvalid: 0,
    });
    await commit(owner, preview.id);
    const list = await owner.client.get('/transactions?sort=date&dir=asc');
    expect(list.body.data.map((tx: any) => [tx.transactionDate, tx.amount.amount])).toEqual([
      ['2026-01-31', '-1250.50'],
      ['2026-02-01', '60000.00'],
    ]);
  });

  it('reports invalid rows with codes and imports only the valid ones', async () => {
    const { owner, accountId } = await setup();
    const preview = await importFile(
      owner,
      accountId,
      file([
        row('31.01.2026', 'GOOD ROW', '-10,00'),
        row('not a date', 'BAD DATE', '-10,00'),
        row('01.02.2026', '', '-10,00'),
        row('02.02.2026', 'BAD AMOUNT', 'abc'),
        row('03.02.2026', 'ZERO', '0,00'),
        row('04.02.2026', 'TOO PRECISE', '10,123'),
        row('05.02.2026', 'EUR ROW', '5,00', '', 'EUR'),
      ]),
    );
    expect(preview).toMatchObject({ rowsDetected: 7, rowsValid: 1, rowsInvalid: 6 });

    const invalid = await owner.client.get(`/imports/${preview.id}/rows?decision=INVALID`);
    const codes = invalid.body.data.map((r: any) => r.errors[0].code);
    expect(codes).toEqual([
      'INVALID_DATE',
      'MISSING_DESCRIPTION',
      'INVALID_AMOUNT',
      'ZERO_AMOUNT',
      'TOO_MANY_DECIMALS',
      'CURRENCY_MISMATCH',
    ]);
    expect(invalid.body.data[0].errors[0].message).toMatch(/not a recognised date/);
    expect(invalid.body.data[0].raw[1]).toBe('BAD DATE');

    const done = await commit(owner, preview.id);
    expect(done.body).toMatchObject({ rowsImported: 1, rowsInvalid: 6 });
    expect(await transactionCount(accountId)).toBe(1);
    const outcomes = await owner.client.get(`/imports/${preview.id}/rows?decision=INVALID`);
    expect(outcomes.body.data.every((r: any) => r.outcome === 'INVALID')).toBe(true);
  });

  it('asks for a column mapping when headers are not recognised, and re-parses with it', async () => {
    const { owner, accountId } = await setup();
    const buffer = csv([
      ['A', 'B', 'C'],
      ['31.01.2026', 'LIDL', '-5,00'],
      ['01.02.2026', 'SALARY', '100,00'],
    ]);
    const preview = await importFile(owner, accountId, buffer);
    expect(preview).toMatchObject({
      mapping: null,
      headers: ['A', 'B', 'C'],
      rowsValid: 0,
      rowsDetected: 2,
    });
    expect((await commit(owner, preview.id)).body.code).toBe('MAPPING_REQUIRED');

    const bad = await owner.client.patch(`/imports/${preview.id}/mapping`, {
      date: 0,
      description: 1,
      amount: 9,
    });
    expect(bad.status).toBe(400);
    expect(
      (await owner.client.patch(`/imports/${preview.id}/mapping`, { date: 0, description: 1 }))
        .status,
    ).toBe(400);

    const mapped = await owner.client.patch(`/imports/${preview.id}/mapping`, {
      date: 0,
      description: 1,
      amount: 2,
      decimalSeparator: ',',
    });
    expect(mapped.status).toBe(200);
    expect(mapped.body).toMatchObject({
      rowsValid: 2,
      rowsInvalid: 0,
      mapping: { amount: 2, decimalSeparator: ',' },
    });
    const rows = await owner.client.get(`/imports/${preview.id}/rows`);
    expect(rows.body.data.map((r: any) => r.raw)).toEqual([
      ['31.01.2026', 'LIDL', '-5,00'],
      ['01.02.2026', 'SALARY', '100,00'],
    ]);
    expect((await commit(owner, preview.id)).body.rowsImported).toBe(2);
  });

  it('supports separate debit and credit columns', async () => {
    const { owner, accountId } = await setup();
    const preview = await importFile(
      owner,
      accountId,
      csv([
        ['Date', 'Details', 'Debit', 'Credit'],
        ['31.01.2026', 'rent', '500,00', ''],
        ['01.02.2026', 'salary', '', '1500,00'],
      ]),
    );
    expect(preview.mapping).toMatchObject({ debit: 2, credit: 3 });
    await commit(owner, preview.id);
    const list = await owner.client.get('/transactions?sort=date&dir=asc');
    expect(list.body.data.map((tx: any) => tx.amount.amount)).toEqual(['-500.00', '1500.00']);
  });

  it('keeps currencies apart: nothing is converted, each account holds its own currency', async () => {
    const { owner, accountId: mkd } = await setup();
    const eur = (
      await owner.client.post('/accounts', {
        name: 'EUR account',
        type: 'SAVINGS',
        bankId,
        currency: 'EUR',
      })
    ).body.id as string;
    await commit(
      owner,
      (await importFile(owner, mkd, file([row('31.01.2026', 'A', '-100,00')]))).id,
    );
    await commit(
      owner,
      (
        await importFile(
          owner,
          eur,
          file([row('31.01.2026', 'A', '-100,00', '', 'EUR')]),
          'eur.csv',
        )
      ).id,
    );

    const all = await owner.client.get('/transactions');
    expect(
      all.body.data.map((tx: any) => `${tx.amount.amount} ${tx.amount.currency}`).sort(),
    ).toEqual(['-100.00 EUR', '-100.00 MKD']);
    expect((await owner.client.get('/transactions?currency=EUR')).body.total).toBe(1);

    // an EUR file into the MKD account is refused row by row
    const mismatch = await importFile(
      owner,
      mkd,
      file([row('01.02.2026', 'B', '-1,00', '', 'EUR')]),
      'wrong.csv',
    );
    expect(mismatch).toMatchObject({ rowsValid: 0, rowsInvalid: 1 });
  });

  it('lets the user cancel before confirming', async () => {
    const { owner, accountId } = await setup();
    const preview = await importFile(owner, accountId, file([row('31.01.2026', 'A', '-1,00')]));
    expect((await owner.client.delete(`/imports/${preview.id}`)).status).toBe(204);
    expect((await owner.client.get(`/imports/${preview.id}`)).body.status).toBe('CANCELLED');
    expect((await commit(owner, preview.id)).status).toBe(409);
    expect((await owner.client.delete(`/imports/${preview.id}`)).status).toBe(409);
    expect(await transactionCount(accountId)).toBe(0);
  });

  it('refuses to cancel or change an import that was already confirmed, and commit is idempotent', async () => {
    const { owner, accountId } = await setup();
    const preview = await importFile(owner, accountId, file([row('31.01.2026', 'A', '-1,00')]));
    await commit(owner, preview.id);
    expect((await commit(owner, preview.id)).body).toMatchObject({
      status: 'COMMITTED',
      rowsImported: 1,
    });
    expect((await owner.client.delete(`/imports/${preview.id}`)).status).toBe(409);
    expect(
      (
        await owner.client.patch(`/imports/${preview.id}/mapping`, {
          date: 0,
          description: 1,
          amount: 2,
        })
      ).status,
    ).toBe(409);
    expect(await transactionCount(accountId)).toBe(1);
  });
});

describe('import history', () => {
  it('records every batch with its counts, newest first, and filters by account', async () => {
    const { owner, accountId } = await setup();
    const second = (
      await owner.client.post('/accounts', {
        name: 'Second',
        type: 'CASH',
        bankId,
        currency: 'MKD',
      })
    ).body.id as string;
    const first = await importFile(
      owner,
      accountId,
      file([row('31.01.2026', 'A', '-1,00', 'R1'), row('bad', 'B', '-1,00')]),
      'first.csv',
    );
    await commit(owner, first.id);
    await importFile(owner, second, file([row('01.02.2026', 'C', '-2,00')]), 'second.csv'); // left as preview

    const history = await owner.client.get('/imports');
    expect(history.body.total).toBe(2);
    expect(history.body.data.map((b: any) => [b.originalFilename, b.status])).toEqual([
      ['second.csv', 'PREVIEW'],
      ['first.csv', 'COMMITTED'],
    ]);
    expect(history.body.data[1]).toMatchObject({
      accountName: 'Main account',
      rowsDetected: 2,
      rowsImported: 1,
      rowsInvalid: 1,
      rowsSkippedDuplicate: 0,
      fileHash: first.fileHash,
    });
    expect((await owner.client.get(`/imports?accountId=${second}`)).body.total).toBe(1);
    expect(
      (await owner.client.get('/imports?pageSize=1&page=2')).body.data[0].originalFilename,
    ).toBe('first.csv');
  });

  it('exposes available parsers, with the NLB parser scoped to what was verified', async () => {
    const { owner } = await setup();
    const formats = await owner.client.get('/imports/formats');
    const nlb = formats.body.data.find((p: any) => p.key === 'nlb-mk');
    expect(nlb).toMatchObject({ validated: true, bankCode: 'NLB_MK' });
    expect(nlb.note).toContain('one real export');
    expect(formats.body.data.find((p: any) => p.key === 'generic').validated).toBe(true);
  });
});

describe('file validation through the API', () => {
  it('rejects unsupported types, wrong content, empty files and oversized files with clear errors', async () => {
    const { owner, accountId } = await setup();
    const bad = async (name: string, body: Buffer, status: number, code: string) => {
      const res = await owner.client.upload(accountId, name, body);
      expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(status);
      expect(res.body.code).toBe(code);
      expect(res.headers['content-type']).toContain('problem+json');
    };
    await bad('statement.pdf', Buffer.from('%PDF-1.4'), 415, 'UNSUPPORTED_FILE_TYPE');
    await bad('statement.xlsm', Buffer.from('x'), 415, 'UNSUPPORTED_FILE_TYPE');
    await bad(
      'statement.xls',
      Buffer.from('<html>not excel</html>'.padEnd(600)),
      415,
      'CONTENT_MISMATCH',
    );
    await bad('statement.csv', Buffer.alloc(0), 400, 'FILE_EMPTY');
    await bad('statement.xlsx', Buffer.from('Date,Amount\n1,2\n'), 415, 'CONTENT_MISMATCH');
    await bad('statement.csv', Buffer.from([0, 1, 2, 3]), 415, 'CONTENT_MISMATCH');
    await bad('statement.csv', Buffer.from('1,2,3\n4,5,6\n7,8,9\n'), 422, 'HEADER_NOT_FOUND');
    await bad('statement.csv', csv(statementRows([])), 422, 'NO_DATA');

    const small = createTestApp({ IMPORT_MAX_BYTES: '2048', IMPORT_MAX_ROWS: '10' });
    try {
      const client = new TestClient(small.app);
      await client.login(owner.email);
      const tooBig = await client.upload(accountId, 'big.csv', Buffer.alloc(4096, 97));
      expect(tooBig.status).toBe(413);
      const manyRows = await client.upload(
        accountId,
        'rows.csv',
        csv(
          statementRows(Array.from({ length: 11 }, (_, i) => row('01.01.2026', `r${i}`, '-1,00'))),
        ),
      );
      expect(manyRows.status).toBe(422);
      expect(manyRows.body.code).toBe('TOO_MANY_ROWS');
    } finally {
      await small.close();
    }
  });

  it('requires the file as an octet-stream body and a valid query', async () => {
    const { owner, accountId } = await setup();
    const asJson = await owner.client.agent
      .post(`/api/v1/imports?accountId=${accountId}&filename=a.csv`)
      .set('X-CSRF-Token', owner.client.csrf)
      .send({ not: 'a file' });
    expect(asJson.status).toBe(415);
    expect(asJson.body.code).toBe('UNSUPPORTED_CONTENT_TYPE');
    expect((await owner.client.upload('not-a-uuid', 'a.csv', file([]))).status).toBe(400);
    const extra = await owner.client.agent
      .post(`/api/v1/imports?accountId=${accountId}&filename=a.csv&householdId=x`)
      .set('X-CSRF-Token', owner.client.csrf)
      .set('Content-Type', 'application/octet-stream')
      .send(file([]));
    expect(extra.status).toBe(400);
  });

  it('never stores the uploaded file or echoes file contents in error responses or the audit trail', async () => {
    const { owner, accountId } = await setup();
    const secret = 'SYNTHETIC-SECRET-MARKER-9317';
    const preview = await importFile(owner, accountId, file([row('31.01.2026', secret, '-1,00')]));
    await commit(owner, preview.id);
    const bad = await owner.client.upload(accountId, 'x.csv', Buffer.from(`${secret}\n`));
    expect(JSON.stringify(bad.body)).not.toContain(secret);
    const logs = await t.prisma.auditLog.findMany();
    expect(JSON.stringify(logs)).not.toContain(secret);
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['imports.uploaded', 'imports.committed']),
    );
  });

  it("rejects importing into inactive accounts, other members' accounts, and as a viewer", async () => {
    const { owner, accountId } = await setup();
    await owner.client.patch(`/accounts/${accountId}`, { isArchived: true });
    const res = await owner.client.upload(
      accountId,
      'a.csv',
      file([row('31.01.2026', 'A', '-1,00')]),
    );
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ACCOUNT_INACTIVE');
    await owner.client.patch(`/accounts/${accountId}`, { isArchived: false });

    const invited = await owner.client.post('/members/invitations', {
      email: 'viewer@example.test',
      role: 'VIEWER',
    });
    const viewer = await signUp(t.app, { email: 'viewer@example.test' });
    await viewer.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    expect(
      (await viewer.client.upload(accountId, 'a.csv', file([row('31.01.2026', 'A', '-1,00')])))
        .status,
    ).toBe(403);
    expect((await viewer.client.get('/imports')).status).toBe(200);
  });
});
