import {
  CURRENCY_EXPONENTS,
  minorToDecimal,
  parseDecimalToMinor,
  type ApplyGroupInput,
  type ApplyGroupResultDto,
  type Currency,
  type ReviewGroupDto,
} from '@finansii/shared';
import { ForbiddenError, ValidationError } from '../../shared/errors';
import { normalizeText } from '../../shared/text';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can } from '../households/policy';
import { createRuleRecord, toRuleDto } from '../rules/rules.service';
import { visibleTransactionsWhere } from '../transactions/visibility';
import { applyCategorization } from './categorization.service';
import { REVIEW_THRESHOLD } from './domain/engine';
import { groupKeyOf } from './domain/noise';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const MAX_SCAN = 5000;
const MAX_GROUPS = 60;

export class ReviewGroupsService {
  constructor(private readonly ctx: AppContext) {}

  /** Transactions a person still has to look at: no category, or an automatic one with low confidence. */
  private unresolvedWhere(caller: Caller) {
    const { household, memberId } = caller.membership;
    return {
      ...visibleTransactionsWhere(household.id, memberId),
      type: { not: 'TRANSFER' as const },
      OR: [
        { categorySource: 'UNCATEGORIZED' as const },
        {
          categorySource: { not: 'MANUAL' as const },
          categoryConfidence: { lt: REVIEW_THRESHOLD },
        },
      ],
    };
  }

  /** Similar unresolved transactions, grouped, each with a suggestion learned from earlier mappings. */
  async list(caller: Caller): Promise<ReviewGroupDto[]> {
    const { household, memberId } = caller.membership;
    const [unresolved, known] = await Promise.all([
      this.ctx.prisma.transaction.findMany({
        where: this.unresolvedWhere(caller),
        select: { description: true, counterpartyName: true, amount: true, currency: true },
        orderBy: { transactionDate: 'desc' },
        take: MAX_SCAN,
      }),
      this.ctx.prisma.transaction.findMany({
        where: {
          ...visibleTransactionsWhere(household.id, memberId),
          categoryId: { not: null },
          OR: [
            { categorySource: 'MANUAL' },
            { categorySource: 'RULE', categoryConfidence: { gte: REVIEW_THRESHOLD } },
          ],
        },
        select: { description: true, counterpartyName: true, categoryId: true },
        orderBy: { transactionDate: 'desc' },
        take: MAX_SCAN,
      }),
    ]);

    const groups = new Map<
      string,
      { key: string; currency: Currency; example: string; count: number; totalMinor: bigint }
    >();
    for (const row of unresolved) {
      const key = groupKeyOf(row.description, row.counterpartyName);
      if (key.length < 3) continue;
      const currency = row.currency as Currency;
      const id = `${currency}|${key}`;
      const group = groups.get(id) ?? {
        key,
        currency,
        example: row.counterpartyName ?? row.description,
        count: 0,
        totalMinor: 0n,
      };
      group.count += 1;
      group.totalMinor += parseDecimalToMinor(
        row.amount.toFixed(CURRENCY_EXPONENTS[currency]),
        currency,
      );
      groups.set(id, group);
    }
    if (groups.size === 0) return [];

    // What the household already decided for each key: the favourite category and how often.
    const votes = new Map<string, Map<string, number>>();
    for (const row of known) {
      if (!row.categoryId) continue;
      const key = groupKeyOf(row.description, row.counterpartyName);
      const byCategory = votes.get(key) ?? new Map<string, number>();
      byCategory.set(row.categoryId, (byCategory.get(row.categoryId) ?? 0) + 1);
      votes.set(key, byCategory);
    }
    const favourites = new Map<string, { categoryId: string; count: number }>();
    for (const [key, byCategory] of votes) {
      const ranked = [...byCategory.entries()].sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      );
      const [first, second] = ranked;
      // Only suggest when one category clearly leads; a split decision is left to the person.
      if (first && (!second || first[1] > second[1])) {
        favourites.set(key, { categoryId: first[0], count: first[1] });
      }
    }
    const categories = await this.ctx.prisma.category.findMany({
      where: {
        householdId: household.id,
        deletedAt: null,
        id: { in: [...new Set([...favourites.values()].map((f) => f.categoryId))] },
      },
      select: { id: true, name: true, parent: { select: { name: true } } },
    });
    const categoryById = new Map(categories.map((c) => [c.id, c]));

    return [...groups.values()]
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
      .slice(0, MAX_GROUPS)
      .map((group) => {
        const favourite = favourites.get(group.key);
        const category = favourite ? categoryById.get(favourite.categoryId) : undefined;
        return {
          key: group.key,
          currency: group.currency,
          example: group.example,
          count: group.count,
          total: minorToDecimal(group.totalMinor, group.currency),
          suggestion:
            favourite && category
              ? {
                  categoryId: category.id,
                  name: category.name,
                  parentName: category.parent?.name ?? null,
                  count: favourite.count,
                }
              : null,
        };
      });
  }

  /**
   * Maps a group to a category and remembers it: a rule keyed on the shared text is created (or re-pointed if
   * one already exists), then applied to every similar transaction not set by hand. Future imports follow it.
   */
  async apply(caller: Caller, input: ApplyGroupInput): Promise<ApplyGroupResultDto> {
    const { household, memberId } = caller.membership;
    if (!can(caller.membership.role, 'categorization:manage')) throw new ForbiddenError();
    const pattern = normalizeText(input.key);
    if (pattern.replace(/ /g, '').length < 3) {
      throw new ValidationError([{ path: 'key', message: 'The keyword is too short.' }]);
    }
    const category = await this.ctx.prisma.category.findFirst({
      where: { id: input.categoryId, householdId: household.id, deletedAt: null },
    });
    if (!category)
      throw new ValidationError([{ path: 'categoryId', message: 'Category not found.' }]);

    const outcome = await this.ctx.prisma.$transaction(async (tx) => {
      const existing = await tx.categorizationRule.findFirst({
        where: {
          householdId: household.id,
          matchField: 'ANY',
          matchType: 'CONTAINS',
          direction: 'ANY',
          normalizedPattern: pattern,
        },
        include: {
          category: { include: { parent: { select: { name: true } } } },
          merchant: { select: { id: true, name: true } },
        },
      });
      let rule;
      if (existing) {
        await tx.categorizationRule.updateMany({
          where: { id: existing.id, householdId: household.id },
          data: { categoryId: input.categoryId, isActive: true },
        });
        rule = await tx.categorizationRule.findFirstOrThrow({
          where: { id: existing.id },
          include: {
            category: { include: { parent: { select: { name: true } } } },
            merchant: { select: { id: true, name: true } },
          },
        });
      } else {
        rule = await createRuleRecord(tx, household.id, memberId, {
          name: input.key,
          matchField: 'ANY',
          matchType: 'CONTAINS',
          pattern: input.key,
          direction: 'ANY',
          categoryId: input.categoryId,
          merchantId: null,
          priority: 100,
          confidence: 90,
          isActive: true,
        });
      }
      const result = await applyCategorization(tx, household.id, {
        scope: 'automatic',
        where: visibleTransactionsWhere(household.id, memberId),
        onlyRuleId: rule.id,
      });
      return { rule, applied: result.changed };
    });

    await writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action: 'categorization.group_mapped',
      entityType: 'CategorizationRule',
      entityId: outcome.rule.id,
      householdId: household.id,
      actorUserId: caller.userId,
      metadata: { applied: outcome.applied },
      ip: caller.ip,
    });
    return { rule: toRuleDto(outcome.rule, outcome.applied), applied: outcome.applied };
  }
}
