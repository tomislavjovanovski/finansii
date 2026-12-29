import { z } from 'zod';

/** Supported ISO 4217 currencies and their minor-unit exponents. MKD is the primary display currency. */
export const CURRENCY_EXPONENTS = {
  MKD: 2,
  EUR: 2,
  USD: 2,
  GBP: 2,
  CHF: 2,
  RSD: 2,
  BGN: 2,
  ALL: 2,
  BAM: 2,
  TRY: 2,
  CAD: 2,
  AUD: 2,
  SEK: 2,
  NOK: 2,
  DKK: 2,
  PLN: 2,
  CZK: 2,
  HUF: 2,
  RON: 2,
  JPY: 0,
} as const;

export type Currency = keyof typeof CURRENCY_EXPONENTS;
export const CURRENCIES = Object.keys(CURRENCY_EXPONENTS) as [Currency, ...Currency[]];
export const currencySchema = z.enum(CURRENCIES);

export const HOUSEHOLD_ROLES = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'] as const;
export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];
export const householdRoleSchema = z.enum(HOUSEHOLD_ROLES);
/** Roles that can be assigned through invitations or role changes (OWNER is not delegable in Phase 1). */
export const assignableRoleSchema = z.enum(['ADMIN', 'MEMBER', 'VIEWER']);
export type AssignableRole = z.infer<typeof assignableRoleSchema>;

export const ACCOUNT_TYPES = [
  'CHECKING',
  'SAVINGS',
  'CARD',
  'CREDIT_CARD',
  'CASH',
  'OTHER',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const accountTypeSchema = z.enum(ACCOUNT_TYPES);

export const ACCOUNT_VISIBILITIES = ['SHARED', 'PRIVATE'] as const;
export type AccountVisibility = (typeof ACCOUNT_VISIBILITIES)[number];
export const accountVisibilitySchema = z.enum(ACCOUNT_VISIBILITIES);

/**
 * Monetary amounts cross the API as decimal strings (never JS numbers) so no
 * floating-point arithmetic can touch them. Up to 15 integer digits and 4 fraction digits.
 */
export const decimalAmountSchema = z
  .string()
  .regex(/^-?\d{1,15}(\.\d{1,4})?$/, 'Must be a decimal amount such as "1250.50"');

export function fractionDigits(amount: string): number {
  const dot = amount.indexOf('.');
  return dot === -1 ? 0 : amount.length - dot - 1;
}

export interface MoneyDto {
  amount: string;
  currency: Currency;
}

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be a date in YYYY-MM-DD format')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, 'Must be a valid calendar date');

export const uuidSchema = z.uuid();
