import {
  CURRENCY_EXPONENTS,
  MoneyError,
  parseDecimalToMinor,
  type CreateTransactionInput,
  type Currency,
  type ListTransactionsQuery,
  type Paginated,
  type SetCategoryInput,
  type SetCategoryResultDto,
  type TransactionDto,
  type TransactionType,
  type UpdateTransactionInput,
} from '@finansii/shared';
import { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import {
  applyCategorization,
  loadCategorizationContext,
} from '../categorization/categorization.service';
import { REVIEW_THRESHOLD, categorize } from '../categorization/domain/engine';
import { can, canModifyAccount } from '../households/policy';
import { computeFingerprint } from '../imports/domain/fingerprint';
import { createRuleRecord, toRuleDto, upsertTagRule } from '../rules/rules.service';
import { releaseTransfersOf } from '../transfers/transfers.service';
import { visibleTransactionsWhere } from './visibility';
import { TransactionsRepository, type TransactionRecord } from './transactions.repository';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

function transferOf(tx: TransactionRecord): TransactionDto['transfer'] {
  const out = tx.transferFrom[0];
  if (out) {
    return {
      id: out.id,
      status: out.status as 'SUGGESTED' | 'CONFIRMED',
      counterpartTransactionId: out.toTransactionId,
    };
  }
  const incoming = tx.transferTo[0];
  if (incoming) {
    return {
      id: incoming.id,
      status: incoming.status as 'SUGGESTED' | 'CONFIRMED',
      counterpartTransactionId: incoming.fromTransactionId,
    };
  }
  return null;
}

/** A conversion's source is shown only to members who may see that source (private income stays private). */
function foreignConversionOf(
  tx: TransactionRecord,
  viewerMemberId: string,
): TransactionDto['foreignConversion'] {
  const link = tx.foreignConversion;
  if (!link) return null;
  const { source } = link;
  if (source.visibility === 'PRIVATE' && source.ownerMemberId !== viewerMemberId) return null;
  const currency = source.currency as Currency;
  return {
    sourceId: source.id,
    sourceName: source.name,
    currency,
    amount: link.foreignAmount.toFixed(CURRENCY_EXPONENTS[currency]),
  };
}

export function toTransactionDto(tx: TransactionRecord, viewerMemberId: string): TransactionDto {
  const currency = tx.currency as Currency;
  const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
  return {
    id: tx.id,
    accountId: tx.accountId,
    accountName: tx.account.name,
    type: tx.type,
    status: tx.status,
    direction: tx.direction,
    amount: { amount: tx.amount.toFixed(CURRENCY_EXPONENTS[currency]), currency },
    transactionDate: iso(tx.transactionDate) ?? '',
    bookingDate: iso(tx.bookingDate),
    description: tx.description,
    originalDescription: tx.originalDescription,
    counterpartyName: tx.counterpartyName,
    bankReference: tx.bankReference,
    externalReference: tx.externalReference,
    source: tx.source,
    importBatchId: tx.importBatchId,
    category: tx.category
      ? { id: tx.category.id, name: tx.category.name, parentName: tx.category.parent?.name ?? null }
      : null,
    merchant: tx.merchant,
    categorySource: tx.categorySource,
    categoryConfidence: tx.categoryConfidence,
    categoryExplanation: tx.categoryExplanation,
    bankCategory: tx.bankCategory,
    foreignConversion: foreignConversionOf(tx, viewerMemberId),
    transfer: transferOf(tx),
    notes: tx.notes,
    createdAt: tx.createdAt.toISOString(),
    updatedAt: tx.updatedAt.toISOString(),
  };
}

/** The sign rules the database also enforces with CHECK constraints. */
function assertTypeMatchesSign(type: TransactionType, negative: boolean): void {
  const ok =
    type === 'TRANSFER' ||
    type === 'REVERSAL' ||
    (type === 'INCOME' && !negative) ||
    (type === 'REFUND' && !negative) ||
    (type === 'EXPENSE' && negative);
  if (!ok) {
    throw new ValidationError([
      {
        path: 'type',
        message: `A ${type.toLowerCase()} cannot have a ${negative ? 'negative' : 'positive'} amount.`,
      },
    ]);
  }
}

export class TransactionsService {
  private readonly repo: TransactionsRepository;

  constructor(private readonly ctx: AppContext) {
    this.repo = new TransactionsRepository(ctx.prisma);
  }

  private audit(caller: Caller, action: string, id: string, metadata?: Prisma.InputJsonObject) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'Transaction',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  async list(caller: Caller, query: ListTransactionsQuery): Promise<Paginated<TransactionDto>> {
    const { household, memberId } = caller.membership;
    const where: Prisma.TransactionWhereInput = {
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.currency ? { currency: query.currency } : {}),
      ...(query.from || query.to
        ? {
            transactionDate: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T00:00:00Z`) } : {}),
            },
          }
        : {}),
      ...(query.minAmount || query.maxAmount
        ? {
            amount: {
              ...(query.minAmount ? { gte: new Prisma.Decimal(query.minAmount) } : {}),
              ...(query.maxAmount ? { lte: new Prisma.Decimal(query.maxAmount) } : {}),
            },
          }
        : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.merchantId ? { merchantId: query.merchantId } : {}),
      AND: [
        ...(query.uncategorized
          ? [{ type: { not: 'TRANSFER' as const }, categorySource: 'UNCATEGORIZED' as const }]
          : []),
        ...(query.needsReview
          ? [
              {
                type: { not: 'TRANSFER' as const },
                OR: [
                  { categorySource: 'UNCATEGORIZED' as const },
                  {
                    categorySource: { not: 'MANUAL' as const },
                    categoryConfidence: { lt: REVIEW_THRESHOLD },
                  },
                ],
              },
            ]
          : []),
      ],
      ...(query.q
        ? {
            OR: [
              { description: { contains: query.q, mode: 'insensitive' } },
              { originalDescription: { contains: query.q, mode: 'insensitive' } },
              { counterpartyName: { contains: query.q, mode: 'insensitive' } },
              { bankReference: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const field = query.sort === 'amount' ? 'amount' : 'transactionDate';
    const { data, total } = await this.repo.list(
      household.id,
      memberId,
      where,
      [{ [field]: query.dir }, { id: query.dir }],
      (query.page - 1) * query.pageSize,
      query.pageSize,
    );
    return {
      data: data.map((row) => toTransactionDto(row, memberId)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(caller: Caller, id: string): Promise<TransactionDto> {
    const { household, memberId } = caller.membership;
    const tx = await this.repo.findVisible(household.id, memberId, id);
    if (!tx) throw new NotFoundError('Transaction not found.');
    return toTransactionDto(tx, memberId);
  }

  async create(caller: Caller, input: CreateTransactionInput): Promise<TransactionDto> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'transactions:write')) throw new ForbiddenError();
    const account = await this.repo.findAccount(household.id, memberId, input.accountId);
    if (!account) throw new NotFoundError('Account not found.');
    if (!canModifyAccount({ memberId, role }, account)) throw new ForbiddenError();
    if (account.isArchived) {
      throw new ConflictError(
        'ACCOUNT_INACTIVE',
        'This account is inactive. Reactivate it to add transactions.',
      );
    }

    const currency = account.currency as Currency;
    let minor: bigint;
    try {
      minor = parseDecimalToMinor(input.amount, currency);
    } catch (error) {
      const message = error instanceof MoneyError ? error.message : 'Invalid amount.';
      throw new ValidationError([{ path: 'amount', message }]);
    }
    if (minor === 0n)
      throw new ValidationError([{ path: 'amount', message: 'The amount cannot be zero.' }]);
    const negative = minor < 0n;
    const type: TransactionType = input.type ?? (negative ? 'EXPENSE' : 'INCOME');
    assertTypeMatchesSign(type, negative);

    const decision = categorize(
      {
        description: input.description,
        counterpartyName: input.counterpartyName ?? null,
        bankReference: null,
        externalReference: null,
        bankCategory: null,
        outflow: negative,
      },
      await loadCategorizationContext(this.ctx.prisma, household.id),
    );

    const tx = await this.repo.create({
      householdId: household.id,
      categoryId: decision.categoryId,
      merchantId: decision.merchantId,
      categorySource: decision.source,
      categorizationRuleId: decision.ruleId,
      categoryConfidence: decision.confidence,
      categoryExplanation: decision.explanation,
      accountId: account.id,
      type,
      status: input.status,
      direction: negative ? 'OUTFLOW' : 'INFLOW',
      amount: new Prisma.Decimal(input.amount),
      currency,
      transactionDate: new Date(`${input.transactionDate}T00:00:00Z`),
      bookingDate: input.bookingDate ? new Date(`${input.bookingDate}T00:00:00Z`) : null,
      description: input.description,
      originalDescription: input.description,
      counterpartyName: input.counterpartyName ?? null,
      fingerprint: computeFingerprint({
        accountId: account.id,
        transactionDate: input.transactionDate,
        amountMinor: minor,
        currency,
        description: input.description,
        counterpartyName: input.counterpartyName ?? null,
      }),
      fingerprintSeq: 1,
      source: 'MANUAL',
      notes: input.notes ?? null,
    });
    await this.audit(caller, 'transactions.created', tx.id, { type, currency });
    return toTransactionDto(tx, memberId);
  }

  async update(caller: Caller, id: string, input: UpdateTransactionInput): Promise<TransactionDto> {
    const { role, household, memberId } = caller.membership;
    const existing = await this.repo.findVisible(household.id, memberId, id);
    if (!existing) throw new NotFoundError('Transaction not found.');
    const account = await this.repo.findAccount(household.id, memberId, existing.accountId);
    if (!account || !canModifyAccount({ memberId, role }, account) || role === 'VIEWER') {
      throw new ForbiddenError();
    }
    if (input.type) assertTypeMatchesSign(input.type, existing.amount.isNegative());

    await this.repo.update(household.id, id, {
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    });
    await this.audit(caller, 'transactions.updated', id, { fields: Object.keys(input) });
    return this.get(caller, id);
  }

  /**
   * A person's decision: the category is locked (`MANUAL`) and automatic categorization never overwrites it.
   * Optionally stores a rule so similar transactions are categorized the same way in future.
   */
  async setCategory(
    caller: Caller,
    id: string,
    input: SetCategoryInput,
  ): Promise<SetCategoryResultDto> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'transactions:write')) throw new ForbiddenError();
    const existing = await this.repo.findVisible(household.id, memberId, id);
    if (!existing) throw new NotFoundError('Transaction not found.');
    const account = await this.repo.findAccount(household.id, memberId, existing.accountId);
    if (!account || !canModifyAccount({ memberId, role }, account)) throw new ForbiddenError();
    if (existing.type === 'TRANSFER') {
      throw new ConflictError(
        'TRANSFER_NOT_CATEGORIZABLE',
        'Transfers between your own accounts are not categorized.',
      );
    }
    if (input.createRule && !can(role, 'categorization:manage')) throw new ForbiddenError();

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
    if (input.createRule && !input.categoryId) {
      throw new ValidationError([
        { path: 'createRule', message: 'Choose a category to create a rule.' },
      ]);
    }

    const outcome = await this.ctx.prisma.$transaction(async (tx) => {
      await tx.transaction.updateMany({
        where: { id, householdId: household.id },
        data: {
          categoryId: input.categoryId,
          ...(input.merchantId !== undefined ? { merchantId: input.merchantId } : {}),
          categorySource: 'MANUAL',
          categorizationRuleId: null,
          categoryConfidence: input.categoryId ? 100 : null,
          categoryExplanation: input.categoryId ? 'Set manually' : 'Cleared manually',
        },
      });

      if (!input.createRule || !input.categoryId) return { rule: null, applied: 0 };
      const category = await tx.category.findFirstOrThrow({ where: { id: input.categoryId } });
      const rule =
        input.createRule.matchField === 'ANY' &&
        input.createRule.matchType === 'CONTAINS' &&
        !input.createRule.name
          ? await upsertTagRule(tx, household.id, memberId, {
              keyword: input.createRule.pattern,
              categoryId: input.categoryId,
            })
          : await createRuleRecord(tx, household.id, memberId, {
              name: input.createRule.name ?? `${input.createRule.pattern} → ${category.name}`,
              matchField: input.createRule.matchField,
              matchType: input.createRule.matchType,
              pattern: input.createRule.pattern,
              direction: 'ANY',
              categoryId: input.categoryId,
              merchantId: null,
              priority: input.createRule.priority,
              confidence: 90,
              isActive: true,
            });
      const applied = input.createRule.applyToExisting
        ? await applyCategorization(tx, household.id, {
            scope: 'automatic',
            where: visibleTransactionsWhere(household.id, memberId),
            onlyRuleId: rule.id,
          })
        : { changed: 0 };
      return { rule, applied: applied.changed };
    });

    await this.audit(caller, 'transactions.categorized', id, {
      source: 'MANUAL',
      ruleCreated: outcome.rule !== null,
      appliedToOthers: outcome.applied,
    });
    return {
      transactionId: id,
      rule: outcome.rule ? toRuleDto(outcome.rule, outcome.applied) : null,
      appliedToOthers: outcome.applied,
    };
  }

  /** Soft delete. The row keeps its place so a later re-import is recognised instead of resurrecting it. */
  async remove(caller: Caller, id: string): Promise<void> {
    const { role, household, memberId } = caller.membership;
    const existing = await this.repo.findVisible(household.id, memberId, id);
    if (!existing) throw new NotFoundError('Transaction not found.');
    const account = await this.repo.findAccount(household.id, memberId, existing.accountId);
    if (!account || !canModifyAccount({ memberId, role }, account) || role === 'VIEWER') {
      throw new ForbiddenError();
    }
    await releaseTransfersOf(this.ctx.prisma, household.id, id);
    await this.repo.update(household.id, id, { deletedAt: new Date() });
    await this.audit(caller, 'transactions.deleted', id);
  }
}
