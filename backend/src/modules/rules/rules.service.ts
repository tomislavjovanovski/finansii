import type {
  ApplyRulesResultDto,
  BuiltinRuleDto,
  CategoryRefDto,
  CreateRuleInput,
  PreviewRuleInput,
  RuleDto,
  RulePreviewDto,
  UpdateRuleInput,
} from '@finansii/shared';
import { CURRENCY_EXPONENTS, type Currency } from '@finansii/shared';
import { type Prisma } from '../../db';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import { normalizeText } from '../../shared/text';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import {
  applyCategorization,
  loadCategorizationContext,
  previewMatches,
} from '../categorization/categorization.service';
import { BUILTIN_RULES } from '../categorization/domain/builtin-rules';
import { isMeaningfulPattern } from '../categorization/domain/engine';
import { can } from '../households/policy';
import type { Db } from '../imports/imports.repository';
import { visibleTransactionsWhere } from '../transactions/visibility';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const ruleInclude = {
  category: { include: { parent: { select: { name: true } } } },
  merchant: { select: { id: true, name: true } },
} satisfies Prisma.CategorizationRuleInclude;
export type RuleRecord = Prisma.CategorizationRuleGetPayload<{ include: typeof ruleInclude }>;

function categoryRef(category: RuleRecord['category']): CategoryRefDto {
  return { id: category.id, name: category.name, parentName: category.parent?.name ?? null };
}

export function toRuleDto(rule: RuleRecord, matchedCount: number): RuleDto {
  return {
    id: rule.id,
    name: rule.name,
    matchField: rule.matchField,
    matchType: rule.matchType,
    pattern: rule.pattern,
    direction: rule.direction,
    category: categoryRef(rule.category),
    merchant: rule.merchant,
    priority: rule.priority,
    confidence: rule.confidence,
    isActive: rule.isActive,
    matchedCount,
  };
}

export function assertPattern(pattern: string): void {
  if (!isMeaningfulPattern(pattern)) {
    throw new ValidationError([
      {
        path: 'pattern',
        message: 'Use at least 3 letters or digits so the rule cannot match everything.',
      },
    ]);
  }
}

/** Creates a rule after checking that its category and merchant belong to the household. */
export async function createRuleRecord(
  db: Db,
  householdId: string,
  createdByMemberId: string,
  input: CreateRuleInput,
): Promise<RuleRecord> {
  assertPattern(input.pattern);
  const category = await db.category.findFirst({
    where: { id: input.categoryId, householdId, deletedAt: null },
  });
  if (!category)
    throw new ValidationError([{ path: 'categoryId', message: 'Category not found.' }]);
  if (input.merchantId) {
    const merchant = await db.merchant.findFirst({
      where: { id: input.merchantId, householdId, deletedAt: null },
    });
    if (!merchant)
      throw new ValidationError([{ path: 'merchantId', message: 'Merchant not found.' }]);
  }
  return db.categorizationRule.create({
    data: {
      householdId,
      createdByMemberId,
      name: input.name,
      matchField: input.matchField,
      matchType: input.matchType,
      pattern: input.pattern,
      normalizedPattern: normalizeText(input.pattern),
      direction: input.direction,
      categoryId: input.categoryId,
      merchantId: input.merchantId ?? null,
      priority: input.priority,
      confidence: input.confidence,
      isActive: input.isActive,
    },
    include: ruleInclude,
  });
}

/**
 * A "tag" is a rule that matches its keyword anywhere in the text (description, counterparty, reference).
 * One tag per keyword: mapping the same keyword again re-points the existing rule instead of duplicating it.
 */
export async function upsertTagRule(
  db: Db,
  householdId: string,
  memberId: string,
  input: { keyword: string; categoryId: string; name?: string | undefined },
): Promise<RuleRecord> {
  assertPattern(input.keyword);
  const normalizedPattern = normalizeText(input.keyword);
  const existing = await db.categorizationRule.findFirst({
    where: {
      householdId,
      matchField: 'ANY',
      matchType: 'CONTAINS',
      direction: 'ANY',
      normalizedPattern,
    },
    select: { id: true },
  });
  if (existing) {
    const category = await db.category.findFirst({
      where: { id: input.categoryId, householdId, deletedAt: null },
    });
    if (!category)
      throw new ValidationError([{ path: 'categoryId', message: 'Category not found.' }]);
    await db.categorizationRule.updateMany({
      where: { id: existing.id, householdId },
      data: { categoryId: input.categoryId, isActive: true },
    });
    return db.categorizationRule.findFirstOrThrow({
      where: { id: existing.id },
      include: ruleInclude,
    });
  }
  return createRuleRecord(db, householdId, memberId, {
    name: input.name ?? input.keyword,
    matchField: 'ANY',
    matchType: 'CONTAINS',
    pattern: input.keyword,
    direction: 'ANY',
    categoryId: input.categoryId,
    merchantId: null,
    priority: 100,
    confidence: 90,
    isActive: true,
  });
}

