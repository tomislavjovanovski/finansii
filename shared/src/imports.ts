import { z } from 'zod';
import { currencySchema, uuidSchema } from './common';

export const IMPORT_FORMATS = ['csv', 'xlsx', 'xls'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export const DATE_FORMATS = [
  'auto',
  'yyyy-MM-dd',
  'dd.MM.yyyy',
  'dd/MM/yyyy',
  'dd-MM-yyyy',
  'MM/dd/yyyy',
] as const;
export const dateFormatSchema = z.enum(DATE_FORMATS);
export type DateFormat = z.infer<typeof dateFormatSchema>;

export const DECIMAL_SEPARATORS = ['auto', ',', '.'] as const;
export const decimalSeparatorSchema = z.enum(DECIMAL_SEPARATORS);
export type DecimalSeparator = z.infer<typeof decimalSeparatorSchema>;

const columnIndex = z.number().int().min(0).max(500);

/** Which source column feeds which field (0-based indexes into the detected header row). */
export const importMappingSchema = z
  .strictObject({
    date: columnIndex,
    description: columnIndex,
    amount: columnIndex.optional(),
    debit: columnIndex.optional(),
    credit: columnIndex.optional(),
    currency: columnIndex.optional(),
    bookingDate: columnIndex.optional(),
    reference: columnIndex.optional(),
    externalReference: columnIndex.optional(),
    counterparty: columnIndex.optional(),
    status: columnIndex.optional(),
    balance: columnIndex.optional(),
    /** Category text supplied by the bank, if the file has one. */
    bankCategory: columnIndex.optional(),
    dateFormat: dateFormatSchema.default('auto'),
    decimalSeparator: decimalSeparatorSchema.default('auto'),
  })
  .superRefine((value, ctx) => {
    const hasAmount = value.amount !== undefined;
    const hasSplit = value.debit !== undefined || value.credit !== undefined;
    if (hasAmount === hasSplit) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Map either a single amount column, or both debit and credit columns',
      });
    } else if (hasSplit && (value.debit === undefined || value.credit === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['debit'],
        message: 'Debit and credit columns must both be mapped',
      });
    }
  });
export type ImportMapping = z.infer<typeof importMappingSchema>;

export const uploadImportQuerySchema = z.strictObject({
  accountId: uuidSchema,
  filename: z.string().trim().min(1).max(200),
  sheet: z.string().trim().min(1).max(100).optional(),
  headerRow: z.coerce.number().int().min(1).max(100).optional(),
});
export type UploadImportQuery = z.infer<typeof uploadImportQuerySchema>;

export const IMPORT_RESOLUTIONS = ['IMPORT_AS_NEW', 'SKIP', 'UPDATE_EXISTING'] as const;
export type ImportResolution = (typeof IMPORT_RESOLUTIONS)[number];
export const resolveImportRowSchema = z.strictObject({ resolution: z.enum(IMPORT_RESOLUTIONS) });

export const commitImportSchema = z.strictObject({
  /** Required to commit a file whose hash was already imported into this account. */
  confirmReimport: z.boolean().default(false),
});

export const IMPORT_ROW_DECISIONS = ['NEW', 'DUPLICATE', 'NEEDS_REVIEW', 'INVALID'] as const;
export type ImportRowDecision = (typeof IMPORT_ROW_DECISIONS)[number];

export const listImportsQuerySchema = z.strictObject({
  accountId: uuidSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const listImportRowsQuerySchema = z.strictObject({
  decision: z.enum(IMPORT_ROW_DECISIONS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const IMPORT_ERROR_CODES = [
  'MISSING_DATE',
  'INVALID_DATE',
  'MISSING_DESCRIPTION',
  'MISSING_AMOUNT',
  'INVALID_AMOUNT',
  'AMBIGUOUS_AMOUNT',
  'AMBIGUOUS_SIGN',
  'ZERO_AMOUNT',
  'TOO_MANY_DECIMALS',
  'UNSUPPORTED_CURRENCY',
  'CURRENCY_MISMATCH',
  'INVALID_BALANCE',
] as const;
export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number];

export interface ImportRowErrorDto {
  code: ImportErrorCode;
  field: string;
  message: string;
}

export interface ParserInfoDto {
  key: string;
  label: string;
  bankCode: string | null;
  formats: ImportFormat[];
  /** False when the parser has not been validated against a real sample export. */
  validated: boolean;
  note?: string;
}

export interface ImportParsedRowDto {
  transactionDate: string;
  bookingDate: string | null;
  description: string;
  amount: string;
  currency: string;
  type: 'INCOME' | 'EXPENSE';
  status: 'PENDING' | 'COMPLETED';
  bankReference: string | null;
  counterpartyName: string | null;
}

export interface ImportRowDto {
  id: string;
  rowIndex: number;
  decision: ImportRowDecision;
  reviewReason: 'REFERENCE_CONFLICT' | 'POSSIBLE_DUPLICATE' | 'PENDING_COMPLETION' | null;
  resolution: ImportResolution | null;
  outcome:
    'IMPORTED' | 'SKIPPED_DUPLICATE' | 'SKIPPED_BY_USER' | 'UPDATED_EXISTING' | 'INVALID' | null;
  parsed: ImportParsedRowDto | null;
  errors: ImportRowErrorDto[];
  matchedTransactionId: string | null;
  /** Source cells exactly as read from the file. */
  raw: string[];
}

export interface ImportBatchDto {
  id: string;
  accountId: string;
  accountName: string;
  status: 'PREVIEW' | 'COMMITTED' | 'CANCELLED' | 'FAILED';
  originalFilename: string;
  fileHash: string;
  fileSizeBytes: number;
  fileFormat: ImportFormat;
  sheetName: string | null;
  parserKey: string;
  headers: string[];
  mapping: ImportMapping | null;
  /** Suggested mapping from header names (only while the user has not chosen one). */
  suggestedMapping: Partial<ImportMapping> | null;
  rowsDetected: number;
  rowsValid: number;
  rowsInvalid: number;
  rowsDuplicate: number;
  rowsNeedsReview: number;
  rowsImported: number;
  rowsSkippedDuplicate: number;
  rowsSkippedByUser: number;
  rowsUpdated: number;
  periodFrom: string | null;
  periodTo: string | null;
  /** True when this exact file was already imported into the same account. */
  fileAlreadyImported: boolean;
  /** Number of review rows that still need a decision before commit. */
  unresolvedReviewRows: number;
  warnings: string[];
  createdAt: string;
  committedAt: string | null;
  currency: string;
}

export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

export { currencySchema };
