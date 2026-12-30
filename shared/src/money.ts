import { CURRENCY_EXPONENTS, type Currency } from './common';

/**
 * Exact money arithmetic. Amounts are integer minor units (`bigint`): 1250.50 MKD = 125050n.
 * No JavaScript `number` is ever used for a monetary value, and there is no implicit currency
 * conversion — callers must keep currencies apart.
 */
export type MinorUnits = bigint;

export class MoneyError extends Error {
  constructor(
    readonly code: 'INVALID_AMOUNT' | 'TOO_MANY_DECIMALS' | 'INVALID_RATIO',
    message: string,
  ) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function exponentOf(currency: Currency): number {
  return CURRENCY_EXPONENTS[currency];
}

const DECIMAL_PATTERN = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * Converts a canonical decimal string ("-1250.50") into minor units.
 * Rejects (never rounds) amounts with more fraction digits than the currency allows;
 * trailing zeros beyond the exponent (e.g. "10.5000", as PostgreSQL NUMERIC(19,4) returns) are accepted.
 */
export function parseDecimalToMinor(amount: string, currency: Currency): MinorUnits {
  const match = DECIMAL_PATTERN.exec(amount);
  if (!match) throw new MoneyError('INVALID_AMOUNT', `"${amount}" is not a decimal amount`);
  const [, sign, whole = '0', fraction = ''] = match;
  const exponent = exponentOf(currency);
  const trimmed = fraction.replace(/0+$/, '');
  if (trimmed.length > exponent) {
    throw new MoneyError(
      'TOO_MANY_DECIMALS',
      `${currency} allows at most ${exponent} decimal places`,
    );
  }
  const digits = BigInt(whole + trimmed.padEnd(exponent, '0'));
  return sign ? -digits : digits;
}

/** Inverse of {@link parseDecimalToMinor}: always renders exactly `exponent` fraction digits. */
export function minorToDecimal(minor: MinorUnits, currency: Currency): string {
  const exponent = exponentOf(currency);
  const negative = minor < 0n;
  const digits = (negative ? -minor : minor).toString().padStart(exponent + 1, '0');
  const whole = digits.slice(0, digits.length - exponent);
  const fraction = digits.slice(digits.length - exponent);
  return `${negative ? '-' : ''}${whole}${exponent > 0 ? `.${fraction}` : ''}`;
}

export function sumMinor(values: readonly MinorUnits[]): MinorUnits {
  return values.reduce((total, value) => total + value, 0n);
}

export function absMinor(value: MinorUnits): MinorUnits {
  return value < 0n ? -value : value;
}

/**
 * numerator / denominator as a percentage string with `digits` fraction digits, rounded half-to-even
 * using integer arithmetic only. Returns null when the denominator is zero (the ratio is undefined).
 */
export function percentOf(
  numerator: MinorUnits,
  denominator: MinorUnits,
  digits = 1,
): string | null {
  if (denominator === 0n) return null;
  if (digits < 0 || !Number.isInteger(digits)) throw new MoneyError('INVALID_RATIO', 'bad digits');
  const scale = 10n ** BigInt(digits);
  let top = numerator * 100n * scale;
  let bottom = denominator;
  if (bottom < 0n) {
    top = -top;
    bottom = -bottom;
  }
  const negative = top < 0n;
  if (negative) top = -top;
  let quotient = top / bottom;
  const remainder = top % bottom;
  const twice = remainder * 2n;
  if (twice > bottom || (twice === bottom && quotient % 2n === 1n)) quotient += 1n;
  const text = quotient.toString().padStart(digits + 1, '0');
  const whole = text.slice(0, text.length - digits);
  const fraction = text.slice(text.length - digits);
  const rendered = digits > 0 ? `${whole}.${fraction}` : whole;
  return negative && quotient !== 0n ? `-${rendered}` : rendered;
}

/** True when `amount` is a plain decimal string that fits the currency's precision. */
export function isValidAmountFor(amount: string, currency: Currency): boolean {
  try {
    parseDecimalToMinor(amount, currency);
    return true;
  } catch {
    return false;
  }
}

/**
 * Exchange rate implied by two amounts: how many units of `numerator`'s currency one unit of `denominator`'s
 * currency bought, e.g. 176000.00 MKD for 3200.00 USD -> "55.0000". Integer arithmetic only, rounded
 * half-to-even; null when the denominator is zero. The rate is derived from the user's own transactions,
 * never from an external source.
 */
export function impliedRate(
  numerator: MinorUnits,
  numeratorCurrency: Currency,
  denominator: MinorUnits,
  denominatorCurrency: Currency,
  digits = 4,
): string | null {
  if (denominator === 0n) return null;
  const scale = 10n ** BigInt(digits);
  const top = numerator * 10n ** BigInt(exponentOf(denominatorCurrency)) * scale;
  const bottom = denominator * 10n ** BigInt(exponentOf(numeratorCurrency));
  const negative = top < 0n !== bottom < 0n;
  const t = top < 0n ? -top : top;
  const b = bottom < 0n ? -bottom : bottom;
  let quotient = t / b;
  const twice = (t % b) * 2n;
  if (twice > b || (twice === b && quotient % 2n === 1n)) quotient += 1n;
  const text = quotient.toString().padStart(digits + 1, '0');
  const rendered = digits > 0 ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
  return negative && quotient !== 0n ? `-${rendered}` : rendered;
}
