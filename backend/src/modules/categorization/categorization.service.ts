import type { CategorySource } from '@finansii/shared';
import type { Prisma } from '../../db';
import { normalizeText } from '../../shared/text';
import { seedDefaultCategories } from '../categories/seed';
import type { Db } from '../imports/imports.repository';
import {
  categorize,
  ruleMatches,
  type CategorizationContext,
  type CategorizationInput,
  type CategorizationResult,
  type MerchantDef,
  type RuleDef,
} from './domain/engine';

export interface LoadedContext extends CategorizationContext {
  merchantNameById: ReadonlyMap<string, string>;
}

/** Loads everything the engine needs for one household. Rules and merchants are small, so this is cheap. */
export async function loadCategorizationContext(
  db: Db,
  householdId: string,
): Promise<LoadedContext> {
  await seedDefaultCategories(db, householdId);
  const [rules, merchants, categories] = await Promise.all([
    db.categorizationRule.findMany({ where: { householdId, isActive: true } }),
    db.merchant.findMany({
      where: { householdId, deletedAt: null },
      include: { aliases: { select: { normalizedAlias: true } } },
    }),
    db.category.findMany({
      where: { householdId, deletedAt: null, parentId: { not: null } },
      select: { id: true, name: true },
    }),
  ]);

  const ruleDefs: RuleDef[] = rules.map((rule) => ({
    id: rule.id,
    name: rule.name,
    priority: rule.priority,
    matchField: rule.matchField,
    matchType: rule.matchType,
    normalizedPattern: rule.normalizedPattern,
    direction: rule.direction,
    categoryId: rule.categoryId,
    merchantId: rule.merchantId,
    confidence: rule.confidence,
  }));
  const merchantDefs: MerchantDef[] = merchants.map((merchant) => ({
    id: merchant.id,
    name: merchant.name,
    defaultCategoryId: merchant.defaultCategoryId,
    normalizedNames: [merchant.normalizedName, ...merchant.aliases.map((a) => a.normalizedAlias)],
  }));

  // A bank category is only honoured when exactly one of the household's categories has that name.
  const byName = new Map<string, string | null>();
  for (const category of categories) {
    const key = normalizeText(category.name);
    byName.set(key, byName.has(key) ? null : category.id);
  }
  const categoryIdByNormalizedName = new Map<string, string>();
  for (const [key, id] of byName) if (id) categoryIdByNormalizedName.set(key, id);

  return {
    rules: ruleDefs,
    merchants: merchantDefs,
    categoryIdByNormalizedName,
    merchantNameById: new Map(merchants.map((merchant) => [merchant.id, merchant.name])),
  };
}

export interface TxForCategorization {
  id: string;
  description: string;
  counterpartyName: string | null;
  bankReference: string | null;
  externalReference: string | null;
  bankCategory: string | null;
  amount: Prisma.Decimal;
  categoryId: string | null;
  merchantId: string | null;
  categorySource: CategorySource;
  categorizationRuleId: string | null;
  categoryConfidence: number | null;
  categoryExplanation: string | null;
}

export function inputOf(tx: TxForCategorization): CategorizationInput {
  return {
    description: tx.description,
    counterpartyName: tx.counterpartyName,
    bankReference: tx.bankReference,
    externalReference: tx.externalReference,
    bankCategory: tx.bankCategory,
    outflow: tx.amount.isNegative(),
  };
}

function changed(tx: TxForCategorization, result: CategorizationResult): boolean {
  return (
    tx.categoryId !== result.categoryId ||
    tx.merchantId !== result.merchantId ||
    tx.categorySource !== result.source ||
    tx.categorizationRuleId !== result.ruleId ||
    tx.categoryConfidence !== result.confidence ||
    tx.categoryExplanation !== result.explanation
  );
}

export interface ApplyOptions {
  /** `uncategorized`: only transactions without a category. `automatic`: every non-manual one. */
  scope: 'uncategorized' | 'automatic';
  /** Extra filter, e.g. a member's visible transactions or one account. */
  where: Prisma.TransactionWhereInput;
  /** When set, only change transactions that this rule now wins (used when a rule is created). */
  onlyRuleId?: string;
  context?: LoadedContext;
}

export interface ApplyResult {
  examined: number;
  changed: number;
  categorized: number;
}

const BATCH = 1000;

/**
 * Re-runs the deterministic engine over existing transactions. Manual corrections (`MANUAL`) are never
 * touched, transfers are skipped, and only rows whose result actually differs are written.
 */
