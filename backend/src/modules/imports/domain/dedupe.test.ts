import { describe, expect, it } from 'vitest';
import {
  classifyRows,
  fingerprintFor,
  fingerprintKey,
  type ExistingIndex,
  type ExistingTx,
  type NormalizedImportTx,
} from './dedupe';

const ACCOUNT = 'acc-1';

function tx(overrides: Partial<NormalizedImportTx> = {}): NormalizedImportTx {
  const amount = overrides.amount ?? '-125.50';
  const description = overrides.description ?? 'LIDL SKOPJE';
  return {
    transactionDate: '2026-01-15',
    bookingDate: null,
    description,
    originalDescription: description,
    amount,
    amountMinor: BigInt(amount.replace('.', '')),
    currency: 'MKD',
    bankReference: null,
    externalReference: null,
    counterpartyName: null,
    bankCategory: null,
    status: 'COMPLETED',
    balanceAfterMinor: null,
    ...overrides,
  };
}

function existingOf(source: NormalizedImportTx, extra: Partial<ExistingTx> = {}): ExistingTx {
  return {
    id: extra.id ?? `ex-${Math.random().toString(36).slice(2, 8)}`,
    bankReference: source.bankReference,
    fingerprint: fingerprintFor(ACCOUNT, source),
    fingerprintSeq: 1,
    status: source.status,
    amountMinor: source.amountMinor,
    currency: source.currency,
    transactionDate: source.transactionDate,
    description: source.description,
    deleted: false,
    ...extra,
  };
}

function indexOf(...items: ExistingTx[]): ExistingIndex {
  return {
    byReference: new Map(
      items.filter((e) => e.bankReference).map((e) => [e.bankReference as string, e]),
    ),
    byFingerprint: new Map(items.map((e) => [fingerprintKey(e.fingerprint, e.fingerprintSeq), e])),
    candidates: items,
  };
}

const NONE = indexOf();

function classify(rows: (NormalizedImportTx | null)[], index: ExistingIndex = NONE) {
  return classifyRows(
    ACCOUNT,
    rows.map((row, i) => ({ rowIndex: i + 2, tx: row })),
    index,
  );
}

describe('classifyRows: new data and legitimate repeats', () => {
  it('marks everything NEW against an empty history', () => {
    const result = classify([tx(), tx({ description: 'KAM' })]);
    expect(result.map((r) => r.decision)).toEqual(['NEW', 'NEW']);
  });

  it('keeps two genuine identical purchases on the same day (increasing occurrence number)', () => {
    const result = classify([tx(), tx()]);
    expect(result.map((r) => r.decision)).toEqual(['NEW', 'NEW']);
    expect(result.map((r) => r.fingerprintSeq)).toEqual([1, 2]);
    expect(result[0]?.fingerprint).toBe(result[1]?.fingerprint);
  });

  it('marks unparseable rows INVALID without consuming an occurrence number', () => {
    const result = classify([null, tx(), null, tx()]);
    expect(result.map((r) => r.decision)).toEqual(['INVALID', 'NEW', 'INVALID', 'NEW']);
    expect(result[1]?.fingerprintSeq).toBe(1);
    expect(result[3]?.fingerprintSeq).toBe(2);
  });
});

describe('classifyRows: bank reference (highest priority)', () => {
  const ref = (extra: Partial<NormalizedImportTx> = {}) => tx({ bankReference: 'REF-1', ...extra });

  it('treats an identical existing reference as a certain duplicate', () => {
    const stored = existingOf(ref(), { id: 'e1' });
    const [row] = classify([ref()], indexOf(stored));
    expect(row).toMatchObject({
      decision: 'DUPLICATE',
      note: 'EXACT_REFERENCE',
      matchedTransactionId: 'e1',
    });
  });

  it('matches by reference even if the description text changed', () => {
    const stored = existingOf(ref({ description: 'LIDL SKOPJE 12' }), { id: 'e1' });
    expect(classify([ref({ description: 'Lidl Skopje' })], indexOf(stored))[0]?.decision).toBe(
      'DUPLICATE',
    );
  });

  it('sends a same-reference row with a different amount to review instead of dropping it', () => {
    const stored = existingOf(ref(), { id: 'e1' });
    const [row] = classify([ref({ amount: '-130.00' })], indexOf(stored));
    expect(row).toMatchObject({
      decision: 'NEEDS_REVIEW',
      reviewReason: 'REFERENCE_CONFLICT',
      matchedTransactionId: 'e1',
    });
  });

  it('flags a repeated reference inside one file as a duplicate row', () => {
    const result = classify([ref(), ref({ description: 'other text' })]);
    expect(result.map((r) => r.decision)).toEqual(['NEW', 'DUPLICATE']);
    expect(result[1]?.note).toBe('REPEATED_IN_FILE');
  });

  it('reports a re-imported transaction the user deleted, without resurrecting it', () => {
    const stored = existingOf(ref(), { id: 'e1', deleted: true });
    expect(classify([ref()], indexOf(stored))[0]).toMatchObject({
      decision: 'DUPLICATE',
      note: 'PREVIOUSLY_DELETED',
    });
  });

  it('asks for review when an earlier export without references reappears with one', () => {
    const noRef = tx();
    const stored = existingOf(noRef, { id: 'e1' });
    const [row] = classify([tx({ bankReference: 'REF-9' })], indexOf(stored));
    expect(row).toMatchObject({ decision: 'NEEDS_REVIEW', reviewReason: 'POSSIBLE_DUPLICATE' });
  });

  it('distinguishes two different references even for identical-looking rows', () => {
    const result = classify([ref(), tx({ bankReference: 'REF-2' })]);
    expect(result.map((r) => r.decision)).toEqual(['NEW', 'NEW']);
  });
});

