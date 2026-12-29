import { describe, expect, it } from 'vitest';
import { daysBetween, parseDateText } from './date';
import { computeFingerprint } from './fingerprint';
import { normalizeText, tokenSimilarity } from '../../../shared/text';

const date = (raw: string, format: Parameters<typeof parseDateText>[1] = 'auto') => {
  const result = parseDateText(raw, format);
  return result.ok ? result.value : null;
};

describe('parseDateText', () => {
  it.each([
    ['2026-01-31', '2026-01-31'],
    ['31.01.2026', '2026-01-31'],
    ['31.01.2026.', '2026-01-31'],
    ['1.2.2026', '2026-02-01'],
    ['31/01/2026', '2026-01-31'],
    ['31-01-2026', '2026-01-31'],
    ['2026-01-31T14:30:00Z', '2026-01-31'],
    ['31.01.2026 14:30', '2026-01-31'],
    ['  2026-01-31 ', '2026-01-31'],
    ['29.02.2028', '2028-02-29'],
  ])('%s', (raw, expected) => {
    expect(date(raw)).toBe(expected);
  });

  it.each([
    '',
    '31.02.2026',
    '29.02.2027',
    '2026-13-01',
    '00.01.2026',
    '31/13/2026',
    '12/31/2026',
    'yesterday',
    '2026/01/31',
  ])('rejects %j in auto mode', (raw) => {
    expect(date(raw)).toBeNull();
  });

  it('reads slash dates as day/month by default and month/day when told so', () => {
    expect(date('03/04/2026')).toBe('2026-04-03');
    expect(date('03/04/2026', 'MM/dd/yyyy')).toBe('2026-03-04');
    expect(date('12/31/2026', 'MM/dd/yyyy')).toBe('2026-12-31');
  });

  it('enforces an explicit format', () => {
    expect(date('2026-01-31', 'dd.MM.yyyy')).toBeNull();
    expect(date('31.01.2026', 'dd.MM.yyyy')).toBe('2026-01-31');
  });

  it('computes whole-day differences', () => {
    expect(daysBetween('2026-01-31', '2026-02-02')).toBe(2);
    expect(daysBetween('2026-03-01', '2026-02-28')).toBe(-1);
  });
});

describe('text normalization', () => {
  it('folds case, diacritics and Cyrillic to the same ASCII', () => {
    expect(normalizeText('ЛИДЛ  Скопје')).toBe(normalizeText('lidl skopje'));
    expect(normalizeText('Кафе "Џез" — Чаир')).toBe(normalizeText('kafe dzez cair'));
    expect(normalizeText('Šuma-Đurđevac')).toBe('suma durdevac');
    expect(normalizeText('  A/B  c.d ')).toBe('a b c d');
  });

  it('measures token similarity', () => {
    expect(tokenSimilarity('LIDL SKOPJE', 'lidl  skopje')).toBe(1);
    expect(tokenSimilarity('lidl skopje 12', 'lidl skopje')).toBeCloseTo(2 / 3);
    expect(tokenSimilarity('lidl', 'kam')).toBe(0);
    expect(tokenSimilarity('', '')).toBe(1);
  });
});

describe('computeFingerprint', () => {
  const base = {
    accountId: 'a1',
    transactionDate: '2026-01-31',
    amountMinor: -12550n,
    currency: 'MKD',
    description: 'LIDL Skopje',
  };

  it('is stable and ignores cosmetic differences', () => {
    expect(computeFingerprint(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(computeFingerprint(base)).toBe(
      computeFingerprint({ ...base, description: ' lidl   SKOPJE ' }),
    );
    expect(computeFingerprint(base)).toBe(
      computeFingerprint({ ...base, description: 'ЛИДЛ Скопје'.replace('ЛИДЛ', 'lidl') }),
    );
  });

  it('differs when any identifying field differs — including the sign, so refunds are not duplicates', () => {
    const reference = computeFingerprint(base);
    expect(computeFingerprint({ ...base, accountId: 'a2' })).not.toBe(reference);
    expect(computeFingerprint({ ...base, transactionDate: '2026-02-01' })).not.toBe(reference);
    expect(computeFingerprint({ ...base, amountMinor: 12550n })).not.toBe(reference);
    expect(computeFingerprint({ ...base, currency: 'EUR' })).not.toBe(reference);
    expect(computeFingerprint({ ...base, description: 'Kam' })).not.toBe(reference);
    expect(computeFingerprint({ ...base, counterpartyName: 'X' })).not.toBe(reference);
    expect(computeFingerprint({ ...base, balanceAfterMinor: 100n })).not.toBe(reference);
  });
});
