import {
  CURRENCY_EXPONENTS,
  minorToDecimal,
  parseDecimalToMinor,
  type AnalyticsOverviewDto,
  type AnalyticsQuery,
  type Currency,
} from '@finansii/shared';
import type { Prisma } from '../../db';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { computeOverview, type AnalyticsTx } from './domain/aggregate';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

/** A guard against accidental huge reads; a household's multi-year history is far below this. */
const MAX_ROWS = 100_000;

export class AnalyticsService {
  constructor(private readonly ctx: AppContext) {}

  /**
   * The accounts a figure may be built from. Privacy is decided here, once:
   * - personal: the member's own accounts (shared and private).
   * - family: shared accounts only, so nobody's private account leaks into a family total.
   */
  private accountScope(
    caller: Caller,
    scope: AnalyticsQuery['scope'],
  ): Prisma.BankAccountWhereInput {
    const { household, memberId } = caller.membership;
    return scope === 'personal'
      ? { householdId: household.id, deletedAt: null, ownerMemberId: memberId }
      : { householdId: household.id, deletedAt: null, visibility: 'SHARED' };
  }

  async overview(caller: Caller, query: AnalyticsQuery): Promise<AnalyticsOverviewDto> {
    const { household } = caller.membership;
    const accountWhere = this.accountScope(caller, query.scope);

    if (query.accountId) {
      const account = await this.ctx.prisma.bankAccount.findFirst({
        where: { ...accountWhere, id: query.accountId },
        select: { id: true },
      });
      if (!account) throw new NotFoundError('Account not found.');
    }

    const base: Prisma.TransactionWhereInput = {
      householdId: household.id,
      deletedAt: null,
      status: { in: ['COMPLETED', 'PENDING'] },
      transactionDate: {
        gte: new Date(`${query.from}T00:00:00Z`),
        lte: new Date(`${query.to}T00:00:00Z`),
      },
      account: { is: accountWhere },
      ...(query.accountId ? { accountId: query.accountId } : {}),
    };

    const present = await this.ctx.prisma.transaction.findMany({
      where: base,
      distinct: ['currency'],
      select: { currency: true },
      orderBy: { currency: 'asc' },
    });
    const currencies = present.map((row) => row.currency as Currency);
    const baseCurrency = household.baseCurrency;
    const currency: Currency =
      query.currency ??
      (currencies.includes(baseCurrency) ? baseCurrency : (currencies[0] ?? baseCurrency));

    const rows = await this.ctx.prisma.transaction.findMany({
      where: { ...base, currency },
      select: {
        type: true,
        status: true,
        amount: true,
        transactionDate: true,
        categoryId: true,
        merchantId: true,
        account: { select: { type: true } },
      },
      take: MAX_ROWS + 1,
    });
    if (rows.length > MAX_ROWS) {
      throw new ConflictError(
        'RANGE_TOO_LARGE',
        'This period has too many transactions to analyse at once. Choose a shorter period.',
      );
    }

    const exponent = CURRENCY_EXPONENTS[currency];
    const txs: AnalyticsTx[] = rows.map((row) => ({
      type: row.type,
      status: row.status,
      amountMinor: parseDecimalToMinor(row.amount.toFixed(exponent), currency),
      date: row.transactionDate.toISOString().slice(0, 10),
      categoryId: row.categoryId,
      merchantId: row.merchantId,
      accountType: row.account.type,
    }));
    const result = computeOverview(txs, { from: query.from, to: query.to });

    const [categoryRows, merchantRows] = await Promise.all([
      this.ctx.prisma.category.findMany({
        where: {
          householdId: household.id,
          id: { in: result.categories.flatMap((c) => (c.categoryId ? [c.categoryId] : [])) },
        },
        select: { id: true, name: true, parent: { select: { name: true } } },
      }),
      this.ctx.prisma.merchant.findMany({
        where: { householdId: household.id, id: { in: result.merchants.map((m) => m.merchantId) } },
        select: { id: true, name: true },
      }),
    ]);
    const categoryById = new Map(categoryRows.map((c) => [c.id, c]));
    const merchantById = new Map(merchantRows.map((m) => [m.id, m.name]));
    const money = (minor: bigint) => minorToDecimal(minor, currency);

    return {
      scope: query.scope,
      from: query.from,
      to: query.to,
      currency,
      currencies,
      granularity: result.granularity,
      summary: {
        income: money(result.income),
        expenses: money(result.expenses),
        net: money(result.net),
        saved: money(result.saved),
        savingsRate: result.savingsRate,
        transactionCount: result.transactionCount,
      },
      transfersExcluded: {
        count: result.transfersExcluded.count,
        amount: money(result.transfersExcluded.amount),
      },
      uncategorized: {
        count: result.uncategorized.count,
        amount: money(result.uncategorized.amount),
      },
      categories: result.categories.map((entry) => {
        const category = entry.categoryId ? categoryById.get(entry.categoryId) : undefined;
        return {
          categoryId: entry.categoryId,
          name: category?.name ?? null,
          parentName: category?.parent?.name ?? null,
          amount: money(entry.amount),
          share: entry.share,
          transactionCount: entry.count,
        };
      }),
      merchants: result.merchants.map((entry) => ({
        merchantId: entry.merchantId,
        name: merchantById.get(entry.merchantId) ?? '',
        amount: money(entry.amount),
        transactionCount: entry.count,
      })),
      trend: result.trend.map((point) => ({
        period: point.period,
        income: money(point.income),
        expenses: money(point.expenses),
        net: money(point.net),
      })),
      pendingCount: result.pendingCount,
    };
  }
}
