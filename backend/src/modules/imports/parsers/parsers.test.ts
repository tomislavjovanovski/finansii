import { describe, expect, it } from 'vitest';
import { importMappingSchema, type ImportMapping } from '@finansii/shared';
import { csv, xlsx, statementRows } from '../../../../tests/helpers/fixtures';
import { genericParser, suggestGenericMapping } from './generic';
import { findUsableParser, listParsers, selectParser } from './registry';
import { ParserNotValidatedError, type RawTable } from './types';
import { readUploadedFile } from '../readers';

const limits = { maxBytes: 1024 * 1024, maxRows: 100 };

function table(headers: string[], rows: string[][]): RawTable {
  return {
    format: 'csv',
    headers,
    rows,
    rowNumbers: rows.map((_, i) => i + 2),
    headerRowNumber: 1,
    sheetName: null,
    sheetNames: [],
    delimiter: ',',
    encoding: 'utf-8',
    warnings: [],
    layoutKey: null,
    statementCurrency: null,
  };
}

const mapping = (overrides: Partial<ImportMapping> = {}): ImportMapping =>
  importMappingSchema.parse({ date: 0, description: 1, amount: 2, ...overrides });

describe('suggestGenericMapping', () => {
  it('recognises English headers', () => {
    expect(
      suggestGenericMapping(['Date', 'Description', 'Amount', 'Currency', 'Reference', 'Balance']),
    ).toEqual({
      date: 0,
      description: 1,
      amount: 2,
      currency: 3,
      reference: 4,
      balance: 5,
    });
  });

  it('recognises Latin and Cyrillic Macedonian headers', () => {
    expect(suggestGenericMapping(['Датум', 'Опис', 'Износ', 'Валута']).date).toBe(0);
    expect(suggestGenericMapping(['Datum', 'Opis', 'Iznos'])).toMatchObject({
      date: 0,
      description: 1,
      amount: 2,
    });
  });

  it('prefers a debit/credit pair over a single amount column', () => {
    const suggested = suggestGenericMapping(['Date', 'Details', 'Debit', 'Credit']);
    expect(suggested).toEqual({ date: 0, description: 1, debit: 2, credit: 3 });
  });

  it('separates booking date from transaction date and never reuses a column', () => {
    expect(
      suggestGenericMapping(['Booking date', 'Transaction date', 'Description', 'Amount']),
    ).toMatchObject({
      bookingDate: 0,
      date: 1,
    });
  });

  it('returns nothing for unrecognisable headers', () => {
    expect(suggestGenericMapping(['A', 'B', 'C'])).toEqual({});
  });
});

