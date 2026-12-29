import {
  CURRENCY_EXPONENTS,
  parseDecimalToMinor,
  type Currency,
  type ImportErrorCode,
  type ImportMapping,
  type ImportRowErrorDto,
} from '@finansii/shared';
import { normalizeText, tokenize } from '../../../shared/text';
import { detectDecimalSeparator, parseAmountText } from '../domain/amount';
import { parseDateText } from '../domain/date';
import type { NormalizedImportTx } from '../domain/dedupe';
import type { ParseContext, ParsedRowResult, RawTable, StatementParser } from './types';

// Header synonyms are suggestions only (English, Latin and Cyrillic Macedonian, after folding).
// They make the mapping screen start from a sensible guess; the user always confirms it.
const SYNONYMS: Record<
  | 'date'
  | 'bookingDate'
  | 'description'
  | 'amount'
  | 'debit'
  | 'credit'
  | 'currency'
  | 'reference'
  | 'counterparty'
  | 'bankCategory'
  | 'status'
  | 'balance'
  | 'externalReference',
  string[]
> = {
  date: [
    'date',
    'transaction date',
    'trans date',
    'datum',
    'datum na transakcija',
    'value date',
    'datum na valuta',
  ],
  bookingDate: [
    'booking date',
    'posting date',
    'posted',
    'datum na knizenje',
    'datum na proknizuvanje',
  ],
  description: [
    'description',
    'details',
    'narrative',
    'memo',
    'opis',
    'opis na transakcija',
    'namena',
    'svrha',
    'payment details',
  ],
  amount: ['amount', 'iznos', 'suma', 'sum', 'transaction amount'],
  debit: ['debit', 'debit amount', 'withdrawal', 'zadolzuvanje', 'isplata', 'dolzi'],
  credit: ['credit', 'credit amount', 'deposit', 'odobruvanje', 'uplata', 'priliv', 'pobaruva'],
  currency: ['currency', 'valuta', 'ccy'],
  reference: [
    'reference',
    'ref',
    'transaction id',
    'transaction reference',
    'referenca',
    'broj na transakcija',
    'id',
  ],
  externalReference: [
    'payment reference',
    'reference number',
    'poziv na broj',
    'external reference',
  ],
  counterparty: [
    'counterparty',
    'merchant',
    'payee',
    'beneficiary',
    'primatel',
    'korisnik',
    'platec',
    'name',
  ],
  bankCategory: ['bank category', 'category', 'kategorija'],
  status: ['status', 'state'],
  balance: ['balance', 'running balance', 'saldo', 'sostojba'],
};

type Field = keyof typeof SYNONYMS;
const FIELD_ORDER: Field[] = [
  'bookingDate',
  'date',
  'description',
  'amount',
  'debit',
  'credit',
  'currency',
  'externalReference',
  'reference',
  'counterparty',
  'bankCategory',
  'status',
  'balance',
];

export function suggestGenericMapping(headers: readonly string[]): Partial<ImportMapping> {
  const normalized = headers.map((header) => normalizeText(header));
  const taken = new Set<number>();
  const mapping: Record<string, number> = {};

  const pick = (
    field: Field,
    predicate: (header: string, tokens: string[]) => boolean,
  ): boolean => {
    const index = normalized.findIndex(
      (header, i) => !taken.has(i) && header !== '' && predicate(header, tokenize(header)),
    );
    if (index === -1) return false;
    taken.add(index);
    mapping[field] = index;
    return true;
  };

  for (const field of FIELD_ORDER) {
    const synonyms = SYNONYMS[field];
    // exact header match first, then "header contains the synonym as a whole word"
    if (!pick(field, (header) => synonyms.includes(header))) {
      pick(field, (header) => synonyms.some((synonym) => ` ${header} `.includes(` ${synonym} `)));
    }
  }

  // A single amount column and a debit/credit pair are mutually exclusive; prefer the split when both exist.
  if (mapping['debit'] !== undefined && mapping['credit'] !== undefined) delete mapping['amount'];
  else {
    delete mapping['debit'];
    delete mapping['credit'];
  }
  return mapping;
}

const PENDING_WORDS = new Set([
  'pending',
  'reserved',
  'hold',
  'authorised',
  'authorized',
  'rezervirano',
]);

function cell(row: readonly string[], index: number | undefined): string {
  return index === undefined ? '' : (row[index] ?? '').trim();
}

function error(code: ImportErrorCode, field: string, message: string): ImportRowErrorDto {
  return { code, field, message };
}

function inferSeparator(table: RawTable, mapping: ImportMapping): ',' | '.' | 'auto' {
  if (mapping.decimalSeparator !== 'auto') return mapping.decimalSeparator;
  const columns = [mapping.amount, mapping.debit, mapping.credit, mapping.balance].filter(
    (value): value is number => value !== undefined,
  );
  const samples = table.rows.flatMap((row) =>
    columns.map((index) => cell(row, index)).filter(Boolean),
  );
  return detectDecimalSeparator(samples) ?? 'auto';
}

