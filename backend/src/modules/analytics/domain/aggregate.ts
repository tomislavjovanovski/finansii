import { percentOf } from '@finansii/shared';

/**
 * Pure, deterministic analytics over already-selected transactions. No database, no clock, no floats:
 * every amount is a signed bigint in minor units of ONE currency (currencies are never mixed).
 *
 * Definitions (also documented in docs/ANALYTICS.md):
 * - Only COMPLETED transactions count. PENDING ones are reported separately; CANCELLED are ignored.
 * - income    = INCOME amounts, minus REVERSALs of income (negative reversals).
 * - expenses  = -(EXPENSE amounts), minus REFUNDs and positive REVERSALs, so a refund lowers spending.
 * - TRANSFER  is never income or expense. It is reported as `transfersExcluded` for transparency.
 * - CONVERSION (a transfer to/from another currency): the receiving side counts as income, labelled as converted,
 *   because that money really arrived in this currency; the sending side is neither income nor expense.
 *   Currencies are never summed, so the original income and the converted money are never double counted.
 * - saved     = net transfers on SAVINGS accounts (inflows minus outflows).
 * - net       = income - expenses (cash flow, not a bank balance).
 * - savingsRate = saved / income, undefined (null) when there is no income.
 */

export type AnalyticsTxType = 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'REFUND' | 'REVERSAL';
export type AnalyticsTxStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export interface AnalyticsTx {
  type: AnalyticsTxType;
  status: AnalyticsTxStatus;
  /** Signed, minor units. */
  amountMinor: bigint;
  /** `YYYY-MM-DD` */
  date: string;
  categoryId: string | null;
  merchantId: string | null;
  accountType: string;
  /** Set on a TRANSFER leg whose counterpart is in another currency. `amountMinor` is that leg's own amount. */
  conversion?: { currency: string; amountMinor: bigint } | undefined;
  /** True for income declared once (not a real transaction). It counts as income and is reported separately. */
  declared?: boolean | undefined;
}

export interface CategoryTotal {
  categoryId: string | null;
  amount: bigint;
  count: number;
}

export interface MerchantTotal {
  merchantId: string;
  amount: bigint;
  count: number;
}

export interface ConversionTotal {
  /** The other currency. */
  currency: string;
  /** In this view's currency. */
  amount: bigint;
  /** In the other currency (minor units of that currency). */
  otherAmount: bigint;
  count: number;
}

export interface Overview {
  income: bigint;
  incomeConverted: bigint;
  incomeDeclared: bigint;
  conversionsIn: ConversionTotal[];
  conversionsOut: ConversionTotal[];
  expenses: bigint;
  net: bigint;
  saved: bigint;
  savingsRate: string | null;
  transactionCount: number;
  pendingCount: number;
  transfersExcluded: { count: number; amount: bigint };
  uncategorized: { count: number; amount: bigint };
  categories: (CategoryTotal & { share: string | null })[];
  merchants: MerchantTotal[];
  granularity: 'day' | 'month';
  trend: { period: string; income: bigint; expenses: bigint; net: bigint }[];
}

const DAY_MS = 86_400_000;
const MAX_DAY_BUCKETS = 62;

const utc = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function granularityFor(from: string, to: string): 'day' | 'month' {
  return (utc(to) - utc(from)) / DAY_MS + 1 <= MAX_DAY_BUCKETS ? 'day' : 'month';
}

function periodsBetween(from: string, to: string, granularity: 'day' | 'month'): string[] {
  const periods: string[] = [];
  if (granularity === 'day') {
    for (let ms = utc(from); ms <= utc(to); ms += DAY_MS) periods.push(isoOf(ms));
    return periods;
  }
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const lastYear = Number(to.slice(0, 4));
  const lastMonth = Number(to.slice(5, 7));
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    periods.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return periods;
}

/** How a transaction moves the two sides of the ledger. Positive `expense` means more spending. */
export function effectOf(tx: Pick<AnalyticsTx, 'type' | 'amountMinor'>): {
  income: bigint;
  expense: bigint;
} {
  switch (tx.type) {
    case 'INCOME':
      return { income: tx.amountMinor, expense: 0n };
    case 'EXPENSE':
    case 'REFUND':
      return { income: 0n, expense: -tx.amountMinor };
    case 'REVERSAL':
      // Money coming back reverses a payment; money going back reverses income.
      return tx.amountMinor >= 0n
        ? { income: 0n, expense: -tx.amountMinor }
        : { income: tx.amountMinor, expense: 0n };
    case 'TRANSFER':
      return { income: 0n, expense: 0n };
  }
}

const byAmountThenKey =
  <T extends { amount: bigint }>(key: (item: T) => string) =>
  (a: T, b: T): number =>
    a.amount === b.amount ? key(a).localeCompare(key(b)) : a.amount > b.amount ? -1 : 1;

