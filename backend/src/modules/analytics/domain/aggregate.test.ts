import { describe, expect, it } from 'vitest';
import {
  computeOverview,
  effectOf,
  granularityFor,
  type AnalyticsTx,
  type AnalyticsTxType,
} from './aggregate';

const tx = (
  type: AnalyticsTxType,
  amountMinor: bigint,
  date = '2026-03-10',
  extra: Partial<AnalyticsTx> = {},
): AnalyticsTx => ({
  type,
  status: 'COMPLETED',
  amountMinor,
  date,
  categoryId: null,
  merchantId: null,
  accountType: 'CHECKING',
  ...extra,
});
const range = { from: '2026-01-01', to: '2026-03-31' };

describe('effectOf', () => {
  it('maps every transaction type onto income and expense', () => {
    expect(effectOf(tx('INCOME', 5000n))).toEqual({ income: 5000n, expense: 0n });
    expect(effectOf(tx('EXPENSE', -1200n))).toEqual({ income: 0n, expense: 1200n });
    // A refund lowers spending.
    expect(effectOf(tx('REFUND', 300n))).toEqual({ income: 0n, expense: -300n });
    // A reversal undoes whichever side it came from.
    expect(effectOf(tx('REVERSAL', 300n))).toEqual({ income: 0n, expense: -300n });
    expect(effectOf(tx('REVERSAL', -300n))).toEqual({ income: -300n, expense: 0n });
    expect(effectOf(tx('TRANSFER', -900n))).toEqual({ income: 0n, expense: 0n });
  });
});

