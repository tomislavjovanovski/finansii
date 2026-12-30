import { z } from 'zod';
import {
  accountVisibilitySchema,
  currencySchema,
  decimalAmountSchema,
  uuidSchema,
  type AccountVisibility,
  type Currency,
} from './common';

/** `YYYY-MM` */
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be a month in YYYY-MM format');

const positiveAmount = decimalAmountSchema.refine(
  (value) => !value.startsWith('-') && /[1-9]/.test(value),
  {
    message: 'Must be greater than zero',
  },
);

/**
 * Income received regularly in another currency (e.g. a salary paid abroad). Declared once; the app counts it
 * every month from `startMonth` until `endMonth`, unless the real transactions were imported for that month.
 */
export const createForeignIncomeSourceSchema = z.strictObject({
  name: z.string().trim().min(1, 'Name is required').max(80),
  currency: currencySchema,
  amount: positiveAmount,
  /** Day of the month it arrives. 29-31 mean "the last day" in shorter months. */
  dayOfMonth: z.number().int().min(1).max(31),
  startMonth: monthSchema,
  endMonth: monthSchema.nullable().optional(),
  visibility: accountVisibilitySchema.default('SHARED'),
  isActive: z.boolean().default(true),
});
export type CreateForeignIncomeSourceInput = z.infer<typeof createForeignIncomeSourceSchema>;

export const updateForeignIncomeSourceSchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  amount: positiveAmount.optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  startMonth: monthSchema.optional(),
  endMonth: monthSchema.nullable().optional(),
  visibility: accountVisibilitySchema.optional(),
  isActive: z.boolean().optional(),
});
export type UpdateForeignIncomeSourceInput = z.infer<typeof updateForeignIncomeSourceSchema>;

/** One month's amount differs from the declared one (0 = nothing arrived that month). */
export const setMonthAmountSchema = z.strictObject({
  amount: decimalAmountSchema.refine((value) => !value.startsWith('-'), {
    message: 'Must not be negative',
  }),
});

export const markForeignConversionSchema = z.strictObject({
  transactionId: uuidSchema,
  sourceId: uuidSchema,
  /** How much of the foreign income this payment used, in the source's currency. */
  foreignAmount: positiveAmount,
});
export type MarkForeignConversionInput = z.infer<typeof markForeignConversionSchema>;

export interface ForeignIncomeMonthDto {
  month: string;
  /** The day it is due, as a date. */
  date: string;
  /** What counts for this month. */
  amount: string;
  /** True when this month was corrected from the declared amount. */
  adjusted: boolean;
  /** `counted`: declared income is used. `replaced`: real transactions exist for this month, so they are used. `upcoming`: not due yet. */
  status: 'counted' | 'replaced' | 'upcoming';
}

export interface ForeignIncomeSourceDto {
  id: string;
  name: string;
  currency: Currency;
  amount: string;
  dayOfMonth: number;
  startMonth: string;
  endMonth: string | null;
  visibility: AccountVisibility;
  ownerMemberId: string;
  isActive: boolean;
  /** The last months up to the current one, newest first. */
  months: ForeignIncomeMonthDto[];
}

export interface ForeignConversionDto {
  sourceId: string;
  sourceName: string;
  currency: Currency;
  /** In the source's currency. */
  amount: string;
}
