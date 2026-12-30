import type { CategoryKind, CategorySource } from '@finansii/shared';
import { normalizeText } from '../../../shared/text';
import { BUILTIN_RULES, matchBuiltinRule } from './builtin-rules';

/** Automatic categories below this confidence stay in the review queue. */
export const REVIEW_THRESHOLD = 70;
export const MERCHANT_DEFAULT_CONFIDENCE = 90;
export const BANK_CATEGORY_CONFIDENCE = 60;

export type RuleMatchField = 'DESCRIPTION' | 'MERCHANT' | 'COUNTERPARTY' | 'REFERENCE' | 'ANY';
export type RuleMatchType = 'CONTAINS' | 'EQUALS' | 'STARTS_WITH';
export type RuleDirection = 'ANY' | 'INFLOW' | 'OUTFLOW';

export interface RuleDef {
  id: string;
  name: string;
  priority: number;
  matchField: RuleMatchField;
  matchType: RuleMatchType;
  /** Already normalized with {@link normalizeText}. */
  normalizedPattern: string;
  direction: RuleDirection;
  categoryId: string;
  merchantId: string | null;
  confidence: number;
}

export interface MerchantDef {
  id: string;
  name: string;
  defaultCategoryId: string | null;
  /** Normalized name and aliases; a merchant matches when one of these appears as whole words. */
  normalizedNames: string[];
}

export interface CategorizationInput {
  description: string;
  counterpartyName: string | null;
  bankReference: string | null;
  externalReference: string | null;
  bankCategory: string | null;
  /** True for money out. */
  outflow: boolean;
}

export interface CategorizationContext {
  /** Active rules; order does not matter, the engine sorts them deterministically. */
  rules: readonly RuleDef[];
  merchants: readonly MerchantDef[];
  /** Normalized category name -> category id, used to honour a bank-supplied category. */
  categoryIdByNormalizedName: ReadonlyMap<string, string>;
}

export interface CategorizationResult {
  categoryId: string | null;
  merchantId: string | null;
  source: CategorySource;
  ruleId: string | null;
  /** 0-100; null when nothing was decided. */
  confidence: number | null;
  explanation: string | null;
}

const SPECIFICITY: Record<RuleMatchType, number> = { EQUALS: 0, STARTS_WITH: 1, CONTAINS: 2 };

/** Deterministic evaluation order: priority, then more specific match type, then longer pattern, then id. */
export function sortRules(rules: readonly RuleDef[]): RuleDef[] {
  return [...rules].sort(
    (a, b) =>
      a.priority - b.priority ||
      SPECIFICITY[a.matchType] - SPECIFICITY[b.matchType] ||
      b.normalizedPattern.length - a.normalizedPattern.length ||
      a.id.localeCompare(b.id),
  );
}

function textMatches(haystack: string, pattern: string, type: RuleMatchType): boolean {
  if (pattern === '' || haystack === '') return false;
  if (type === 'EQUALS') return haystack === pattern;
  if (type === 'STARTS_WITH') return haystack.startsWith(pattern);
  return haystack.includes(pattern);
}

/** Finds the merchant whose name or alias appears (as whole words) in the transaction text; longest name wins. */
export function detectMerchant(
  input: Pick<CategorizationInput, 'description' | 'counterpartyName'>,
  merchants: readonly MerchantDef[],
): MerchantDef | null {
  const haystacks = [normalizeText(input.counterpartyName ?? ''), normalizeText(input.description)]
    .filter(Boolean)
    .map((text) => ` ${text} `);
  let best: { merchant: MerchantDef; length: number } | null = null;
  for (const merchant of merchants) {
    for (const name of merchant.normalizedNames) {
      if (!name) continue;
      if (haystacks.some((haystack) => haystack.includes(` ${name} `))) {
        if (
          !best ||
          name.length > best.length ||
          (name.length === best.length && merchant.id < best.merchant.id)
        ) {
          best = { merchant, length: name.length };
        }
      }
    }
  }
  return best?.merchant ?? null;
}

/** Whether a rule's condition holds for this transaction. Pure; shared by categorization and rule previews. */
export function ruleMatches(
  rule: Pick<RuleDef, 'matchField' | 'matchType' | 'normalizedPattern' | 'direction'>,
  input: CategorizationInput,
  merchantName: string | null,
): boolean {
  if (rule.direction === 'INFLOW' && input.outflow) return false;
  if (rule.direction === 'OUTFLOW' && !input.outflow) return false;

  const fields: Record<Exclude<RuleMatchField, 'ANY'>, string> = {
    DESCRIPTION: normalizeText(input.description),
    MERCHANT: normalizeText(merchantName ?? ''),
    COUNTERPARTY: normalizeText(input.counterpartyName ?? ''),
    REFERENCE: normalizeText(`${input.bankReference ?? ''} ${input.externalReference ?? ''}`),
  };
  const candidates = rule.matchField === 'ANY' ? Object.values(fields) : [fields[rule.matchField]];
  return candidates.some((text) => textMatches(text, rule.normalizedPattern, rule.matchType));
}