describe('computeOverview', () => {
  it('computes income, expenses, net and savings rate with exact integer arithmetic', () => {
    const result = computeOverview(
      [tx('INCOME', 100_000n), tx('EXPENSE', -33_333n), tx('EXPENSE', -1n)],
      range,
    );
    expect(result.income).toBe(100_000n);
    expect(result.expenses).toBe(33_334n);
    expect(result.net).toBe(66_666n);
    expect(result.transactionCount).toBe(3);
  });

  it('never counts transfers as income or expense, and reports them', () => {
    const result = computeOverview(
      [
        tx('INCOME', 100_000n),
        tx('TRANSFER', -40_000n),
        tx('TRANSFER', 40_000n, '2026-03-10', { accountType: 'SAVINGS' }),
      ],
      range,
    );
    expect(result.income).toBe(100_000n);
    expect(result.expenses).toBe(0n);
    expect(result.transfersExcluded).toEqual({ count: 1, amount: 40_000n });
    expect(result.transactionCount).toBe(1);
  });

  it('measures savings as net movement on savings accounts, and the rate against income', () => {
    const result = computeOverview(
      [
        tx('INCOME', 200_000n),
        tx('TRANSFER', 30_000n, '2026-03-10', { accountType: 'SAVINGS' }),
        tx('TRANSFER', -5_000n, '2026-03-12', { accountType: 'SAVINGS' }),
      ],
      range,
    );
    expect(result.saved).toBe(25_000n);
    expect(result.savingsRate).toBe('12.5');
  });

  it('has no savings rate without income instead of dividing by zero', () => {
    const result = computeOverview([tx('EXPENSE', -100n)], range);
    expect(result.savingsRate).toBeNull();
  });

  it('nets refunds against spending, in the category too', () => {
    const result = computeOverview(
      [
        tx('EXPENSE', -10_000n, '2026-03-10', { categoryId: 'shopping' }),
        tx('REFUND', 4_000n, '2026-03-12', { categoryId: 'shopping' }),
      ],
      range,
    );
    expect(result.expenses).toBe(6_000n);
    expect(result.categories).toMatchObject([{ categoryId: 'shopping', amount: 6_000n, count: 2 }]);
  });

  it('counts only completed items and reports pending ones', () => {
    const result = computeOverview(
      [
        tx('EXPENSE', -1_000n),
        { ...tx('EXPENSE', -9_000n), status: 'PENDING' },
        { ...tx('EXPENSE', -7_000n), status: 'CANCELLED' },
      ],
      range,
    );
    expect(result.expenses).toBe(1_000n);
    expect(result.pendingCount).toBe(1);
  });

  it('ranks categories with shares and flags uncategorized spending', () => {
    const result = computeOverview(
      [tx('EXPENSE', -7_500n, '2026-03-10', { categoryId: 'food' }), tx('EXPENSE', -2_500n)],
      range,
    );
    expect(result.categories.map((c) => [c.categoryId, c.share])).toEqual([
      ['food', '75.0'],
      [null, '25.0'],
    ]);
    expect(result.uncategorized).toEqual({ count: 1, amount: 2_500n });
  });

  it('ranks merchants and ignores income in the merchant view', () => {
    const result = computeOverview(
      [
        tx('EXPENSE', -500n, '2026-03-10', { merchantId: 'm-a' }),
        tx('EXPENSE', -900n, '2026-03-11', { merchantId: 'm-b' }),
        tx('INCOME', 5_000n, '2026-03-12', { merchantId: 'm-a' }),
      ],
      range,
    );
    expect(result.merchants.map((m) => m.merchantId)).toEqual(['m-b', 'm-a']);
    expect(result.merchants[1]?.amount).toBe(500n);
  });

  it('builds a continuous monthly trend, including empty months', () => {
    const result = computeOverview(
      [tx('INCOME', 1_000n, '2026-01-05'), tx('EXPENSE', -400n, '2026-03-20')],
      range,
    );
    expect(result.granularity).toBe('month');
    expect(result.trend).toEqual([
      { period: '2026-01', income: 1_000n, expenses: 0n, net: 1_000n },
      { period: '2026-02', income: 0n, expenses: 0n, net: 0n },
      { period: '2026-03', income: 0n, expenses: 400n, net: -400n },
    ]);
  });

  it('uses daily buckets for short periods and handles the year boundary', () => {
    expect(granularityFor('2026-03-01', '2026-03-31')).toBe('day');
    expect(granularityFor('2026-01-01', '2026-03-31')).toBe('month');
    const result = computeOverview([tx('EXPENSE', -100n, '2026-01-02')], {
      from: '2025-11-15',
      to: '2026-02-10',
    });
    expect(result.trend.map((p) => p.period)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('is deterministic: the same input in any order gives the same result', () => {
    const items = [
      tx('EXPENSE', -100n, '2026-03-01', { categoryId: 'b' }),
      tx('EXPENSE', -100n, '2026-03-02', { categoryId: 'a' }),
      tx('INCOME', 900n, '2026-03-03'),
    ];
    expect(computeOverview([...items].reverse(), range)).toEqual(computeOverview(items, range));
  });
});

describe('conversions between currencies', () => {
  const converted = (amountMinor: bigint, otherMinor: bigint, other = 'USD') =>
    tx('TRANSFER', amountMinor, '2026-03-10', {
      conversion: { currency: other, amountMinor: otherMinor },
    });

  it('counts the receiving side as labelled income and reports it', () => {
    const result = computeOverview(
      [converted(16_700_000n, -300_000n), converted(5_500_000n, -100_000n)],
      range,
    );
    expect(result.income).toBe(22_200_000n);
    expect(result.incomeConverted).toBe(22_200_000n);
    expect(result.conversionsIn).toEqual([
      { currency: 'USD', amount: 22_200_000n, otherAmount: 400_000n, count: 2 },
    ]);
    expect(result.transfersExcluded.count).toBe(0);
    expect(result.trend.find((p) => p.period === '2026-03')?.income).toBe(22_200_000n);
  });

  it('treats the sending side as neither income nor expense', () => {
    const result = computeOverview(
      [tx('INCOME', 350_000n), converted(-300_000n, 16_700_000n, 'MKD')],
      range,
    );
    expect(result.income).toBe(350_000n);
    expect(result.expenses).toBe(0n);
    expect(result.conversionsOut).toEqual([
      { currency: 'MKD', amount: 300_000n, otherAmount: 16_700_000n, count: 1 },
    ]);
  });

  it('keeps ordinary transfers excluded when there is no conversion', () => {
    const result = computeOverview([tx('TRANSFER', 5_000n)], range);
    expect(result.income).toBe(0n);
    expect(result.conversionsIn).toEqual([]);
  });
});
