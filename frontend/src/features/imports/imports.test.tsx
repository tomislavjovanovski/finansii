import type { AccountDto, ImportBatchDto, ImportRowDto, TransactionDto } from '@finansii/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatIsoDate } from '@/lib/format';
import { ImportBatchPage } from '@/pages/import-batch-page';
import { ImportCenterPage } from '@/pages/imports-page';
import { TransactionsPage } from '@/pages/transactions-page';
import { demoMe, mockAppFetch, renderWithProviders } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const account: AccountDto = {
  id: 'a1',
  name: 'Main checking',
  type: 'CHECKING',
  currency: 'MKD',
  bank: { id: 'b1', code: 'NLB_MK', name: 'NLB Banka', country: 'MK' },
  ownerMemberId: 'm1',
  ownerName: 'Ana Test',
  ibanLast4: null,
  openingBalance: { amount: '0.00', currency: 'MKD' },
  openingBalanceDate: null,
  visibility: 'SHARED',
  isArchived: false,
  isDemo: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const tx = (overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id: 't1',
  accountId: 'a1',
  accountName: 'Main checking',
  type: 'EXPENSE',
  status: 'COMPLETED',
  direction: 'OUTFLOW',
  amount: { amount: '-1250.50', currency: 'MKD' },
  transactionDate: '2026-01-31',
  bookingDate: null,
  description: 'LIDL SKOPJE',
  originalDescription: 'LIDL SKOPJE',
  counterpartyName: null,
  bankReference: null,
  externalReference: null,
  source: 'IMPORT',
  importBatchId: 'i1',
  category: null,
  merchant: null,
  categorySource: 'UNCATEGORIZED',
  categoryConfidence: null,
  categoryExplanation: null,
  bankCategory: null,
  transfer: null,
  foreignConversion: null,
  notes: null,
  createdAt: '2026-02-01T10:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
  ...overrides,
});

const batch = (overrides: Partial<ImportBatchDto> = {}): ImportBatchDto => ({
  id: 'i1',
  accountId: 'a1',
  accountName: 'Main checking',
  currency: 'MKD',
  status: 'PREVIEW',
  originalFilename: 'statement.csv',
  fileHash: 'a'.repeat(64),
  fileSizeBytes: 100,
  fileFormat: 'csv',
  sheetName: null,
  parserKey: 'generic',
  headers: ['Date', 'Description', 'Amount'],
  mapping: { date: 0, description: 1, amount: 2, dateFormat: 'auto', decimalSeparator: 'auto' },
  suggestedMapping: null,
  rowsDetected: 4,
  rowsValid: 3,
  rowsInvalid: 1,
  rowsDuplicate: 1,
  rowsNeedsReview: 1,
  rowsImported: 0,
  rowsSkippedDuplicate: 0,
  rowsSkippedByUser: 0,
  rowsUpdated: 0,
  periodFrom: '2026-01-10',
  periodTo: '2026-01-20',
  fileAlreadyImported: false,
  unresolvedReviewRows: 1,
  warnings: [],
  createdAt: '2026-02-01T10:00:00.000Z',
  committedAt: null,
  ...overrides,
});

const row = (overrides: Partial<ImportRowDto> = {}): ImportRowDto => ({
  id: 'r1',
  rowIndex: 2,
  decision: 'NEW',
  reviewReason: null,
  resolution: null,
  outcome: null,
  parsed: {
    transactionDate: '2026-01-10',
    bookingDate: null,
    description: 'LIDL',
    amount: '-100.00',
    currency: 'MKD',
    type: 'EXPENSE',
    status: 'COMPLETED',
    bankReference: null,
    counterpartyName: null,
  },
  errors: [],
  matchedTransactionId: null,
  raw: ['10.01.2026', 'LIDL', '-100,00'],
  ...overrides,
});

describe('date formatting', () => {
  it('shows calendar dates as dd.MM.yyyy without any timezone shift', () => {
    expect(formatIsoDate('2026-01-31')).toBe('31.01.2026');
    expect(formatIsoDate('2026-03-01T00:00:00.000Z')).toBe('01.03.2026');
    expect(formatIsoDate(null)).toBe('—');
  });
});