/**
 * Deterministic, explainable categorization. Never uses AI, randomness or the clock.
 *
 * 1. Detect the merchant (alias/name found in the text).
 * 2. First matching user rule by priority wins; it may also set a merchant.
 * 3. Otherwise the merchant's default category.
 * 4. Otherwise the built-in keyword pack (fuel stations, supermarkets, pharmacies, ...), limited to the
 *    default categories the household still has.
 * 5. Otherwise a bank-supplied category whose name equals one of the household's categories.
 * 6. Otherwise uncategorized (the merchant, if any, is still recorded).
 *
 * Manual corrections are applied by the caller and are never overwritten by this function.
 */
export function categorize(
  input: CategorizationInput,
  context: CategorizationContext,
): CategorizationResult {
  const merchant = detectMerchant(input, context.merchants);

  for (const rule of sortRules(context.rules)) {
    if (ruleMatches(rule, input, merchant?.name ?? null)) {
      return {
        categoryId: rule.categoryId,
        merchantId: rule.merchantId ?? merchant?.id ?? null,
        source: 'RULE',
        ruleId: rule.id,
        confidence: rule.confidence,
        explanation: `Rule “${rule.name}”`,
      };
    }
  }

  if (merchant?.defaultCategoryId) {
    return {
      categoryId: merchant.defaultCategoryId,
      merchantId: merchant.id,
      source: 'RULE',
      ruleId: null,
      confidence: MERCHANT_DEFAULT_CONFIDENCE,
      explanation: `Default category of merchant “${merchant.name}”`,
    };
  }

  const builtin = matchBuiltinRule(
    input,
    BUILTIN_RULES.filter((candidate) =>
      context.categoryIdByNormalizedName.has(normalizeText(candidate.categoryName)),
    ),
  );
  const builtinCategoryId = builtin
    ? context.categoryIdByNormalizedName.get(normalizeText(builtin.rule.categoryName))
    : undefined;
  if (builtin && builtinCategoryId) {
    return {
      categoryId: builtinCategoryId,
      merchantId: merchant?.id ?? null,
      source: 'RULE',
      ruleId: null,
      confidence: builtin.rule.confidence,
      explanation: `Built-in rule “${builtin.rule.label}” (matched “${builtin.term}”)`,
    };
  }

  if (input.bankCategory) {
    const categoryId = context.categoryIdByNormalizedName.get(normalizeText(input.bankCategory));
    if (categoryId) {
      return {
        categoryId,
        merchantId: merchant?.id ?? null,
        source: 'BANK',
        ruleId: null,
        confidence: BANK_CATEGORY_CONFIDENCE,
        explanation: `Category “${input.bankCategory}” supplied by the bank`,
      };
    }
  }

  return {
    categoryId: null,
    merchantId: merchant?.id ?? null,
    source: 'UNCATEGORIZED',
    ruleId: null,
    confidence: null,
    explanation: null,
  };
}

/** True when a transaction should appear in the "needs review" queue. */
export function needsReview(tx: {
  type: string;
  categorySource: CategorySource;
  categoryConfidence: number | null;
}): boolean {
  if (tx.type === 'TRANSFER') return false;
  if (tx.categorySource === 'UNCATEGORIZED') return true;
  if (tx.categorySource === 'MANUAL') return false;
  return (tx.categoryConfidence ?? 0) < REVIEW_THRESHOLD;
}

/** A pattern must carry at least 3 letters/digits after normalization, so a rule can never match "everything". */
export function isMeaningfulPattern(pattern: string): boolean {
  return normalizeText(pattern).replace(/ /g, '').length >= 3;
}

export interface DefaultCategory {
  name: string;
  kind: CategoryKind;
  children: { name: string; kind: CategoryKind }[];
}

const expenses = (...names: string[]) => names.map((name) => ({ name, kind: 'EXPENSE' as const }));

/** Starting point for every household; all of it is editable. */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  {
    name: 'Income',
    kind: 'INCOME',
    children: ['Salary', 'Business Income', 'Freelance', 'Investments', 'Other Income'].map(
      (name) => ({ name, kind: 'INCOME' as const }),
    ),
  },
  {
    name: 'Housing',
    kind: 'EXPENSE',
    children: expenses(
      'Rent',
      'Mortgage',
      'Electricity',
      'Water',
      'Heating',
      'Internet',
      'Maintenance',
    ),
  },
  {
    name: 'Food',
    kind: 'EXPENSE',
    children: expenses('Groceries', 'Restaurants', 'Coffee', 'Delivery'),
  },
  {
    name: 'Transportation',
    kind: 'EXPENSE',
    children: expenses(
      'Fuel',
      'Public Transport',
      'Car Maintenance',
      'Insurance',
      'Parking',
      'Tolls',
    ),
  },
  {
    name: 'Family',
    kind: 'EXPENSE',
    children: expenses('Children', 'Education', 'Healthcare', 'Clothing', 'Activities'),
  },
  {
    name: 'Lifestyle',
    kind: 'EXPENSE',
    children: expenses('Shopping', 'Entertainment', 'Travel', 'Hobbies', 'Subscriptions'),
  },
  {
    name: 'Financial',
    kind: 'EXPENSE',
    children: [
      ...expenses('Loan Payments', 'Bank Fees', 'Cash Withdrawal'),
      { name: 'Savings', kind: 'SAVINGS' },
      { name: 'Investments', kind: 'SAVINGS' },
    ],
  },
  { name: 'Other', kind: 'EXPENSE', children: expenses('Uncategorized', 'Other Expenses') },
];