export function computeOverview(
  txs: readonly AnalyticsTx[],
  range: { from: string; to: string },
  options: { merchantLimit?: number } = {},
): Overview {
  const granularity = granularityFor(range.from, range.to);
  const buckets = new Map(
    periodsBetween(range.from, range.to, granularity).map((period) => [
      period,
      { income: 0n, expenses: 0n },
    ]),
  );
  const bucketKey = (date: string) => (granularity === 'day' ? date : date.slice(0, 7));

  let income = 0n;
  let incomeConverted = 0n;
  let incomeDeclared = 0n;
  const conversionsIn = new Map<string, ConversionTotal>();
  const conversionsOut = new Map<string, ConversionTotal>();
  let expenses = 0n;
  let saved = 0n;
  let counted = 0;
  let pending = 0;
  const transfers = { count: 0, amount: 0n };
  const uncategorized = { count: 0, amount: 0n };
  const byCategory = new Map<string | null, CategoryTotal>();
  const byMerchant = new Map<string, MerchantTotal>();

  for (const tx of txs) {
    if (tx.status === 'CANCELLED') continue;
    if (tx.status === 'PENDING') {
      pending += 1;
      continue;
    }

    const noteConversion = (inbound: boolean): void => {
      if (!tx.conversion) return;
      const side = inbound ? conversionsIn : conversionsOut;
      const total = side.get(tx.conversion.currency) ?? {
        currency: tx.conversion.currency,
        amount: 0n,
        otherAmount: 0n,
        count: 0,
      };
      total.amount += inbound ? tx.amountMinor : -tx.amountMinor;
      total.otherAmount +=
        tx.conversion.amountMinor < 0n ? -tx.conversion.amountMinor : tx.conversion.amountMinor;
      total.count += 1;
      side.set(tx.conversion.currency, total);
    };

    if (tx.type === 'TRANSFER' && tx.conversion) {
      const inbound = tx.amountMinor > 0n;
      noteConversion(inbound);
      if (inbound) {
        counted += 1;
        income += tx.amountMinor;
        incomeConverted += tx.amountMinor;
        const bucket = buckets.get(bucketKey(tx.date));
        if (bucket) bucket.income += tx.amountMinor;
      }
      continue;
    }

    if (tx.type === 'TRANSFER') {
      if (tx.amountMinor < 0n) {
        transfers.count += 1;
        transfers.amount += -tx.amountMinor;
      }
      if (tx.accountType === 'SAVINGS') saved += tx.amountMinor;
      continue;
    }

    const effect = effectOf(tx);
    counted += 1;
    income += effect.income;
    if (tx.declared) incomeDeclared += effect.income;
    // A payment the person marked as converted foreign income is ordinary income, labelled as converted.
    if (tx.conversion && tx.type === 'INCOME' && tx.amountMinor > 0n) {
      noteConversion(true);
      incomeConverted += tx.amountMinor;
    }
    expenses += effect.expense;
    const bucket = buckets.get(bucketKey(tx.date));
    if (bucket) {
      bucket.income += effect.income;
      bucket.expenses += effect.expense;
    }

    // Category and merchant views follow the spending side only.
    if (effect.expense !== 0n) {
      const category = byCategory.get(tx.categoryId) ?? {
        categoryId: tx.categoryId,
        amount: 0n,
        count: 0,
      };
      category.amount += effect.expense;
      category.count += 1;
      byCategory.set(tx.categoryId, category);
      if (tx.categoryId === null) {
        uncategorized.count += 1;
        uncategorized.amount += effect.expense;
      }
      if (tx.merchantId) {
        const merchant = byMerchant.get(tx.merchantId) ?? {
          merchantId: tx.merchantId,
          amount: 0n,
          count: 0,
        };
        merchant.amount += effect.expense;
        merchant.count += 1;
        byMerchant.set(tx.merchantId, merchant);
      }
    }
  }

  const categories = [...byCategory.values()]
    .filter((entry) => entry.amount !== 0n)
    .sort(byAmountThenKey((entry) => entry.categoryId ?? ''))
    .map((entry) => ({ ...entry, share: percentOf(entry.amount, expenses, 1) }));
  const merchants = [...byMerchant.values()]
    .filter((entry) => entry.amount > 0n)
    .sort(byAmountThenKey((entry) => entry.merchantId))
    .slice(0, options.merchantLimit ?? 10);

  const byCurrency = (a: ConversionTotal, b: ConversionTotal) =>
    a.currency.localeCompare(b.currency);
  return {
    income,
    incomeConverted,
    incomeDeclared,
    conversionsIn: [...conversionsIn.values()].sort(byCurrency),
    conversionsOut: [...conversionsOut.values()].sort(byCurrency),
    expenses,
    net: income - expenses,
    saved,
    savingsRate: income > 0n ? percentOf(saved, income, 1) : null,
    transactionCount: counted,
    pendingCount: pending,
    transfersExcluded: transfers,
    uncategorized,
    categories,
    merchants,
    granularity,
    trend: [...buckets.entries()].map(([period, bucket]) => ({
      period,
      income: bucket.income,
      expenses: bucket.expenses,
      net: bucket.income - bucket.expenses,
    })),
  };
}
