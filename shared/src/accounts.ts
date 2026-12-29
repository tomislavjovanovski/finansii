import { z } from 'zod';
import {
  accountTypeSchema,
  accountVisibilitySchema,
  CURRENCY_EXPONENTS,
  currencySchema,
  decimalAmountSchema,
  fractionDigits,
  isoDateSchema,
} from './common';

const accountFields = {
  name: z.string().trim().min(1, 'Name is required').max(80),
  type: accountTypeSchema,
  bankId: z.uuid(),
  currency: currencySchema,
  /** Optional last four characters of the IBAN/account number, for recognition only. */
  ibanLast4: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4}$/, 'Enter exactly 4 letters or digits')
    .transform((value) => value.toUpperCase())
    .optional(),
  openingBalance: decimalAmountSchema.default('0'),
  openingBalanceDate: isoDateSchema.optional(),
  visibility: accountVisibilitySchema.default('SHARED'),
  /** Only OWNER/ADMIN may set an owner other than themselves. */
  ownerMemberId: z.uuid().optional(),
};

export const createAccountSchema = z.strictObject(accountFields).superRefine((value, ctx) => {
  const allowed = CURRENCY_EXPONENTS[value.currency];
  if (fractionDigits(value.openingBalance) > allowed) {
    ctx.addIssue({
      code: 'custom',
      path: ['openingBalance'],
      message: `${value.currency} allows at most ${allowed} decimal places`,
    });
  }
});
export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const updateAccountSchema = z.strictObject({
  name: accountFields.name.optional(),
  ibanLast4: accountFields.ibanLast4.nullable(),
  visibility: accountVisibilitySchema.optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const listAccountsQuerySchema = z.strictObject({
  includeArchived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
