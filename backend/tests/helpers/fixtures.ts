import * as XLSX from 'xlsx';
import writeXlsxFile from 'write-excel-file/node';

/**
 * Synthetic statement builders for tests. Nothing here resembles a real bank export; the layouts are
 * deliberately generic. Never add real transaction data to tests.
 */

export const STANDARD_HEADERS = ['Date', 'Description', 'Amount', 'Currency', 'Reference'];

export type Cell = string | number | null;

function quote(value: string, delimiter: string): string {
  return value.includes(delimiter) || value.includes('"') || value.includes('\n')
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

export function csv(
  rows: readonly (readonly Cell[])[],
  options: { delimiter?: string; bom?: boolean; eol?: string; preamble?: string[] } = {},
): Buffer {
  const delimiter = options.delimiter ?? ',';
  const lines = [
    ...(options.preamble ?? []),
    ...rows.map((row) =>
      row.map((cell) => quote(cell === null ? '' : String(cell), delimiter)).join(delimiter),
    ),
  ];
  const text = lines.join(options.eol ?? '\n') + (options.eol ?? '\n');
  return Buffer.from((options.bom ? '\uFEFF' : '') + text, 'utf8');
}

export async function xlsx(
  rows: readonly (readonly (Cell | Date)[])[],
  options: { sheet?: string } = {},
): Promise<Buffer> {
  const data = rows.map((row) =>
    row.map((cell) => {
      if (cell === null) return null;
      if (cell instanceof Date) return { value: cell, type: Date, format: 'dd/mm/yyyy' };
      if (typeof cell === 'number') return { value: cell, type: Number };
      return { value: cell };
    }),
  );
  return writeXlsxFile(data as never, { sheet: options.sheet ?? 'Statement' }).toBuffer();
}

/** A tiny valid statement: header + rows of [date, description, amount, currency, reference]. */
export function statementRows(rows: Cell[][]): Cell[][] {
  return [STANDARD_HEADERS, ...rows];
}

export interface NlbOrder {
  /** dd.MM.yyyy, as the bank prints it. */
  date: string;
  name: string;
  purpose: string;
  /** European text amounts, e.g. "1.250,00". Exactly one of debit / credit. */
  debit?: string;
  credit?: string;
  fee?: string;
  balance: string;
}

/** Fully synthetic data in the layout of a bank turnover report: never real names, accounts or amounts. */
export function nlbTurnoverXls(
  orders: readonly NlbOrder[],
  options: {
    currency?: string;
    totals?: { debit: string; credit: string } | null;
    /** Writes a sheet that is not an NLB report. */
    plain?: readonly (readonly (string | number)[])[];
  } = {},
): Buffer {
  const cell = (r: number, c: number) => ({ r, c });
  const sheet: XLSX.WorkSheet = {};
  const put = (r: number, c: number, v: string | number) => {
    sheet[XLSX.utils.encode_cell(cell(r, c))] =
      typeof v === 'number' ? { t: 'n', v } : { t: 's', v };
  };
  let lastRow: number;
  if (options.plain) {
    options.plain.forEach((row, r) => row.forEach((v, c) => put(r, c, v)));
    lastRow = options.plain.length - 1;
  } else {
    put(4, 13, 'Промет во период');
    put(9, 2, 'од 01.01.2026 до 31.01.2026');
    put(11, 2, 'Платежна сметка-РЕЗИДЕНТИ');
    put(12, 20, `MK00-000-0000000000-00${options.currency ?? 'MKD'}`);
    put(20, 2, 'ред. бр. на нал.');
    put(20, 3, 'Датум');
    put(20, 4, 'Назив и седиште на примачот');
    put(20, 7, 'Цел на дознаката');
    put(20, 14, 'Износ');
    put(20, 21, 'Провизија');
    put(20, 24, 'Состојба');
    put(21, 4, 'Број на сметката');
    put(21, 14, 'Задолжување');
    put(21, 17, 'Побарување');
    let row = 22;
    orders.forEach((order, i) => {
      put(row, 2, i + 1);
      put(row, 3, order.date);
      put(row, 4, order.name);
      put(row, 7, order.purpose);
      if (order.debit) put(row, 14, order.debit);
      if (order.credit) put(row, 17, order.credit);
      put(row, 21, order.fee ?? '0,00');
      put(row, 24, order.balance);
      put(row + 1, 4, '210');
      row += 2;
    });
    if (options.totals !== null) {
      put(row, 14, options.totals?.debit ?? '0,00');
      put(row, 17, options.totals?.credit ?? '0,00');
    }
    put(row + 3, 12, 'Дневен промет');
    lastRow = row + 4;
  }
  sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: 29 } });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'biff8' }) as Buffer;
}