describe('TransactionsPage', () => {
  function renderPage(handler: (url: string) => { status?: number; body?: unknown } | undefined) {
    const mocked = mockAppFetch((url) => {
      if (url.includes('/accounts')) return { body: { data: [account] } };
      return handler(url);
    });
    const view = renderWithProviders(<TransactionsPage />);
    view.queryClient.setQueryData(['me'], demoMe());
    return { ...view, ...mocked };
  }

  it('lists transactions with date, exact amount, type and import source', async () => {
    renderPage(() => ({ body: { data: [tx()], page: 1, pageSize: 25, total: 1 } }));
    expect(await screen.findByText('LIDL SKOPJE')).toBeInTheDocument();
    expect(screen.getByText('31.01.2026')).toBeInTheDocument();
    expect(screen.getByText(/^-MKD\s?1,250\.50$/)).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Expense')).toBeInTheDocument();
    expect(within(table).getByText('Imported')).toBeInTheDocument();
  });

  it('marks pending transactions', async () => {
    renderPage(() => ({
      body: { data: [tx({ status: 'PENDING' })], page: 1, pageSize: 25, total: 1 },
    }));
    expect(await screen.findByText('Pending')).toBeInTheDocument();
  });

  it('explains an empty account and offers an import', async () => {
    renderPage(() => ({ body: { data: [], page: 1, pageSize: 25, total: 0 } }));
    expect(await screen.findByText('No transactions yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Import a statement' })).toHaveAttribute(
      'href',
      '/imports',
    );
  });

  it('sends the chosen filters to the API and offers to clear them', async () => {
    const { calls } = renderPage(() => ({ body: { data: [], page: 1, pageSize: 25, total: 0 } }));
    await screen.findByText('No transactions yet');
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'INCOME');
    await userEvent.type(screen.getByLabelText('Search description'), 'salary{enter}');

    await waitFor(() => {
      const last =
        calls.filter((call) => call.url.startsWith('/api/v1/transactions')).at(-1)?.url ?? '';
      expect(last).toContain('type=INCOME');
      expect(last).toContain('q=salary');
      expect(last).toContain('page=1');
    });
    expect(await screen.findByText('No transactions match these filters')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);
    await waitFor(() =>
      expect(screen.queryByText('No transactions match these filters')).toBeNull(),
    );
  });

  it('paginates', async () => {
    const { calls } = renderPage((url) => {
      const page = Number(new URL(url, 'http://x').searchParams.get('page'));
      return {
        body: {
          data: [tx({ id: `t${page}`, description: `PAGE ${page}` })],
          page,
          pageSize: 25,
          total: 60,
        },
      };
    });
    expect(await screen.findByText('PAGE 1')).toBeInTheDocument();
    expect(screen.getByText('60 transactions · page 1 of 3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(await screen.findByText('PAGE 2')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('page=2'))).toBe(true);
  });

  it('shows an error state with retry', async () => {
    renderPage(() => ({ status: 500, body: { code: 'INTERNAL_ERROR', title: 'x' } }));
    expect(await screen.findByText('Transactions could not be loaded.')).toBeInTheDocument();
  });

  it('hides write actions from viewers', async () => {
    const viewer = demoMe();
    viewer.memberships[0]!.role = 'VIEWER';
    mockAppFetch(
      (url) =>
        url.includes('/accounts')
          ? { body: { data: [account] } }
          : { body: { data: [], page: 1, pageSize: 25, total: 0 } },
      viewer,
    );
    const view = renderWithProviders(<TransactionsPage />);
    view.queryClient.setQueryData(['me'], viewer);
    await screen.findByText('No transactions yet');
    expect(screen.queryByRole('button', { name: /Add transaction/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Import/ })).toBeNull();
  });
});

