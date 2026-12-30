import { describe, expect, it } from 'vitest';
import {
  MoneyError,
  impliedRate,
  absMinor,
  isValidAmountFor,
  minorToDecimal,
  parseDecimalToMinor,
  percentOf,
  sumMinor,
} from './money';

describe('parseDecimalToMinor / minorToDecimal', () => {
  it.each([
    ['0', 'MKD', 0n, '0.00'],
    ['1250.50', 'MKD', 125050n, '1250.50'],
    ['-1250.5', 'EUR', -125050n, '-1250.50'],
    ['0.05', 'EUR', 5n, '0.05'],
    ['-0.01', 'EUR', -1n, '-0.01'],
    ['10.5000', 'MKD', 1050n, '10.50'],
    ['123456789012345.67', 'EUR', 12345678901234567n, '123456789012345.67'],
    ['1000', 'JPY', 1000n, '1000'],
  ] as const)('%s %s', (input, currency, minor, rendered) => {
    expect(parseDecimalToMinor(input, currency)).toBe(minor);
    expect(minorToDecimal(minor, currency)).toBe(rendered);
  });

  it('rejects precision beyond the currency exponent instead of rounding', () => {
    expect(() => parseDecimalToMinor('10.123', 'EUR')).toThrow(MoneyError);
    expect(() => parseDecimalToMinor('10.5', 'JPY')).toThrow(/at most 0/);
    expect(isValidAmountFor('10.50', 'JPY')).toBe(false);
    expect(isValidAmountFor('10', 'JPY')).toBe(true);
  });

  it.each(['', 'abc', '1,5', '1e3', '.5', '5.', '--1', ' 1'])('rejects malformed "%s"', (value) => {
    expect(() => parseDecimalToMinor(value, 'MKD')).toThrow(MoneyError);
  });

  it('round-trips pseudo-random amounts exactly (seeded, no floats)', () => {
    let seed = 123456789;
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    for (let i = 0; i < 2000; i += 1) {
      const minor = BigInt(next()) * BigInt(next() % 1000) * (next() % 2 === 0 ? 1n : -1n);
      expect(parseDecimalToMinor(minorToDecimal(minor, 'MKD'), 'MKD')).toBe(minor);
    }
  });

  it('adds exactly where floats would not (0.1 + 0.2)', () => {
    const total = sumMinor([
      parseDecimalToMinor('0.10', 'EUR'),
      parseDecimalToMinor('0.20', 'EUR'),
    ]);
    expect(minorToDecimal(total, 'EUR')).toBe('0.30');
    expect(absMinor(-5n)).toBe(5n);
  });
});

describe('percentOf', () => {
  it('computes with integer math and half-even rounding', () => {
    expect(percentOf(1n, 3n, 1)).toBe('33.3');
    expect(percentOf(2n, 3n, 1)).toBe('66.7');
    expect(percentOf(1n, 8n, 0)).toBe('12'); // 12.5 -> 12 (even)
    expect(percentOf(3n, 8n, 0)).toBe('38'); // 37.5 -> 38 (even)
    expect(percentOf(5n, 10n, 2)).toBe('50.00');
  });

  it('handles negatives, zero numerator and an undefined ratio', () => {
    expect(percentOf(-1n, 4n, 1)).toBe('-25.0');
    expect(percentOf(0n, 4n, 1)).toBe('0.0');
    expect(percentOf(5n, 0n)).toBeNull();
    expect(percentOf(1n, -4n, 1)).toBe('-25.0');
  });

  it('exceeds 100% when the numerator is larger', () => {
    expect(percentOf(150n, 100n, 1)).toBe('150.0');
  });
});

describe('impliedRate', () => {
  it('derives the exchange rate from two amounts with integer arithmetic only', () => {
    expect(impliedRate(17_600_000n, 'MKD', 320_000n, 'USD')).toBe('55.0000');
    // 167000.00 MKD for 3000.00 USD
    expect(impliedRate(16_700_000n, 'MKD', 300_000n, 'USD')).toBe('55.6667');
    expect(impliedRate(16_700_000n, 'MKD', 300_000n, 'USD', 2)).toBe('55.67');
  });

  it('respects currencies with different minor-unit sizes', () => {
    // 1000 JPY (exponent 0) bought with 6.50 EUR (exponent 2) -> 153.8462 JPY per EUR
    expect(impliedRate(1000n, 'JPY', 650n, 'EUR')).toBe('153.8462');
  });

  it('is undefined for a zero denominator and handles signs', () => {
    expect(impliedRate(100n, 'MKD', 0n, 'USD')).toBeNull();
    expect(impliedRate(5_500n, 'MKD', -100n, 'USD')).toBe('-55.0000');
  });
});