export async function applyCategorization(
  db: Db,
  householdId: string,
  options: ApplyOptions,
): Promise<ApplyResult> {
  const context = options.context ?? (await loadCategorizationContext(db, householdId));
  const filter: Prisma.TransactionWhereInput = {
    AND: [
      { householdId, deletedAt: null, type: { not: 'TRANSFER' } },
      options.scope === 'uncategorized'
        ? { categorySource: 'UNCATEGORIZED' }
        : { categorySource: { not: 'MANUAL' } },
      options.where,
    ],
  };

  let cursor: string | undefined;
  const result: ApplyResult = { examined: 0, changed: 0, categorized: 0 };
  for (;;) {
    const batch = await db.transaction.findMany({
      where: filter,
      orderBy: { id: 'asc' },
      take: BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        description: true,
        counterpartyName: true,
        bankReference: true,
        externalReference: true,
        bankCategory: true,
        amount: true,
        categoryId: true,
        merchantId: true,
        categorySource: true,
        categorizationRuleId: true,
        categoryConfidence: true,
        categoryExplanation: true,
      },
    });
    if (batch.length === 0) break;
    cursor = batch[batch.length - 1]?.id;

    const updates: { tx: TxForCategorization; next: CategorizationResult }[] = [];
    for (const tx of batch) {
      result.examined += 1;
      const next = categorize(inputOf(tx), context);
      if (options.onlyRuleId && next.ruleId !== options.onlyRuleId) continue;
      if (changed(tx, next)) updates.push({ tx, next });
    }
    if (updates.length > 0) {
      await bulkUpdate(
        db,
        updates.map((u) => ({ id: u.tx.id, ...u.next })),
      );
      result.changed += updates.length;
      result.categorized += updates.filter((u) => u.next.categoryId !== null).length;
    }
    if (batch.length < BATCH) break;
  }
  return result;
}

async function bulkUpdate(
  db: Db,
  rows: {
    id: string;
    categoryId: string | null;
    merchantId: string | null;
    source: CategorySource;
    ruleId: string | null;
    confidence: number | null;
    explanation: string | null;
  }[],
): Promise<void> {
  const ids = rows.map((r) => r.id);
  const categoryIds = rows.map((r) => r.categoryId);
  const merchantIds = rows.map((r) => r.merchantId);
  const sources = rows.map((r) => r.source);
  const ruleIds = rows.map((r) => r.ruleId);
  const confidences = rows.map((r) => r.confidence);
  const explanations = rows.map((r) => r.explanation);
  await db.$executeRaw`
    UPDATE "Transaction" AS t
    SET "categoryId" = v."categoryId",
        "merchantId" = v."merchantId",
        "categorySource" = v."source"::"CategorySource",
        "categorizationRuleId" = v."ruleId",
        "categoryConfidence" = v."confidence",
        "categoryExplanation" = v."explanation",
        "updatedAt" = now()
    FROM (
      SELECT unnest(${ids}::uuid[]) AS "id",
             unnest(${categoryIds}::uuid[]) AS "categoryId",
             unnest(${merchantIds}::uuid[]) AS "merchantId",
             unnest(${sources}::text[]) AS "source",
             unnest(${ruleIds}::uuid[]) AS "ruleId",
             unnest(${confidences}::smallint[]) AS "confidence",
             unnest(${explanations}::text[]) AS "explanation"
    ) AS v
    WHERE t."id" = v."id"`;
}

/** Transactions currently visible to a rule preview: evaluated with the same matcher as real categorization. */
export function previewMatches(
  rule: Pick<RuleDef, 'matchField' | 'matchType' | 'normalizedPattern' | 'direction'>,
  txs: readonly TxForCategorization[],
  context: LoadedContext,
): TxForCategorization[] {
  return txs.filter((tx) => {
    const merchantName = tx.merchantId
      ? (context.merchantNameById.get(tx.merchantId) ?? null)
      : null;
    return ruleMatches(rule, inputOf(tx), merchantName);
  });
}

/**
 * Makes categorization ready for a household and, exactly once, categorizes the transactions that were
 * imported before it existed. Idempotent and safe to call from any request: after the first run it is a
 * single cheap lookup. Manual choices are never touched (see {@link applyCategorization}).
 */
export async function ensureCategorized(db: Db, householdId: string): Promise<void> {
  const household = await db.household.findUnique({
    where: { id: householdId },
    select: { categorizedAt: true },
  });
  if (!household || household.categorizedAt) return;
  await seedDefaultCategories(db, householdId);
  await applyCategorization(db, householdId, {
    scope: 'uncategorized',
    where: { householdId, deletedAt: null },
  });
  await db.household.updateMany({
    where: { id: householdId, categorizedAt: null },
    data: { categorizedAt: new Date() },
  });
}
