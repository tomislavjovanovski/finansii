import { z } from 'zod';
import { currencySchema, decimalAmountSchema, isoDateSchema, uuidSchema } from './common';
import type { MoneyDto } from './common';
import type { ForeignConversionDto } from './foreignIncome';

export const TRANSACTION_TYPES = ['INCOME', 'EXPENSE', 'TRANSFER', 'REFUND', 'REVERSAL'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);

export const TRANSACTION_STATUSES = ['PENDING', 'COMPLETED', 'CANCELLED'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];
export const transactionStatusSchema = z.enum(TRANSACTION_STATUSES);

export type TransactionDirection = 'INFLOW' | 'OUTFLOW';
export type TransactionSource = 'MANUAL' | 'IMPORT';

const booleanFlag = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const listTransactionsQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.enum(['date', 'amount']).default('date'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  accountId: uuidSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  type: transactionTypeSchema.optional(),
  status: transactionStatusSchema.optional(),
  currency: currencySchema.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  minAmount: decimalAmountSchema.optional(),
  maxAmount: decimalAmountSchema.optional(),
  categoryId: uuidSchema.optional(),
  merchantId: uuidSchema.optional(),
  /** Transactions without a category, or categorized automatically with low confidence. */
  needsReview: booleanFlag,
  uncategorized: booleanFlag,
});
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;

export const createTransactionSchema = z.strictObject({
  accountId: uuidSchema,
  transactionDate: isoDateSchema,
  bookingDate: isoDateSchema.optional(),
  description: z.string().trim().min(1).max(500),
  /** Signed: positive = money in, negative = money out. */
  amount: decimalAmountSchema,
  /** Defaults to INCOME (positive) or EXPENSE (negative). */
  type: transactionTypeSchema.optional(),
  status: transactionStatusSchema.default('COMPLETED'),
  counterpartyName: z.string().trim().min(1).max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;

export const updateTransactionSchema = z.strictObject({
  description: z.string().trim().min(1).max(500).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  type: transactionTypeSchema.optional(),
  status: transactionStatusSchema.optional(),
});
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;

export interface TransactionDto {
  id: string;
  accountId: string;
  accountName: string;
  type: TransactionType;
  status: TransactionStatus;
  direction: TransactionDirection;
  amount: MoneyDto;
  transactionDate: string;
  bookingDate: string | null;
  description: string;
  originalDescription: string;
  counterpartyName: string | null;
  bankReference: string | null;
  externalReference: string | null;
  source: TransactionSource;
  importBatchId: string | null;
  category: { id: string; name: string; parentName: string | null } | null;
  merchant: { id: string; name: string } | null;
  categorySource: 'UNCATEGORIZED' | 'BANK' | 'RULE' | 'MANUAL';
  /** 0-100; null when uncategorized. */
  categoryConfidence: number | null;
  /** Human-readable reason for the automatic category, e.g. the rule that matched. */
  categoryExplanation: string | null;
  bankCategory: string | null;
  /** Set when this transaction is one side of an internal transfer. */
  /** Set when this payment was marked as converted foreign income. */
  foreignConversion: ForeignConversionDto | null;
  transfer: {
    id: string;
    status: 'SUGGESTED' | 'CONFIRMED';
    counterpartTransactionId: string;
  } | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}