describe('classifyRows: fingerprint fallback and overlapping exports', () => {
  it('marks an exact (fingerprint, occurrence) match as a duplicate', () => {
    const stored = existingOf(tx(), { id: 'e1' });
    expect(classify([tx()], indexOf(stored))[0]).toMatchObject({
      decision: 'DUPLICATE',
      note: 'EXACT_FINGERPRINT',
    });
  });

  it('re-importing the same overlapping rows yields no new rows', () => {
    const a = tx();
    const b = tx({ description: 'KAM', transactionDate: '2026-01-16' });
    const stored = indexOf(existingOf(a), existingOf(b));
    expect(classify([a, b], stored).map((r) => r.decision)).toEqual(['DUPLICATE', 'DUPLICATE']);
  });

  it('keeps the second of two identical purchases when only one was imported before', () => {
    const stored = indexOf(existingOf(tx(), { id: 'e1' }));
    expect(classify([tx(), tx()], stored).map((r) => r.decision)).toEqual(['DUPLICATE', 'NEW']);
  });

  it('skips both when both were already imported', () => {
    const stored = indexOf(
      existingOf(tx(), { id: 'e1' }),
      existingOf(tx(), { id: 'e2', fingerprintSeq: 2 }),
    );
    expect(classify([tx(), tx()], stored).map((r) => r.decision)).toEqual([
      'DUPLICATE',
      'DUPLICATE',
    ]);
  });

  it('is not fooled by cosmetic differences in the description', () => {
    const stored = indexOf(existingOf(tx({ description: 'LIDL SKOPJE' })));
    expect(classify([tx({ description: 'lidl   skopje' })], stored)[0]?.decision).toBe('DUPLICATE');
  });
});

describe('classifyRows: refunds and reversals are never duplicates', () => {
  it('imports a refund of the same amount and description as a new transaction', () => {
    const stored = indexOf(existingOf(tx({ amount: '-125.50' })));
    const [row] = classify([tx({ amount: '125.50' })], stored);
    expect(row?.decision).toBe('NEW');
  });

  it('imports a reversal (opposite sign) on a later date', () => {
    const stored = indexOf(existingOf(tx({ amount: '-125.50' })));
    expect(
      classify(
        [
          tx({
            amount: '125.50',
            transactionDate: '2026-01-17',
            description: 'STORNO LIDL SKOPJE',
          }),
        ],
        stored,
      )[0]?.decision,
    ).toBe('NEW');
  });
});

describe('classifyRows: pending transactions that completed', () => {
  const pending = existingOf(tx({ status: 'PENDING', description: 'LIDL SKOPJE CARD' }), {
    id: 'p1',
  });

  it('asks whether the completed row replaces the pending one', () => {
    const [row] = classify(
      [tx({ transactionDate: '2026-01-17', description: 'LIDL SKOPJE' })],
      indexOf(pending),
    );
    expect(row).toMatchObject({
      decision: 'NEEDS_REVIEW',
      reviewReason: 'PENDING_COMPLETION',
      matchedTransactionId: 'p1',
    });
  });

  it('does not link when outside the date window or when the text is unrelated', () => {
    expect(
      classify(
        [tx({ transactionDate: '2026-02-20', description: 'LIDL SKOPJE' })],
        indexOf(pending),
      )[0]?.decision,
    ).toBe('NEW');
    expect(classify([tx({ description: 'SALARY JANUARY' })], indexOf(pending))[0]?.decision).toBe(
      'NEW',
    );
  });

  it('does not treat a pending incoming row as a completion', () => {
    const [row] = classify(
      [tx({ status: 'PENDING', description: 'LIDL SKOPJE', transactionDate: '2026-01-16' })],
      indexOf(pending),
    );
    expect(row?.decision).toBe('NEW');
  });

  it('never lets two rows claim the same pending transaction', () => {
    const rows = [
      tx({ transactionDate: '2026-01-16', description: 'LIDL SKOPJE' }),
      tx({ transactionDate: '2026-01-17', description: 'LIDL SKOPJE CARD' }),
    ];
    expect(classify(rows, indexOf(pending)).map((r) => r.decision)).toEqual([
      'NEEDS_REVIEW',
      'NEW',
    ]);
  });
});

describe('classifyRows: probable duplicates', () => {
  it('flags same date, amount and a similar description with a different fingerprint', () => {
    const stored = indexOf(
      existingOf(tx({ description: 'LIDL SKOPJE', counterpartyName: 'Lidl DOOEL' }), { id: 'e1' }),
    );
    const [row] = classify([tx({ description: 'LIDL SKOPJE 0042' })], stored);
    expect(row).toMatchObject({
      decision: 'NEEDS_REVIEW',
      reviewReason: 'POSSIBLE_DUPLICATE',
      matchedTransactionId: 'e1',
    });
  });

  it('does not flag a different merchant with the same amount on the same day', () => {
    const stored = indexOf(existingOf(tx({ description: 'LIDL SKOPJE' })));
    expect(classify([tx({ description: 'KAM MARKET BITOLA' })], stored)[0]?.decision).toBe('NEW');
  });

  it('does not flag a different day', () => {
    const stored = indexOf(existingOf(tx({ description: 'LIDL SKOPJE' })));
    expect(
      classify([tx({ description: 'LIDL SKOPJE 7', transactionDate: '2026-01-16' })], stored)[0]
        ?.decision,
    ).toBe('NEW');
  });
});

describe('classifyRows: determinism', () => {
  it('gives the same answer for the same input, regardless of previous calls', () => {
    const rows = [tx(), tx(), tx({ description: 'KAM' })];
    expect(classify(rows)).toEqual(classify(rows));
  });
});
