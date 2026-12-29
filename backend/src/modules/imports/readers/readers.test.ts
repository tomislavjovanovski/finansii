import { describe, expect, it } from 'vitest';
import { csv, xlsx, statementRows } from '../../../../tests/helpers/fixtures';
import { readUploadedFile } from './index';
import { detectDelimiter } from './csv';

const limits = { maxBytes: 64 * 1024, maxRows: 50 };
const read = (
  buffer: Buffer,
  filename: string,
  extra: { sheet?: string; headerRow?: number } = {},
) => readUploadedFile({ buffer, filename, limits, ...extra });

async function rejects(promise: Promise<unknown>, status: number, code: string) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toMatchObject({ status, code });
}

/** Minimal store-only ZIP writer; sizes in the central directory can be forged to test the guards. */
function zip(entries: { name: string; data?: string; fakeUncompressed?: number }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const data = Buffer.from(entry.data ?? '<x/>');
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(entry.fakeUncompressed ?? data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuffer, end]);
}

const validEntries = [{ name: '[Content_Types].xml' }, { name: 'xl/workbook.xml' }];

describe('file validation', () => {
  it('accepts only .csv and .xlsx', async () => {
    for (const name of ['a.xls', 'a.xlsm', 'a.pdf', 'a.exe', 'a.csv.exe', 'noextension', 'a.txt']) {
      await rejects(read(csv(statementRows([])), name), 415, 'UNSUPPORTED_FILE_TYPE');
    }
  });

  it('is case-insensitive about the extension', async () => {
    const result = await read(
      csv(statementRows([['01.01.2026', 'x', '1', 'MKD', '']])),
      'STATEMENT.CSV',
    );
    expect(result.table.rows).toHaveLength(1);
  });

  it('rejects empty and oversized files', async () => {
    await rejects(read(Buffer.alloc(0), 'a.csv'), 400, 'FILE_EMPTY');
    await rejects(read(Buffer.alloc(limits.maxBytes + 1, 97), 'a.csv'), 413, 'FILE_TOO_LARGE');
  });

  it('rejects binary content named .csv, and non-workbooks named .xlsx', async () => {
    await rejects(read(Buffer.from([1, 2, 0, 3, 4]), 'a.csv'), 415, 'CONTENT_MISMATCH');
    await rejects(read(Buffer.from('Date,Amount\n1,2\n'), 'a.xlsx'), 415, 'CONTENT_MISMATCH');
    await rejects(read(zip([{ name: 'hello.txt' }]), 'a.xlsx'), 415, 'CONTENT_MISMATCH');
  });

  it('rejects workbooks with macros, external links, embedded objects and traversal names', async () => {
    await rejects(
      read(zip([...validEntries, { name: 'xl/vbaProject.bin' }]), 'a.xlsx'),
      422,
      'UNSAFE_WORKBOOK',
    );
    await rejects(
      read(zip([...validEntries, { name: 'xl/externalLinks/externalLink1.xml' }]), 'a.xlsx'),
      422,
      'UNSAFE_WORKBOOK',
    );
    await rejects(
      read(zip([...validEntries, { name: 'xl/embeddings/oleObject1.bin' }]), 'a.xlsx'),
      422,
      'UNSAFE_WORKBOOK',
    );
    await rejects(
      read(zip([...validEntries, { name: '../../etc/passwd' }]), 'a.xlsx'),
      422,
      'UNSAFE_WORKBOOK',
    );
  });

  it('rejects zip bombs by compression ratio and by sheer size, without decompressing', async () => {
    await rejects(
      read(
        zip([
          ...validEntries,
          {
            name: 'xl/worksheets/sheet1.xml',
            data: 'a'.repeat(2000),
            fakeUncompressed: 2000 * 400,
          },
        ]),
        'a.xlsx',
      ),
      422,
      'UNSAFE_WORKBOOK',
    );
    await rejects(
      read(
        zip([
          ...validEntries,
          { name: 'xl/worksheets/sheet1.xml', data: 'a', fakeUncompressed: 200 * 1024 * 1024 },
        ]),
        'a.xlsx',
      ),
      422,
      'UNSAFE_WORKBOOK',
    );
  });

  it('rejects a corrupt workbook that passes the archive checks', async () => {
    await rejects(read(zip(validEntries), 'a.xlsx'), 422, 'UNREADABLE_FILE');
  });

  it('enforces the row limit and reports empty statements', async () => {
    const many = statementRows(
      Array.from({ length: 51 }, (_, i) => ['01.01.2026', `row ${i}`, '1', 'MKD', '']),
    );
    await rejects(read(csv(many), 'a.csv'), 422, 'TOO_MANY_ROWS');
    await rejects(read(csv(statementRows([])), 'a.csv'), 422, 'NO_DATA');
  });

  it('reports a missing header row and honours an explicit one', async () => {
    const numeric = Buffer.from('1,2,3\n4,5,6\n7,8,9\n');
    await rejects(read(numeric, 'a.csv'), 422, 'HEADER_NOT_FOUND');
    const result = await read(
      Buffer.from('1,2,3\nDate,Description,Amount\n01.01.2026,x,1\n'),
      'a.csv',
      { headerRow: 2 },
    );
    expect(result.table.headers).toEqual(['Date', 'Description', 'Amount']);
    expect(result.table.rows).toHaveLength(1);
    await rejects(read(numeric, 'a.csv', { headerRow: 99 }), 422, 'HEADER_NOT_FOUND');
  });

  it('sanitizes the display file name and hashes the content', async () => {
    const buffer = csv(statementRows([['01.01.2026', 'x', '1', 'MKD', '']]));
    const a = await read(buffer, 'C:\\Users\\me\\..\\bank/state\u0007ment.csv');
    expect(a.displayName).toBe('statement.csv');
    const b = await read(buffer, 'other.csv');
    expect(a.fileHash).toBe(b.fileHash);
    expect(a.fileHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('CSV reading', () => {
  const rows = statementRows([['31.01.2026', 'LIDL, "Skopje"', '-1.250,50', 'MKD', 'R1']]);

  it.each([
    [',', 'comma'],
    [';', 'semicolon'],
    ['\t', 'tab'],
    ['|', 'pipe'],
  ])('detects the %j delimiter (%s)', async (delimiter) => {
    const { table } = await read(csv(rows, { delimiter }), 'a.csv');
    expect(table.delimiter).toBe(delimiter);
    expect(table.rows[0]).toEqual(['31.01.2026', 'LIDL, "Skopje"', '-1.250,50', 'MKD', 'R1']);
  });

  it('handles BOM, CRLF, quoted newlines and blank lines', async () => {
    const buffer = Buffer.from(
      '\uFEFFDate,Description,Amount\r\n\r\n01.01.2026,"line one\nline two",5.00\r\n\r\n',
      'utf8',
    );
    const { table } = await read(buffer, 'a.csv');
    expect(table.headers).toEqual(['Date', 'Description', 'Amount']);
    expect(table.rows).toEqual([['01.01.2026', 'line one\nline two', '5.00']]);
    expect(table.rowNumbers).toEqual([3]);
  });

  it('skips a preamble above the header and records the source row numbers', async () => {
    const { table } = await read(
      csv(rows, { preamble: ['Account statement', 'Account: SYNTHETIC-001', ''] }),
      'a.csv',
    );
    expect(table.headerRowNumber).toBe(4);
    expect(table.rowNumbers).toEqual([5]);
  });

  it('decodes UTF-8 Cyrillic and falls back (with a warning) for legacy encodings', async () => {
    const utf8 = await read(
      csv(statementRows([['01.01.2026', 'Кафе Скопје', '5.00', 'MKD', '']])),
      'a.csv',
    );
    expect(utf8.table.rows[0]?.[1]).toBe('Кафе Скопје');
    expect(utf8.table.encoding).toBe('utf-8');

    const legacy = Buffer.concat([
      Buffer.from('Date,Description,Amount\n01.01.2026,'),
      Buffer.from([0xca, 0xe0, 0xf4, 0xe5]), // "Кафе" in windows-1251
      Buffer.from(',5.00\n'),
    ]);
    const decoded = await read(legacy, 'a.csv');
    expect(decoded.table.rows[0]?.[1]).toBe('Кафе');
    expect(decoded.table.encoding).toBe('windows-1251');
    expect(decoded.table.warnings[0]).toMatch(/Windows-1251/);
  });

  it('reads UTF-16 with a byte-order mark', async () => {
    const text = 'Date,Description,Amount\n01.01.2026,x,5.00\n';
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    const { table } = await read(buffer, 'a.csv');
    expect(table.rows).toEqual([['01.01.2026', 'x', '5.00']]);
  });

  it('pads short rows and keeps formula-looking text as plain text', async () => {
    const buffer = Buffer.from(
      'Date,Description,Amount,Ref\n01.01.2026,=HYPERLINK("http://x"),5.00\n',
    );
    const { table } = await read(buffer, 'a.csv');
    expect(table.rows[0]).toEqual(['01.01.2026', '=HYPERLINK("http://x")', '5.00', '']);
  });

  it('detects delimiters outside of quotes only', () => {
    expect(detectDelimiter('a;b;c\n"x,y,z";2;3\n')).toBe(';');
    expect(detectDelimiter('single column\nvalue\n')).toBe(',');
  });
});

describe('XLSX reading', () => {
  it('reads numbers as exact text and Excel dates as calendar days', async () => {
    const buffer = await xlsx([
      ['Date', 'Description', 'Amount'],
      [new Date(Date.UTC(2026, 0, 31)), 'LIDL', 1250.5],
      [new Date(Date.UTC(2026, 1, 1)), 'KAM', -0.3],
      [new Date(Date.UTC(2026, 1, 2)), 'Formula-looking text', 12],
    ]);
    const { table } = await read(buffer, 'a.xlsx');
    expect(table.rows).toEqual([
      ['2026-01-31', 'LIDL', '1250.5'],
      ['2026-02-01', 'KAM', '-0.3'],
      ['2026-02-02', 'Formula-looking text', '12'],
    ]);
  });

  it('keeps formulas as inert text and never evaluates them', async () => {
    const buffer = await xlsx([
      ['Date', 'Description', 'Amount'],
      ['01.01.2026', '=1+1', '5'],
      ['02.01.2026', '+cmd|calc', '6'],
    ]);
    const { table } = await read(buffer, 'a.xlsx');
    expect(table.rows.map((r) => r[1])).toEqual(['=1+1', '+cmd|calc']);
  });

  it('chooses the first populated sheet, lists all sheets, and supports an explicit one', async () => {
    const one = await read(
      await xlsx(statementRows([['01.01.2026', 'x', '1', 'MKD', '']]), { sheet: 'January' }),
      'a.xlsx',
    );
    expect(one.table.sheetName).toBe('January');
    expect(one.table.sheetNames).toEqual(['January']);
    await rejects(
      read(await xlsx(statementRows([['01.01.2026', 'x', '1', 'MKD', '']])), 'a.xlsx', {
        sheet: 'Nope',
      }),
      422,
      'SHEET_NOT_FOUND',
    );
  });
});
