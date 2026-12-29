import { describe, expect, it } from 'vitest';
import { detectTransfers, type TransferCandidate } from './detect';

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