export class RulesService {
  constructor(private readonly ctx: AppContext) {}

  private audit(caller: Caller, action: string, id: string, metadata?: Prisma.InputJsonObject) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'CategorizationRule',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  private requireManage(caller: Caller): void {
    if (!can(caller.membership.role, 'categorization:manage')) throw new ForbiddenError();
  }

  private async counts(caller: Caller): Promise<Map<string | null, number>> {
    const { household, memberId } = caller.membership;
    const rows = await this.ctx.prisma.transaction.groupBy({
      by: ['categorizationRuleId'],
      where: {
        ...visibleTransactionsWhere(household.id, memberId),
        categorizationRuleId: { not: null },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.categorizationRuleId, row._count._all]));
  }

  builtin(): BuiltinRuleDto[] {
    return BUILTIN_RULES.map((entry) => ({
      key: entry.key,
      label: entry.label,
      categoryName: entry.categoryName,
      terms: [...entry.terms],
      direction: entry.direction,
      confidence: entry.confidence,
    }));
  }

  async list(caller: Caller): Promise<RuleDto[]> {
    const rules = await this.ctx.prisma.categorizationRule.findMany({
      where: { householdId: caller.membership.household.id },
      include: ruleInclude,
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    const counts = await this.counts(caller);
    return rules.map((rule) => toRuleDto(rule, counts.get(rule.id) ?? 0));
  }

  private async load(caller: Caller, id: string): Promise<RuleRecord> {
    const rule = await this.ctx.prisma.categorizationRule.findFirst({
      where: { id, householdId: caller.membership.household.id },
      include: ruleInclude,
    });
    if (!rule) throw new NotFoundError('Rule not found.');
    return rule;
  }

  async create(caller: Caller, input: CreateRuleInput): Promise<RuleDto> {
    this.requireManage(caller);
    const rule = await createRuleRecord(
      this.ctx.prisma,
      caller.membership.household.id,
      caller.membership.memberId,
      input,
    );
    await this.audit(caller, 'rules.created', rule.id);
    return toRuleDto(rule, 0);
  }

  async update(caller: Caller, id: string, input: UpdateRuleInput): Promise<RuleDto> {
    this.requireManage(caller);
    const { household } = caller.membership;
    await this.load(caller, id);
    if (input.pattern !== undefined) assertPattern(input.pattern);
    if (input.categoryId) {
      const category = await this.ctx.prisma.category.findFirst({
        where: { id: input.categoryId, householdId: household.id, deletedAt: null },
      });
      if (!category)
        throw new ValidationError([{ path: 'categoryId', message: 'Category not found.' }]);
    }
    if (input.merchantId) {
      const merchant = await this.ctx.prisma.merchant.findFirst({
        where: { id: input.merchantId, householdId: household.id, deletedAt: null },
      });
      if (!merchant)
        throw new ValidationError([{ path: 'merchantId', message: 'Merchant not found.' }]);
    }
    await this.ctx.prisma.categorizationRule.updateMany({
      where: { id, householdId: household.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.matchField !== undefined ? { matchField: input.matchField } : {}),
        ...(input.matchType !== undefined ? { matchType: input.matchType } : {}),
        ...(input.pattern !== undefined
          ? { pattern: input.pattern, normalizedPattern: normalizeText(input.pattern) }
          : {}),
        ...(input.direction !== undefined ? { direction: input.direction } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.merchantId !== undefined ? { merchantId: input.merchantId } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await this.audit(caller, 'rules.updated', id, { fields: Object.keys(input) });
    const counts = await this.counts(caller);
    return toRuleDto(await this.load(caller, id), counts.get(id) ?? 0);
  }

  async remove(caller: Caller, id: string): Promise<void> {
    this.requireManage(caller);
    await this.load(caller, id);
    // Transactions categorized by this rule keep their category; only the link to the rule is cleared.
    await this.ctx.prisma.$transaction([
      this.ctx.prisma.transaction.updateMany({
        where: { householdId: caller.membership.household.id, categorizationRuleId: id },
        data: { categorizationRuleId: null },
      }),
      this.ctx.prisma.categorizationRule.deleteMany({
        where: { id, householdId: caller.membership.household.id },
      }),
    ]);
    await this.audit(caller, 'rules.deleted', id);
  }

  /** Dry run: how many (and which) existing automatic/uncategorized transactions a rule would match. */
  async preview(caller: Caller, input: PreviewRuleInput): Promise<RulePreviewDto> {
    assertPattern(input.pattern);
    const { household, memberId } = caller.membership;
    const context = await loadCategorizationContext(this.ctx.prisma, household.id);
    const txs = await this.ctx.prisma.transaction.findMany({
      where: {
        ...visibleTransactionsWhere(household.id, memberId),
        type: { not: 'TRANSFER' },
        categorySource: { not: 'MANUAL' },
      },
      select: {
        id: true,
        description: true,
        counterpartyName: true,
        bankReference: true,
        externalReference: true,
        bankCategory: true,
        amount: true,
        currency: true,
        transactionDate: true,
        categoryId: true,
        merchantId: true,
        categorySource: true,
        categorizationRuleId: true,
        categoryConfidence: true,
        categoryExplanation: true,
      },
      orderBy: { transactionDate: 'desc' },
      take: 5000,
    });
    const matches = previewMatches(
      {
        matchField: input.matchField,
        matchType: input.matchType,
        normalizedPattern: normalizeText(input.pattern),
        direction: input.direction,
      },
      txs,
      context,
    );
    const byId = new Map(txs.map((tx) => [tx.id, tx]));
    return {
      matchCount: matches.length,
      samples: matches.slice(0, 5).map((tx) => {
        const full = byId.get(tx.id);
        const currency = (full?.currency ?? 'MKD') as Currency;
        return {
          id: tx.id,
          description: tx.description,
          amount: tx.amount.toFixed(CURRENCY_EXPONENTS[currency]),
          currency,
          transactionDate: full?.transactionDate.toISOString().slice(0, 10) ?? '',
        };
      }),
    };
  }

  /** Applies one rule to the existing transactions it now wins (never changes manual choices). */
  async applyRule(caller: Caller, id: string): Promise<ApplyRulesResultDto> {
    this.requireManage(caller);
    const { household, memberId } = caller.membership;
    await this.load(caller, id);
    const result = await this.ctx.prisma.$transaction(
      (tx) =>
        applyCategorization(tx, household.id, {
          scope: 'automatic',
          where: visibleTransactionsWhere(household.id, memberId),
          onlyRuleId: id,
        }),
      { timeout: 60_000 },
    );
    await this.audit(caller, 'rules.applied', id, { changed: result.changed });
    return result;
  }

  /** Re-runs the rules over existing transactions the caller can see. Manual corrections are never changed. */
  async apply(
    caller: Caller,
    input: { scope: 'uncategorized' | 'automatic'; accountId?: string | undefined },
  ): Promise<ApplyRulesResultDto> {
    this.requireManage(caller);
    const { household, memberId } = caller.membership;
    if (input.accountId) {
      const account = await this.ctx.prisma.bankAccount.findFirst({
        where: {
          id: input.accountId,
          householdId: household.id,
          deletedAt: null,
          OR: [{ visibility: 'SHARED' }, { ownerMemberId: memberId }],
        },
      });
      if (!account) throw new NotFoundError('Account not found.');
    }
    const result = await this.ctx.prisma.$transaction(
      (tx) =>
        applyCategorization(tx, household.id, {
          scope: input.scope,
          where: {
            AND: [
              visibleTransactionsWhere(household.id, memberId),
              input.accountId ? { accountId: input.accountId } : {},
            ],
          },
        }),
      { timeout: 60_000 },
    );
    await this.audit(caller, 'rules.applied', household.id, {
      scope: input.scope,
      changed: result.changed,
    });
    return result;
  }
}
