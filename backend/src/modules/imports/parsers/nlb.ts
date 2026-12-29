import {
  CURRENCIES,
  minorToDecimal,
  parseDecimalToMinor,
  type Currency,
  type ImportMapping,
} from '@finansii/shared';
import { parseAmountText } from '../domain/amount';
import { genericParser } from './generic';
import type { GridLayout, ParseContext, ParsedRowResult, RawTable, StatementParser } from './types';

export const NLB_LAYOUT_KEY = 'nlb-mk-turnover';

/** Column titles exactly as the bank prints them (kept so the mapping screen shows familiar names). */
export const NLB_HEADERS = [
  'Ред. бр. на нал.',
  'Датум',
  'Назив и седиште на примачот',
  'Цел на дознаката',
  'Задолжување',
  'Побарување',
  'Провизија',
  'Состојба',
  'Број на сметката',
] as const;

/** Column positions of the flattened table (same order as {@link NLB_HEADERS}). */
const COL = { serial: 0, date: 1, name: 2, purpose: 3, debit: 4, credit: 5, fee: 6, balance: 7 };

const FEE_PREFIX = 'Провизија · ';

const norm = (value: string | undefined): string =>
  (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

const findColumn = (row: readonly string[], test: (text: string) => boolean): number =>
  row.findIndex((cell) => test(norm(cell)));

const isZeroOrEmpty = (text: string | undefined): boolean => {
  const trimmed = (text ?? '').trim();
  return trimmed === '' || /^0+([.,]0+)?$/.test(trimmed);
};

function sumAmounts(values: readonly string[], currency: Currency): bigint {
  return values.reduce((total, text) => {
    const parsed = parseAmountText(text, ',');
    if (!parsed.ok) return total;
    const minor = parseDecimalToMinor(parsed.value, currency);
    return total + (minor < 0n ? -minor : minor);
  }, 0n);
}

/**
 * Recognises NLB Banka's payment-account turnover report ("Промет во период"), as saved by the bank as
 * `.xls`: a preamble with the account number, a two-row header (debit / credit under "Износ"), and two
 * sheet rows per transaction (the second one carries the counterparty's account number). Returns null for
 * anything else so other files take the normal path.
 *
 * A fee ("Провизија") charged with an order becomes its own expense row: the balance column already
 * includes it, so leaving it out would understate the cash that left the account.
 */
export function recognizeNlbTurnover(grid: readonly string[][]): GridLayout | null {
  const limit = Math.min(grid.length - 1, 80);
  let headerIndex = -1;
  let cols: {
    serial: number;
    date: number;
    name: number;
    purpose: number;
    amount: number;
    fee: number;
    balance: number;
  } | null = null;
  for (let i = 0; i < limit; i += 1) {
    const row = grid[i] ?? [];
    const found = {
      serial: findColumn(row, (t) => t.startsWith('ред. бр')),
      date: findColumn(row, (t) => t === 'датум'),
      name: findColumn(row, (t) => t.startsWith('назив и седиште')),
      purpose: findColumn(row, (t) => t === 'цел на дознаката'),
      amount: findColumn(row, (t) => t === 'износ'),
      fee: findColumn(row, (t) => t === 'провизија'),
      balance: findColumn(row, (t) => t === 'состојба'),
    };
    if (Object.values(found).every((index) => index >= 0)) {
      headerIndex = i;
      cols = found;
      break;
    }
  }
  if (!cols || headerIndex < 0) return null;

  const subHeader = grid[headerIndex + 1] ?? [];
  const debitCol = findColumn(subHeader, (t) => t === 'задолжување');
  const creditCol = findColumn(subHeader, (t) => t === 'побарување');
  if (debitCol < 0 || creditCol < 0) return null;

  // The statement's own account number ends with its currency, e.g. "...-42MKD".
  let statementCurrency: Currency | null = null;
  for (let i = 0; i < headerIndex && !statementCurrency; i += 1) {
    for (const cell of grid[i] ?? []) {
      const code = /^[A-Z]{2}\d{2}-\d+-\d+-\d{2}([A-Z]{3})$/.exec(cell.trim())?.[1];
      if (code && (CURRENCIES as readonly string[]).includes(code)) {
        statementCurrency = code as Currency;
        break;
      }
    }
  }

  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  const used = new Set<number>();
  const at = (row: readonly string[], col: number): string => row[col] ?? '';
  let lastLine = headerIndex + 1;

  for (let i = headerIndex + 2; i < grid.length; i += 1) {
    const row = grid[i] ?? [];
    if (norm(row.join(' ')).includes('дневен промет')) break;
    if (!/^\d+$/.test(at(row, cols.serial).trim())) continue;
    lastLine = i + 1;

    const accountLine = grid[i + 1] ?? [];
    const hasAccountLine = !/^\d+$/.test(at(accountLine, cols.serial).trim());
    const counterpartyAccount = hasAccountLine ? at(accountLine, cols.name).trim() : '';
    const purpose = at(row, cols.purpose);
    const name = at(row, cols.name);
    const fee = at(row, cols.fee);
    const identity = [at(row, cols.serial), at(row, cols.date), name];

    rows.push([
      ...identity,
      purpose,
      at(row, debitCol),
      at(row, creditCol),
      fee,
      at(row, cols.balance),
      counterpartyAccount,
    ]);
    rowNumbers.push(i + 1);
    used.add(i + 1);

    if (!isZeroOrEmpty(fee)) {
      // The sheet's second line of this order is free, so the fee row is numbered after it.
      let feeRowNumber = i + 2;
      while (used.has(feeRowNumber)) feeRowNumber += 1;
      used.add(feeRowNumber);
      rows.push([
        ...identity,
        `${FEE_PREFIX}${(purpose || name).trim()}`,
        fee,
        '',
        '',
        at(row, cols.balance),
        counterpartyAccount,
      ]);
      rowNumbers.push(feeRowNumber);
    }
  }

  const warnings: string[] = [];
  // The bank prints its own totals under the last order; a difference means rows may be missing.
  for (let i = lastLine + 1; i < Math.min(grid.length, lastLine + 8); i += 1) {
    const row = grid[i] ?? [];
    const debit = at(row, debitCol).trim();
    const credit = at(row, creditCol).trim();
    if (!debit || !credit || !parseAmountText(debit, ',').ok || !parseAmountText(credit, ',').ok) {
      continue;
    }
    const currency = statementCurrency ?? 'MKD';
    const orders = rows.filter((r) => !at(r, COL.purpose).startsWith(FEE_PREFIX));
    const fees = rows.filter((r) => at(r, COL.purpose).startsWith(FEE_PREFIX));
    const readDebit = sumAmounts(
      orders.map((r) => at(r, COL.debit)),
      currency,
    );
    const readFees = sumAmounts(
      fees.map((r) => at(r, COL.debit)),
      currency,
    );
    const readCredit = sumAmounts(
      orders.map((r) => at(r, COL.credit)),
      currency,
    );
    const fileDebit = sumAmounts([debit], currency);
    const fileCredit = sumAmounts([credit], currency);
    const debitMatches = fileDebit === readDebit || fileDebit === readDebit + readFees;
    if (!debitMatches || fileCredit !== readCredit) {
      warnings.push(
        `The totals line in the file (debits ${minorToDecimal(fileDebit, currency)}, credits ${minorToDecimal(fileCredit, currency)}) differs from the rows read (debits ${minorToDecimal(readDebit, currency)}, credits ${minorToDecimal(readCredit, currency)}). Check that the file is complete.`,
      );
    }
    break;
  }

  return {
    layoutKey: NLB_LAYOUT_KEY,
    headers: [...NLB_HEADERS],
    rows,
    rowNumbers,
    headerRowNumber: headerIndex + 1,
    statementCurrency,
    warnings,
  };
}

const PRESET: Partial<ImportMapping> = {
  date: COL.date,
  description: COL.purpose,
  counterparty: COL.name,
  debit: COL.debit,
  credit: COL.credit,
  balance: COL.balance,
  dateFormat: 'dd.MM.yyyy',
  decimalSeparator: ',',
};

/**
 * NLB Banka adapter, verified against ONE real export: the payment-account turnover report ("Промет во
 * период") of a resident MKD account. The layout recognizer flattens that report; dates, amounts and
 * duplicate detection then use the shared generic pipeline. Other NLB products (card statements, other
 * report types) are not covered until samples exist — see docs/IMPORT_ENGINE.md.
 */
export const nlbAdapter: StatementParser = {
  key: 'nlb-mk',
  label: 'NLB Banka — account turnover report (.xls)',
  bankCode: 'NLB_MK',
  formats: ['xls', 'xlsx'],
  validated: true,
  note: 'Verified against one real export (payment account turnover report). Other NLB reports are not covered.',
  detect: (table) => (table.layoutKey === NLB_LAYOUT_KEY ? 1 : 0),
  suggestMapping: (table) =>
    table.headers.length === NLB_HEADERS.length &&
    NLB_HEADERS.every((header, i) => table.headers[i] === header)
      ? PRESET
      : {},
  parseRows: (table: RawTable, context: ParseContext): ParsedRowResult[] =>
    genericParser.parseRows(table, context),
};
