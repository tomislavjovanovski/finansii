import { describe, expect, it } from 'vitest';
import { detectDecimalSeparator, parseAmountText } from './amount';

const ok = (raw: string, separator: 'auto' | ',' | '.' = 'auto') => {
  const result = parseAmountText(raw, separator);
  return result.ok ? result.value : result.code;
};

describe('parseAmountText', () => {
  it.each([
    ['1250.50', '1250.50'],
    ['-1250.50', '-1250.50'],
    ['1.234,56', '1234.56'],
    ['1,234.56', '1234.56'],
    ['-1.234.567,89', '-1234567.89'],
    ['1,234,567.89', '1234567.89'],
    ['1 234,56', '1234.56'],
    ["1'234.56", '1234.56'],
    ['12,5', '12.5'],
    ['12.5', '12.5'],
    ['0,05', '0.05'],
    ['0,123', '0.123'],
    ['(250,00)', '-250.00'],
    ['250,00-', '-250.00'],
    ['+15.00', '15.00'],
    ['MKD 1.500,00', '1500.00'],
    ['1500,00 ден', '1500.00'],
    ['€ 12,30', '12.30'],
    ['−5,00', '-5.00'],
    ['0.00', '0.00'],
    ['-0,00', '0.00'],
    ['1.234.567', '1234567'],
    ['007', '7'],
  ])('%s -> %s', (raw, expected) => {
    expect(ok(raw)).toBe(expected);
  });

  it('refuses to guess ambiguous values like "1,234" and "1.234"', () => {
    expect(ok('1,234')).toBe('AMBIGUOUS_AMOUNT');
    expect(ok('1.234')).toBe('AMBIGUOUS_AMOUNT');
    expect(ok('-12.345')).toBe('AMBIGUOUS_AMOUNT');
  });

  it('resolves ambiguity when the decimal separator is stated', () => {
    expect(ok('1,234', ',')).toBe('1.234');
    expect(ok('1.234', ',')).toBe('1234');
    expect(ok('1,234', '.')).toBe('1234');
    expect(ok('1.234', '.')).toBe('1.234');
    expect(ok('1250', ',')).toBe('1250');
  });

  it.each([
    '',
    'abc',
    '1e5',
    '1.2E3',
    '--5',
    '(5',
    '5)',
    '1,2,3',
    '1.2.3',
    '12,',
    ',5',
    '1..2',
    '12 34 5x',
    '1-2',
  ])('rejects malformed %j', (raw) => {
    expect(ok(raw)).toMatch(/INVALID_AMOUNT|AMBIGUOUS_AMOUNT/);
  });

  it('rejects mixed or misplaced signs', () => {
    expect(ok('-(5)')).toBe('INVALID_AMOUNT');
    expect(ok('-5-')).toBe('INVALID_AMOUNT');
  });

  it('rejects bad thousands grouping when the separator is explicit', () => {
    expect(ok('12.34.567,00', ',')).toBe('INVALID_AMOUNT');
    expect(ok('1,23,456.00', '.')).toBe('INVALID_AMOUNT');
  });

  it('never goes through a float: huge and many-digit values keep every digit', () => {
    expect(ok('123456789012345678.99')).toBe('123456789012345678.99');
    expect(ok('0.10')).toBe('0.10');
  });
});

describe('detectDecimalSeparator', () => {
  it('learns from unambiguous values', () => {
    expect(detectDecimalSeparator(['1.234,56', '12,5', '3,00'])).toBe(',');
    expect(detectDecimalSeparator(['1,234.56', '12.5'])).toBe('.');
  });

  it('returns null without evidence or with contradicting evidence', () => {
    expect(detectDecimalSeparator(['1,234', '2,500'])).toBeNull();
    expect(detectDecimalSeparator(['12,5', '12.5'])).toBeNull();
    expect(detectDecimalSeparator([])).toBeNull();
  });
});