export function parseGenericRows(table: RawTable, context: ParseContext): ParsedRowResult[] {
  const { mapping, accountCurrency } = context;
  const separator = inferSeparator(table, mapping);

  return table.rows.map((row): ParsedRowResult => {
    const errors: ImportRowErrorDto[] = [];

    const dateText = cell(row, mapping.date);
    let transactionDate = '';
    if (!dateText) errors.push(error('MISSING_DATE', 'date', 'The date is missing.'));
    else {
      const parsed = parseDateText(dateText, mapping.dateFormat);
      if (parsed.ok) transactionDate = parsed.value;
      else
        errors.push(
          error(
            'INVALID_DATE',
            'date',
            `"${dateText}" is not a recognised date. Choose the date format of the file.`,
          ),
        );
    }

    let bookingDate: string | null = null;
    const bookingText = cell(row, mapping.bookingDate);
    if (bookingText) {
      const parsed = parseDateText(bookingText, mapping.dateFormat);
      if (parsed.ok) bookingDate = parsed.value;
      else
        errors.push(
          error(
            'INVALID_DATE',
            'bookingDate',
            `"${bookingText}" is not a recognised booking date.`,
          ),
        );
    }

    const originalDescription = cell(row, mapping.description);
    if (!originalDescription)
      errors.push(error('MISSING_DESCRIPTION', 'description', 'The description is missing.'));

    // Currency: from the file when mapped, otherwise the account's. Never converted.
    let currency: Currency = accountCurrency;
    const currencyText = cell(row, mapping.currency).toUpperCase();
    if (currencyText) {
      if (!(currencyText in CURRENCY_EXPONENTS)) {
        errors.push(
          error('UNSUPPORTED_CURRENCY', 'currency', `Currency "${currencyText}" is not supported.`),
        );
      } else if (currencyText !== accountCurrency) {
        errors.push(
          error(
            'CURRENCY_MISMATCH',
            'currency',
            `The row is in ${currencyText} but the account is in ${accountCurrency}. Currencies are never converted automatically.`,
          ),
        );
      } else currency = currencyText;
    }

    // Amount: single signed column, or separate debit/credit columns.
    let amount = '';
    const parseAmountCell = (text: string, field: string): string | null => {
      const result = parseAmountText(text, separator);
      if (result.ok) return result.value;
      errors.push(
        result.code === 'AMBIGUOUS_AMOUNT'
          ? error(
              'AMBIGUOUS_AMOUNT',
              field,
              `"${text}" could mean two different amounts. Choose the file's decimal separator.`,
            )
          : error('INVALID_AMOUNT', field, `"${text}" is not a valid amount.`),
      );
      return null;
    };

    if (mapping.amount !== undefined) {
      const text = cell(row, mapping.amount);
      if (!text) errors.push(error('MISSING_AMOUNT', 'amount', 'The amount is missing.'));
      else amount = parseAmountCell(text, 'amount') ?? '';
    } else {
      const debitText = cell(row, mapping.debit);
      const creditText = cell(row, mapping.credit);
      const debit = debitText ? parseAmountCell(debitText, 'debit') : null;
      const credit = creditText ? parseAmountCell(creditText, 'credit') : null;
      const debitValue = debit !== null && !/^-?0+(\.0+)?$/.test(debit);
      const creditValue = credit !== null && !/^-?0+(\.0+)?$/.test(credit);
      if (!debitText && !creditText)
        errors.push(
          error('MISSING_AMOUNT', 'debit', 'Neither a debit nor a credit amount is present.'),
        );
      else if (debitValue && creditValue) {
        errors.push(
          error('AMBIGUOUS_SIGN', 'debit', 'Both a debit and a credit amount are present.'),
        );
      } else if (debitValue && debit !== null) amount = `-${debit.replace(/^-/, '')}`;
      else if (creditValue && credit !== null) amount = credit.replace(/^-/, '');
      else if (debit !== null || credit !== null) amount = '0';
    }

    let amountMinor = 0n;
    if (amount) {
      try {
        amountMinor = parseDecimalToMinor(amount, currency);
        if (amountMinor === 0n) {
          errors.push(error('ZERO_AMOUNT', 'amount', 'Zero-amount rows are not imported.'));
        }
      } catch {
        errors.push(
          error(
            'TOO_MANY_DECIMALS',
            'amount',
            `${currency} allows at most ${CURRENCY_EXPONENTS[currency]} decimal places.`,
          ),
        );
      }
    }

    let balanceAfterMinor: bigint | null = null;
    const balanceText = cell(row, mapping.balance);
    if (balanceText) {
      const parsed = parseAmountText(balanceText, separator);
      if (parsed.ok) {
        try {
          balanceAfterMinor = parseDecimalToMinor(parsed.value, currency);
        } catch {
          errors.push(
            error('INVALID_BALANCE', 'balance', 'The balance has too many decimal places.'),
          );
        }
      } else
        errors.push(
          error('INVALID_BALANCE', 'balance', `"${balanceText}" is not a valid balance.`),
        );
    }

    if (errors.length > 0) return { tx: null, errors };

    const statusText = normalizeText(cell(row, mapping.status));
    const tx: NormalizedImportTx = {
      transactionDate,
      bookingDate,
      description: originalDescription.replace(/\s+/g, ' ').slice(0, 500),
      originalDescription: originalDescription.slice(0, 1000),
      amount,
      amountMinor,
      currency,
      bankReference: cell(row, mapping.reference).slice(0, 120) || null,
      externalReference: cell(row, mapping.externalReference).slice(0, 200) || null,
      counterpartyName: cell(row, mapping.counterparty).slice(0, 200) || null,
      bankCategory: cell(row, mapping.bankCategory).slice(0, 120) || null,
      status: PENDING_WORDS.has(statusText) ? 'PENDING' : 'COMPLETED',
      balanceAfterMinor,
    };
    return { tx, errors };
  });
}

export const genericParser: StatementParser = {
  key: 'generic',
  label: 'Generic CSV / Excel (map the columns yourself)',
  bankCode: null,
  formats: ['csv', 'xlsx'],
  validated: true,
  note: 'Works with any bank export that has a date, description and amount (or debit/credit) column.',
  detect: () => 0.1,
  suggestMapping: (table) => suggestGenericMapping(table.headers),
  parseRows: parseGenericRows,
};
