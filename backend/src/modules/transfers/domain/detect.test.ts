import { describe, expect, it } from 'vitest';
import { detectConversions, detectTransfers, type TransferCandidate } from './detect';

let seq = 0;
const tx = (overrides: Partial<TransferCandidate> & { amount: string }): TransferCandidate => {
  seq += 1;
  const { amount, ...rest } = overrides;
  return {
    id: `t${String(seq).padStart(3, '0')}`,
    accountId: 'acc-a',
    amountMinor: BigInt(amount.replace('.', '')),
    currency: 'MKD',
    transactionDate: '2026-01-10',
    description: 'PAYMENT',
    ...rest,
  };
};

describe('detectTransfers', () => {
  it('pairs an outflow and an inflow of the same amount in different accounts', () => {
    const out = tx({ amount: '-5000.00', accountId: 'checking' });
    const inc = tx({ amount: '5000.00', accountId: 'savings' });
    const { transfers, ambiguous } = detectTransfers([out, inc]);
    expect(ambiguous).toBe(0);
    expect(transfers).toEqual([
      {
        fromId: out.id,
        toId: inc.id,
        score: 70,
        reason: 'same amount and currency, same day',
        auto: false,
      },
    ]);
  });

  it('confirms automatically only with strong evidence: same day plus transfer wording', () => {
    const out = tx({
      amount: '-5000.00',
      accountId: 'checking',
      description: 'Prenos na sopstvena smetka',
    });
    const inc = tx({ amount: '5000.00', accountId: 'savings' });
    const [found] = detectTransfers([out, inc]).transfers;
    expect(found).toMatchObject({ score: 95, auto: true });
    expect(found?.reason).toContain('transfer wording');

    // wording but two days apart -> only a suggestion
    const later = tx({ amount: '5000.00', accountId: 'savings', transactionDate: '2026-01-12' });
    expect(detectTransfers([out, later]).transfers[0]).toMatchObject({ score: 75, auto: false });
  });

  it('does not pair across currencies, within one account, or beyond the day window', () => {
    const out = tx({ amount: '-100.00', accountId: 'a' });
    expect(
      detectTransfers([out, tx({ amount: '100.00', accountId: 'b', currency: 'EUR' })]).transfers,
    ).toHaveLength(0);
    expect(detectTransfers([out, tx({ amount: '100.00', accountId: 'a' })]).transfers).toHaveLength(
      0,
    );
    expect(
      detectTransfers([
        out,
        tx({ amount: '100.00', accountId: 'b', transactionDate: '2026-01-14' }),
      ]).transfers,
    ).toHaveLength(0);
    expect(detectTransfers([out, tx({ amount: '100.01', accountId: 'b' })]).transfers).toHaveLength(
      0,
    );
    expect(
      detectTransfers([
        out,
        tx({ amount: '100.00', accountId: 'b', transactionDate: '2026-01-13' }),
      ]).transfers,
    ).toHaveLength(1);
  });

  it('never guesses when a side has more than one possible counterpart', () => {
    const out = tx({ amount: '-100.00', accountId: 'a' });
    const one = tx({ amount: '100.00', accountId: 'b' });
    const two = tx({ amount: '100.00', accountId: 'c' });
    const result = detectTransfers([out, one, two]);
    expect(result.transfers).toHaveLength(0);
    expect(result.ambiguous).toBe(1);

    // two outflows competing for one inflow is equally ambiguous
    const out2 = tx({ amount: '-100.00', accountId: 'c' });
    const both = detectTransfers([out, out2, one]);
    expect(both.transfers).toHaveLength(0);
    expect(both.ambiguous).toBe(2);
  });

  it('finds several independent transfers at once', () => {
    const a = [tx({ amount: '-100.00', accountId: 'a' }), tx({ amount: '100.00', accountId: 'b' })];
    const b = [
      tx({ amount: '-250.00', accountId: 'a', transactionDate: '2026-02-01' }),
      tx({ amount: '250.00', accountId: 'c', transactionDate: '2026-02-02' }),
    ];
    const { transfers } = detectTransfers([...a, ...b]);
    expect(transfers).toHaveLength(2);
    expect(transfers.map((t) => t.score)).toEqual([70, 60]);
  });

  it('is deterministic regardless of input order', () => {
    const items = [
      tx({ amount: '-100.00', accountId: 'a' }),
      tx({ amount: '100.00', accountId: 'b' }),
      tx({ amount: '-70.00', accountId: 'a', description: 'transfer' }),
      tx({ amount: '70.00', accountId: 'c' }),
    ];
    expect(detectTransfers([...items].reverse())).toEqual(detectTransfers(items));
  });

  it('ignores a lone leg', () => {
    expect(detectTransfers([tx({ amount: '-100.00' })])).toEqual({ transfers: [], ambiguous: 0 });
    expect(detectTransfers([])).toEqual({ transfers: [], ambiguous: 0 });
  });
});

describe('detectConversions', () => {
  const HINT = 'Електронско уплата на ТРС во друга валута';
  const usd = (amount: string, date: string, description = 'Currency exchange') =>
    tx({ accountId: 'usd', currency: 'USD', transactionDate: date, description, amount });
  const mkd = (amount: string, date: string, description = HINT) =>
    tx({ accountId: 'mkd', currency: 'MKD', transactionDate: date, description, amount });

  it('pairs a conversion in another currency but never confirms it', () => {
    const out = usd('-100000', '2026-03-05');
    const inc = mkd('5500000', '2026-03-05');
    const result = detectConversions([out, inc]);
    expect(result.conversions).toHaveLength(1);
    expect(result.conversions[0]).toMatchObject({ fromId: out.id, toId: inc.id, auto: false });
    expect(result.conversions[0]?.reason).toContain('USD → MKD');
  });

  it('needs exchange wording on at least one side', () => {
    const result = detectConversions([
      usd('-100000', '2026-03-05', 'Payment'),
      mkd('5500000', '2026-03-05', 'Deposit'),
    ]);
    expect(result.conversions).toEqual([]);
  });

  it('pairs several conversions on one day in order of size', () => {
    const small = usd('-100000', '2026-03-05');
    const big = usd('-300000', '2026-03-05');
    const smallIn = mkd('5500000', '2026-03-05');
    const bigIn = mkd('16800000', '2026-03-05');
    const result = detectConversions([big, smallIn, small, bigIn]);
    const pairs = new Map(result.conversions.map((c) => [c.fromId, c.toId]));
    expect(pairs.get(small.id)).toBe(smallIn.id);
    expect(pairs.get(big.id)).toBe(bigIn.id);
  });

  it('refuses to guess when the counts differ, and counts the ambiguity', () => {
    const result = detectConversions([
      usd('-100000', '2026-03-05'),
      usd('-200000', '2026-03-05'),
      mkd('5500000', '2026-03-05'),
    ]);
    expect(result.conversions).toEqual([]);
    expect(result.ambiguous).toBeGreaterThan(0);
  });

  it('finds a unique counterpart a day or two away, and ignores the same currency or account', () => {
    const out = usd('-100000', '2026-03-05');
    const inc = mkd('5500000', '2026-03-07');
    expect(detectConversions([out, inc]).conversions).toHaveLength(1);
    expect(detectConversions([out, mkd('5500000', '2026-03-10')]).conversions).toEqual([]);
    const sameCurrency = tx({
      accountId: 'other',
      currency: 'USD',
      description: HINT,
      amount: '5500000',
      transactionDate: '2026-03-05',
    });
    expect(detectConversions([out, sameCurrency]).conversions).toEqual([]);
  });
});