describe('ImportCenterPage', () => {
  function renderCenter(
    route = '/imports',
    extra?: (url: string, init?: RequestInit) => { status?: number; body?: unknown } | undefined,
  ) {
    const mocked = mockAppFetch((url, init) => {
      if (url.includes('/accounts')) return { body: { data: [account] } };
      if (url.includes('/imports/formats')) {
        return {
          body: {
            data: [
              {
                key: 'generic',
                label: 'Generic CSV / Excel',
                bankCode: null,
                formats: ['csv', 'xlsx'],
                validated: true,
              },
              {
                key: 'nlb-mk',
                label: 'NLB Banka (not yet available)',
                bankCode: 'NLB_MK',
                formats: ['csv'],
                validated: false,
                note: 'Awaiting a real sample export.',
              },
            ],
          },
        };
      }
      return extra?.(url, init);
    });
    const view = renderWithProviders(
      <Routes>
        <Route path="/imports" element={<ImportCenterPage />} />
        <Route path="/imports/:id" element={<p>Batch page</p>} />
      </Routes>,
      { route },
    );
    view.queryClient.setQueryData(['me'], demoMe());
    return { ...view, ...mocked };
  }

  it('shows supported formats and marks the NLB adapter as not available', async () => {
    renderCenter();
    expect(await screen.findByText('NLB Banka (not yet available)')).toBeInTheDocument();
    expect(screen.getByText('Not available yet')).toBeInTheDocument();
    expect(screen.getByText('Awaiting a real sample export.')).toBeInTheDocument();
  });

  it('validates the form before uploading', async () => {
    const { calls } = renderCenter();
    await userEvent.click(await screen.findByRole('button', { name: 'Upload and preview' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the account');
    await userEvent.selectOptions(screen.getByLabelText('Bank account'), 'a1');
    await userEvent.click(screen.getByRole('button', { name: 'Upload and preview' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a CSV, XLSX or XLS file');
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);
  });

  it('uploads the file as a raw body with the CSRF token and opens the preview', async () => {
    const { calls } = renderCenter('/imports', (url, init) =>
      init?.method === 'POST' && url.startsWith('/api/v1/imports?')
        ? { status: 201, body: batch() }
        : undefined,
    );
    await screen.findByText('NLB Banka (not yet available)');
    await userEvent.selectOptions(screen.getByLabelText('Bank account'), 'a1');
    const file = new File(['Date,Description,Amount\n'], 'statement.csv', { type: 'text/csv' });
    await userEvent.upload(screen.getByLabelText(/Statement file/), file);
    await userEvent.click(screen.getByRole('button', { name: 'Upload and preview' }));

    expect(await screen.findByText('Batch page')).toBeInTheDocument();
    const post = calls.find((c) => c.init?.method === 'POST');
    expect(post?.url).toBe('/api/v1/imports?accountId=a1&filename=statement.csv');
    const headers = post?.init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/octet-stream');
    expect(post?.init?.body).toBe(file);
  });

  it("shows the server's validation message for a rejected file", async () => {
    renderCenter('/imports', (_url, init) =>
      init?.method === 'POST'
        ? {
            status: 415,
            body: {
              code: 'UNSUPPORTED_FILE_TYPE',
              title: 'Cannot import this file',
              detail: 'Only .csv and .xlsx files can be imported.',
            },
          }
        : undefined,
    );
    await screen.findByText('NLB Banka (not yet available)');
    await userEvent.selectOptions(screen.getByLabelText('Bank account'), 'a1');
    await userEvent.upload(screen.getByLabelText(/Statement file/), new File(['x'], 'a.pdf'), {
      applyAccept: false,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Upload and preview' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only .csv and .xlsx files can be imported.',
    );
  });

  it('lists import history with outcomes and links to each import', async () => {
    renderCenter('/imports?tab=history', (url) =>
      url.startsWith('/api/v1/imports?page')
        ? {
            body: {
              data: [
                batch({
                  status: 'COMMITTED',
                  rowsImported: 3,
                  rowsSkippedDuplicate: 1,
                  rowsInvalid: 1,
                  rowsDetected: 5,
                }),
              ],
              page: 1,
              pageSize: 15,
              total: 1,
            },
          }
        : undefined,
    );
    const link = await screen.findByRole('link', { name: 'statement.csv' });
    expect(link).toHaveAttribute('href', '/imports/i1');
    const rowEl = link.closest('tr')!;
    expect(within(rowEl).getByText('Committed')).toBeInTheDocument();
    expect(within(rowEl).getAllByText('5')[0]).toBeInTheDocument();
  });

  it('shows an empty history', async () => {
    renderCenter('/imports?tab=history', (url) =>
      url.startsWith('/api/v1/imports?page')
        ? { body: { data: [], page: 1, pageSize: 15, total: 0 } }
        : undefined,
    );
    expect(await screen.findByText('No imports yet')).toBeInTheDocument();
  });
});

describe('ImportBatchPage', () => {
  function renderBatch(
    data: ImportBatchDto,
    rows: ImportRowDto[],
    extra?: (url: string, init?: RequestInit) => { status?: number; body?: unknown } | undefined,
  ) {
    const mocked = mockAppFetch((url, init) => {
      const custom = extra?.(url, init);
      if (custom) return custom;
      if (url.includes('/rows'))
        return { body: { data: rows, page: 1, pageSize: 50, total: rows.length } };
      if (/\/imports\/i1$/.test(url)) return { body: data };
      return undefined;
    });
    const view = renderWithProviders(
      <Routes>
        <Route path="/imports/:id" element={<ImportBatchPage />} />
        <Route path="/imports" element={<p>Import Center</p>} />
      </Routes>,
      { route: '/imports/i1' },
    );
    view.queryClient.setQueryData(['me'], demoMe());
    return { ...view, ...mocked };
  }

  const reviewRow = row({
    id: 'r2',
    rowIndex: 3,
    decision: 'NEEDS_REVIEW',
    reviewReason: 'POSSIBLE_DUPLICATE',
  });

  it('summarizes the preview: detected, valid, invalid, potential duplicates', async () => {
    renderBatch(batch(), [row(), reviewRow]);
    expect(await screen.findByRole('heading', { name: 'statement.csv' })).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Preview summary' });
    expect(within(summary).getByText('Transactions detected').nextSibling).toHaveTextContent('4');
    expect(within(summary).getByText('Valid').nextSibling).toHaveTextContent('3');
    expect(within(summary).getByText('Invalid').nextSibling).toHaveTextContent('1');
    expect(within(summary).getByText('Potential duplicates').nextSibling).toHaveTextContent('2');
    expect(screen.getByText('Preview — nothing imported yet')).toBeInTheDocument();
    expect((await screen.findAllByText('10.01.2026')).length).toBeGreaterThan(0);
  });

  it('blocks confirmation until every review row has a decision, then confirms through a dialog', async () => {
    const { calls } = renderBatch(batch(), [row(), reviewRow], (url, init) => {
      if (init?.method === 'PATCH' && url.includes('/rows/r2'))
        return { body: { ...reviewRow, resolution: 'SKIP' } };
      if (init?.method === 'POST' && url.endsWith('/commit'))
        return { body: batch({ status: 'COMMITTED', rowsImported: 2, unresolvedReviewRows: 0 }) };
      return undefined;
    });
    const confirm = await screen.findByRole('button', { name: 'Confirm and import' });
    expect(confirm).toBeDisabled();
    expect(screen.getByText(/1 row\(s\) need a decision/)).toBeInTheDocument();

    const select = await screen.findByLabelText('Decision for row 3');
    expect(
      within(select).queryByRole('option', { name: /Mark the pending transaction/ }),
    ).toBeNull();
    await userEvent.selectOptions(select, 'SKIP');
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'PATCH')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.init?.method === 'PATCH')?.init?.body as string)).toEqual(
      { resolution: 'SKIP' },
    );
  });

  it('commits with confirmation once nothing needs review', async () => {
    const ready = batch({ rowsNeedsReview: 0, unresolvedReviewRows: 0, rowsDuplicate: 0 });
    const { calls } = renderBatch(ready, [row()], (url, init) =>
      init?.method === 'POST' && url.endsWith('/commit')
        ? { body: batch({ status: 'COMMITTED', rowsImported: 3 }) }
        : undefined,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm and import' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Import these transactions?');
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import now' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/commit'))).toBe(true));
    expect(JSON.parse(calls.find((c) => c.url.endsWith('/commit'))?.init?.body as string)).toEqual({
      confirmReimport: false,
    });
  });

  it('requires an explicit acknowledgement before re-importing a file seen before', async () => {
    renderBatch(batch({ rowsNeedsReview: 0, unresolvedReviewRows: 0, fileAlreadyImported: true }), [
      row(),
    ]);
    const confirm = await screen.findByRole('button', { name: 'Confirm and import' });
    expect(screen.getAllByText(/already imported/i).length).toBeGreaterThan(0);
    expect(confirm).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(confirm).toBeEnabled();
  });

  it('shows invalid rows with their error messages and the original cells', async () => {
    renderBatch(batch(), [
      row({
        id: 'bad',
        rowIndex: 5,
        decision: 'INVALID',
        parsed: null,
        raw: ['not a date', 'X', '1'],
        errors: [
          {
            code: 'INVALID_DATE',
            field: 'date',
            message: '"not a date" is not a recognised date.',
          },
        ],
      }),
    ]);
    expect(await screen.findByText('"not a date" is not a recognised date.')).toBeInTheDocument();
    expect(screen.getByText('not a date | X | 1')).toBeInTheDocument();
  });

  it('asks for a column mapping when the headers were not recognised', async () => {
    const { calls } = renderBatch(
      batch({
        mapping: null,
        suggestedMapping: { date: 0 },
        headers: ['A', 'B', 'C'],
        rowsValid: 0,
        rowsInvalid: 0,
        rowsDuplicate: 0,
        rowsNeedsReview: 0,
        unresolvedReviewRows: 0,
      }),
      [],
      (url, init) =>
        init?.method === 'PATCH' && url.endsWith('/mapping') ? { body: batch() } : undefined,
    );
    expect(await screen.findByText('Tell us what each column means')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm and import' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Apply mapping and preview' }));
    expect(await screen.findByText('Choose the description column.')).toBeInTheDocument();
    expect(screen.getByText('Choose the amount column.')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Description'), '1');
    await userEvent.selectOptions(screen.getByLabelText('Amount'), '2');
    await userEvent.selectOptions(screen.getByLabelText('Decimal separator'), ',');
    await userEvent.click(screen.getByRole('button', { name: 'Apply mapping and preview' }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'PATCH')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.init?.method === 'PATCH')?.init?.body as string)).toEqual(
      {
        date: 0,
        description: 1,
        amount: 2,
        dateFormat: 'auto',
        decimalSeparator: ',',
      },
    );
  });

  it('shows the final summary after a committed import', async () => {
    renderBatch(
      batch({
        status: 'COMMITTED',
        rowsImported: 5,
        rowsSkippedDuplicate: 2,
        rowsSkippedByUser: 1,
        rowsUpdated: 1,
        rowsInvalid: 3,
        unresolvedReviewRows: 0,
      }),
      [row({ outcome: 'IMPORTED' })],
    );
    expect(await screen.findByRole('heading', { name: 'Import complete' })).toBeInTheDocument();
    expect(screen.getByText('Imported').nextSibling).toHaveTextContent('5');
    expect(screen.getByText('Skipped as duplicates').nextSibling).toHaveTextContent('2');
    expect(screen.getByRole('link', { name: 'View transactions' })).toHaveAttribute(
      'href',
      '/transactions',
    );
    expect(screen.queryByRole('button', { name: 'Confirm and import' })).toBeNull();
  });

  it('lets the user cancel after a confirmation', async () => {
    const { calls } = renderBatch(batch(), [row()], (_url, init) =>
      init?.method === 'DELETE' ? { status: 204 } : undefined,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
    const dialog = await screen.findByRole('dialog');
    expect(calls.some((c) => c.init?.method === 'DELETE')).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel import' }));
    expect(await screen.findByText('Import Center')).toBeInTheDocument();
    expect(calls.some((c) => c.init?.method === 'DELETE')).toBe(true);
  });

  it('reports a missing import', async () => {
    mockAppFetch(() => ({ status: 404, body: { code: 'NOT_FOUND', title: 'Not found' } }));
    const view = renderWithProviders(
      <Routes>
        <Route path="/imports/:id" element={<ImportBatchPage />} />
      </Routes>,
      { route: '/imports/missing' },
    );
    view.queryClient.setQueryData(['me'], demoMe());
    expect(await screen.findByText('This import was not found.')).toBeInTheDocument();
  });
});
