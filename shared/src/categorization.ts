import { z } from 'zod';
import { uuidSchema, type Currency } from './common';

export const CATEGORY_KINDS = ['INCOME', 'EXPENSE', 'SAVINGS'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];
export const categoryKindSchema = z.enum(CATEGORY_KINDS);

export const CATEGORY_SOURCES = ['UNCATEGORIZED', 'BANK', 'RULE', 'MANUAL'] as const;
export type CategorySource = (typeof CATEGORY_SOURCES)[number];

const name = (max = 80) => z.string().trim().min(1, 'Name is required').max(max);

export const createCategorySchema = z.strictObject({
  name: name(),
  kind: categoryKindSchema,
  /** Parent category id (two levels at most). */
  parentId: uuidSchema.optional(),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z.strictObject({
  name: name().optional(),
  kind: categoryKindSchema.optional(),
  parentId: uuidSchema.nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const deleteCategoryQuerySchema = z.strictObject({
  /** Category that receives the transactions of the one being deleted. */
  reassignTo: uuidSchema.optional(),
});

export interface CategoryDto {
  id: string;
  name: string;
  kind: CategoryKind;
  parentId: string | null;
  isSystem: boolean;
  sortOrder: number;
  transactionCount: number;
}

export interface CategoryRefDto {
  id: string;
  name: string;
  parentName: string | null;
}

// ---- merchants ------------------------------------------------------------------------------------

export const createMerchantSchema = z.strictObject({
  name: name(120),
  defaultCategoryId: uuidSchema.nullable().optional(),
  aliases: z.array(name(120)).max(20).default([]),
});
export type CreateMerchantInput = z.infer<typeof createMerchantSchema>;

export const updateMerchantSchema = z.strictObject({
  name: name(120).optional(),
  defaultCategoryId: uuidSchema.nullable().optional(),
});
export type UpdateMerchantInput = z.infer<typeof updateMerchantSchema>;

export const addAliasSchema = z.strictObject({ alias: name(120) });

export interface MerchantDto {
  id: string;
  name: string;
  defaultCategory: CategoryRefDto | null;
  aliases: { id: string; alias: string }[];
  transactionCount: number;
}

export interface MerchantSuggestionDto {
  /** Normalized text shared by the grouped transactions. */
  key: string;
  /** A representative original description. */
  example: string;
  transactionCount: number;
}

// ---- rules ----------------------------------------------------------------------------------------

export const RULE_MATCH_FIELDS = [
  'DESCRIPTION',
  'MERCHANT',
  'COUNTERPARTY',
  'REFERENCE',
  'ANY',
] as const;
export type RuleMatchField = (typeof RULE_MATCH_FIELDS)[number];
export const RULE_MATCH_TYPES = ['CONTAINS', 'EQUALS', 'STARTS_WITH'] as const;
export type RuleMatchType = (typeof RULE_MATCH_TYPES)[number];
export const RULE_DIRECTIONS = ['ANY', 'INFLOW', 'OUTFLOW'] as const;
export type RuleDirection = (typeof RULE_DIRECTIONS)[number];

const ruleFields = {
  name: name(100),
  matchField: z.enum(RULE_MATCH_FIELDS).default('DESCRIPTION'),
  matchType: z.enum(RULE_MATCH_TYPES).default('CONTAINS'),
  /** Case-, diacritic- and script-insensitive text to look for. At least 3 letters/digits. */
  pattern: z.string().trim().min(1).max(200),
  direction: z.enum(RULE_DIRECTIONS).default('ANY'),
  categoryId: uuidSchema,
  /** Optionally also assign a merchant. */
  merchantId: uuidSchema.nullable().optional(),
  /** Lower number = evaluated first. */
  priority: z.number().int().min(0).max(100_000).default(100),
  /** 0-100; rules below the review threshold keep the transaction in the review queue. */
  confidence: z.number().int().min(0).max(100).default(90),
  isActive: z.boolean().default(true),
};

export const createRuleSchema = z.strictObject(ruleFields);
export type CreateRuleInput = z.infer<typeof createRuleSchema>;

export const updateRuleSchema = z.strictObject({
  name: ruleFields.name.optional(),
  matchField: z.enum(RULE_MATCH_FIELDS).optional(),
  matchType: z.enum(RULE_MATCH_TYPES).optional(),
  pattern: ruleFields.pattern.optional(),
  direction: z.enum(RULE_DIRECTIONS).optional(),
  categoryId: uuidSchema.optional(),
  merchantId: uuidSchema.nullable().optional(),
  priority: ruleFields.priority.optional(),
  confidence: ruleFields.confidence.optional(),
  isActive: z.boolean().optional(),
});
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;

export const previewRuleSchema = z.strictObject({
  matchField: z.enum(RULE_MATCH_FIELDS).default('DESCRIPTION'),
  matchType: z.enum(RULE_MATCH_TYPES).default('CONTAINS'),
  pattern: z.string().trim().min(1).max(200),
  direction: z.enum(RULE_DIRECTIONS).default('ANY'),
});
export type PreviewRuleInput = z.infer<typeof previewRuleSchema>;

export const applyRulesSchema = z.strictObject({
  /** `uncategorized`: only transactions without a category. `automatic`: re-evaluate everything except manual corrections. */
  scope: z.enum(['uncategorized', 'automatic']).default('uncategorized'),
  accountId: uuidSchema.optional(),
});

export interface RuleDto {
  id: string;
  name: string;
  matchField: RuleMatchField;
  matchType: RuleMatchType;
  pattern: string;
  direction: RuleDirection;
  category: CategoryRefDto;
  merchant: { id: string; name: string } | null;
  priority: number;
  confidence: number;
  isActive: boolean;
  matchedCount: number;
}

export interface RulePreviewDto {
  matchCount: number;
  samples: {
    id: string;
    description: string;
    amount: string;
    currency: string;
    transactionDate: string;
  }[];
}

/** The built-in keyword groups, shown read-only so users can see exactly what is applied automatically. */
export interface BuiltinRuleDto {
  key: string;
  label: string;
  categoryName: string;
  terms: string[];
  direction: RuleDirection;
  confidence: number;
}

export interface ApplyRulesResultDto {
  examined: number;
  changed: number;
  categorized: number;
}

// ---- manual corrections ---------------------------------------------------------------------------

export const setCategorySchema = z.strictObject({
  /** `null` clears the category (the transaction becomes uncategorized, as a manual decision). */
  categoryId: uuidSchema.nullable(),
  merchantId: uuidSchema.nullable().optional(),
  /** When set, also store a rule so future matching transactions are categorized the same way. */
  createRule: z
    .strictObject({
      name: name(100).optional(),
      matchField: z.enum(RULE_MATCH_FIELDS).default('DESCRIPTION'),
      matchType: z.enum(RULE_MATCH_TYPES).default('CONTAINS'),
      pattern: z.string().trim().min(1).max(200),
      priority: z.number().int().min(0).max(100_000).default(100),
      /** Also apply the new rule to existing uncategorized/automatic transactions. */
      applyToExisting: z.boolean().default(true),
    })
    .optional(),
});
export type SetCategoryInput = z.infer<typeof setCategorySchema>;

export interface SetCategoryResultDto {
  transactionId: string;
  rule: RuleDto | null;
  /** How many other transactions the new rule changed. */
  appliedToOthers: number;
}

// ---- review groups (map similar transactions at once and learn) ---------------------------------

/** A set of similar unresolved transactions that can be mapped to one category in a single step. */
export interface ReviewGroupDto {
  /** Normalized shared text; also the keyword that is learned. */
  key: string;
  currency: Currency;
  example: string;
  count: number;
  /** Signed sum of the group (negative = money out). */
  total: string;
  /** What similar, already-categorized transactions use, when there is a clear favourite. */
  suggestion: { categoryId: string; name: string; parentName: string | null; count: number } | null;
}

export const applyGroupSchema = z.strictObject({
  key: z.string().trim().min(3).max(80),
  categoryId: uuidSchema,
});
export type ApplyGroupInput = z.infer<typeof applyGroupSchema>;

export interface ApplyGroupResultDto {
  rule: RuleDto;
  /** How many transactions were categorized now. Future matching transactions follow the rule. */
  applied: number;
}

// ---- transfers ------------------------------------------------------------------------------------

export const TRANSFER_STATUSES = ['SUGGESTED', 'CONFIRMED', 'REJECTED'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const linkTransferSchema = z.strictObject({
  fromTransactionId: uuidSchema,
  toTransactionId: uuidSchema,
});
export type LinkTransferInput = z.infer<typeof linkTransferSchema>;

export const listTransfersQuerySchema = z.strictObject({
  status: z.enum(['SUGGESTED', 'CONFIRMED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListTransfersQuery = z.infer<typeof listTransfersQuerySchema>;

export interface TransferLegDto {
  id: string;
  accountId: string;
  accountName: string;
  transactionDate: string;
  description: string;
  amount: { amount: string; currency: string };
}

export interface TransferDto {
  id: string;
  /** True when the two legs are in different currencies (a conversion). */
  isConversion: boolean;
  /** Units of the receiving currency per 1 unit of the sending currency; only for conversions. */
  rate: string | null;
  status: Exclude<TransferStatus, 'REJECTED'>;
  confidence: number;
  reason: string;
  from: TransferLegDto;
  to: TransferLegDto;
}

export interface DetectTransfersResultDto {
  confirmed: number;
  suggested: number;
  /** Of `suggested`, how many are conversions between currencies. */
  conversions: number;
  ambiguous: number;
}
