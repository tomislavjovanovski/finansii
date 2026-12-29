import { z } from 'zod';
import { currencySchema, decimalAmountSchema, isoDateSchema, uuidSchema } from './common';
import type { MoneyDto } from './common';

export const TRANSACTION_TYPES = ['INCOME', 'EXPENSE', 'TRANSFER', 'REFUND', 'REVERSAL'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);

export const TRANSACTION_STATUSES = ['PENDING', 'COMPLETED', 'CANCELLED'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];
export const transactionStatusSchema = z.enum(TRANSACTION_STATUSES);

export type TransactionDirection = 'INFLOW' | 'OUTFLOW';
export type TransactionSource = 'MANUAL' | 'IMPORT';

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
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}