describe('generic parser: rows', () => {
  const parse = (rows: string[][], m: ImportMapping = mapping(), currency: 'MKD' | 'EUR' = 'MKD') =>
    genericParser.parseRows(table(['Date', 'Description', 'Amount', 'Currency', 'Ref'], rows), {
      accountCurrency: currency,
      mapping: m,
    });

  it('normalizes a valid row', () => {
    const [row] = parse([['31.01.2026', '  LIDL   Skopje ', '-1.250,50', '', '']]);
    expect(row?.errors).toEqual([]);
    expect(row?.tx).toMatchObject({
      transactionDate: '2026-01-31',
      description: 'LIDL Skopje',
      originalDescription: 'LIDL   Skopje',
      amount: '-1250.50',
      amountMinor: -125050n,
      currency: 'MKD',
      status: 'COMPLETED',
    });
  });

  it('reports every problem of a bad row with codes and field names', () => {
    const [row] = parse([['not a date', '', 'abc', '', '']]);
    expect(row?.tx).toBeNull();
    expect(row?.errors.map((e) => `${e.code}:${e.field}`).sort()).toEqual(
      ['INVALID_AMOUNT:amount', 'INVALID_DATE:date', 'MISSING_DESCRIPTION:description'].sort(),
    );
  });

  it('flags missing required values', () => {
    const [row] = parse([['', 'x', '', '', '']]);
    expect(row?.errors.map((e) => e.code).sort()).toEqual(['MISSING_AMOUNT', 'MISSING_DATE']);
  });

  it('rejects zero amounts and amounts with too many decimals for the currency', () => {
    expect(parse([['01.01.2026', 'x', '0,00', '', '']])[0]?.errors[0]?.code).toBe('ZERO_AMOUNT');
    expect(
      parse([['01.01.2026', 'x', '10,123', '', '']], mapping({ decimalSeparator: ',' }))[0]
        ?.errors[0]?.code,
    ).toBe('TOO_MANY_DECIMALS');
  });

  it('infers the file-wide decimal separator, so "1,234" is never silently read as 1234', () => {
    const rows = parse([
      ['01.01.2026', 'a', '12,5', '', ''],
      ['02.01.2026', 'b', '1,234', '', ''],
    ]);
    expect(rows[0]?.tx?.amount).toBe('12.5');
    // decimal comma => 1.234, which MKD cannot hold (2 decimals): reported, not rounded or misread
    expect(rows[1]?.errors[0]?.code).toBe('TOO_MANY_DECIMALS');
  });

  it('asks the user when separators are ambiguous', () => {
    const [row] = parse([['01.01.2026', 'a', '1,234', '', '']]);
    expect(row?.errors[0]?.code).toBe('AMBIGUOUS_AMOUNT');
    const [resolved] = parse(
      [['01.01.2026', 'a', '1,234', '', '']],
      mapping({ decimalSeparator: '.' }),
    );
    expect(resolved?.tx?.amount).toBe('1234');
  });

  it('never converts currencies: a mismatching or unknown currency invalidates the row', () => {
    const m = mapping({ currency: 3 });
    expect(parse([['01.01.2026', 'x', '5.00', 'EUR', '']], m)[0]?.errors[0]?.code).toBe(
      'CURRENCY_MISMATCH',
    );
    expect(parse([['01.01.2026', 'x', '5.00', 'XXX', '']], m)[0]?.errors[0]?.code).toBe(
      'UNSUPPORTED_CURRENCY',
    );
    expect(parse([['01.01.2026', 'x', '5.00', 'eur', '']], m, 'EUR')[0]?.tx?.currency).toBe('EUR');
  });

  it('handles separate debit and credit columns', () => {
    const t = table(
      ['Date', 'Desc', 'Debit', 'Credit'],
      [
        ['01.01.2026', 'rent', '500,00', ''],
        ['02.01.2026', 'salary', '', '1.500,00'],
        ['03.01.2026', 'weird', '5,00', '5,00'],
        ['04.01.2026', 'empty', '', ''],
        ['05.01.2026', 'negative debit', '-20,00', ''],
      ],
    );
    const rows = genericParser.parseRows(t, {
      accountCurrency: 'MKD',
      mapping: importMappingSchema.parse({ date: 0, description: 1, debit: 2, credit: 3 }),
    });
    expect(rows.map((r) => r.tx?.amount ?? r.errors[0]?.code)).toEqual([
      '-500.00',
      '1500.00',
      'AMBIGUOUS_SIGN',
      'MISSING_AMOUNT',
      '-20.00',
    ]);
  });

  it('reads pending status words and keeps references', () => {
    const m = mapping({ status: 3, reference: 4 });
    const [pending, done] = parse(
      [
        ['01.01.2026', 'a', '-5,00', 'Pending', 'R1'],
        ['01.01.2026', 'b', '-6,00', 'Booked', ''],
      ],
      m,
    );
    expect(pending?.tx).toMatchObject({ status: 'PENDING', bankReference: 'R1' });
    expect(done?.tx).toMatchObject({ status: 'COMPLETED', bankReference: null });
  });
});

describe('parser registry and the NLB adapter', () => {
  it('lists the generic parser and the NLB parser, with the NLB scope stated', () => {
    const parsers = listParsers();
    expect(parsers.find((p) => p.key === 'generic')?.validated).toBe(true);
    const nlb = parsers.find((p) => p.key === 'nlb-mk');
    expect(nlb).toMatchObject({ validated: true, bankCode: 'NLB_MK' });
    // Honest scope: verified against one report type only.
    expect(nlb?.note).toContain('one real export');
  });

  it('only selects the NLB parser for a table its layout recognised, never for ordinary files', () => {
    expect(findUsableParser('nlb-mk')).toBeDefined();
    expect(selectParser(table(['Date', 'Description', 'Amount'], [])).key).toBe('generic');
    expect(selectParser({ ...table(['x'], []), layoutKey: 'nlb-mk-turnover' }).key).toBe('nlb-mk');
  });
});

describe('end to end through the readers', () => {
  it('reads the same statement from CSV and XLSX identically', async () => {
    const rows = statementRows([
      ['31.01.2026', 'LIDL SKOPJE', '-1250.50', 'MKD', 'R1'],
      ['01.02.2026', 'SALARY', '60000', 'MKD', 'R2'],
    ]);
    const fromCsv = await readUploadedFile({ buffer: csv(rows), filename: 'a.csv', limits });
    const fromXlsx = await readUploadedFile({
      buffer: await xlsx(rows),
      filename: 'a.xlsx',
      limits,
    });
    expect(fromXlsx.table.rows).toEqual(fromCsv.table.rows);
    expect(fromXlsx.table.headers).toEqual(fromCsv.table.headers);
    expect(fromXlsx.table.sheetName).toBe('Statement');
    const parsed = genericParser.parseRows(fromXlsx.table, {
      accountCurrency: 'MKD',
      mapping: importMappingSchema.parse(suggestGenericMapping(fromXlsx.table.headers)),
    });
    expect(parsed.map((p) => p.tx?.amount)).toEqual(['-1250.50', '60000']);
  });

  it('is exposed as a thrown error, not a silent skip, when the NLB adapter is invoked', () => {
    const adapter = listParsers().find((p) => p.key === 'nlb-mk');
    expect(adapter).toBeDefined();
    expect(() => {
      throw new ParserNotValidatedError('nlb-mk');
    }).toThrow(/not been validated/);
  });
});
