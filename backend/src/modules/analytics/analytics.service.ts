import {
  CURRENCY_EXPONENTS,
  impliedRate,
  minorToDecimal,
  parseDecimalToMinor,
  percentOf,
  type AnalyticsOverviewDto,
  type AnalyticsQuery,
  type ConversionTotalDto,
  type Currency,
  type ForeignIncomeDto,
  type ForeignIncomeResponseDto,
} from '@finansii/shared';
import type { Prisma } from '../../db';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { declaredIncomeFor, todayIso } from '../foreign-income/foreign-income.service';
import { computeOverview, type AnalyticsTx, type ConversionTotal } from './domain/aggregate';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const counterpartSelect = {
  currency: true,
  amount: true,
  account: { select: { visibility: true, ownerMemberId: true } },
} as const;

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

  /** Foreign-income sources in scope, by the same privacy rule as accounts. */
  private sourceScope(
    caller: Caller,
    scope: AnalyticsQuery['scope'],
  ): Prisma.ForeignIncomeSourceWhereInput {
    return scope === 'personal'
      ? { ownerMemberId: caller.membership.memberId }
      : { visibility: 'SHARED' };
  }

  /** The same scope rule as {@link accountScope}, for an account already loaded. */
  private inScope(
    caller: Caller,
    scope: AnalyticsQuery['scope'],
    account: { visibility: string; ownerMemberId: string },
  ): boolean {
    return scope === 'personal'
      ? account.ownerMemberId === caller.membership.memberId
      : account.visibility === 'SHARED';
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
    const declaredCurrencies = query.accountId
      ? []
      : (
          await this.ctx.prisma.foreignIncomeSource.findMany({
            where: {
              householdId: household.id,
              deletedAt: null,
              isActive: true,
              ...this.sourceScope(caller, query.scope),
            },
            distinct: ['currency'],
            select: { currency: true },
          })
        ).map((row) => row.currency as Currency);
    const currencies = [
      ...new Set([...present.map((row) => row.currency as Currency), ...declaredCurrencies]),
    ].sort();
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
        // Counterpart of a confirmed transfer, to recognise currency conversions.
        transferFrom: {
          where: { status: 'CONFIRMED' },
          select: { to: { select: counterpartSelect } },
        },
        transferTo: {
          where: { status: 'CONFIRMED' },
          select: { from: { select: counterpartSelect } },
        },
        foreignConversion: {
          select: {
            foreignAmount: true,
            source: { select: { currency: true, visibility: true, ownerMemberId: true } },
          },
        },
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
    const txs: AnalyticsTx[] = rows.map((row) => {
      const counterpart = row.transferFrom[0]?.to ?? row.transferTo[0]?.from;
      const marked = row.foreignConversion;
      const markedConversion =
        row.type === 'INCOME' && marked && this.inScope(caller, query.scope, marked.source)
          ? {
              currency: marked.source.currency,
              amountMinor: parseDecimalToMinor(
                marked.foreignAmount.toFixed(
                  CURRENCY_EXPONENTS[marked.source.currency as Currency],
                ),
                marked.source.currency as Currency,
              ),
            }
          : undefined;
      const conversion =
        markedConversion ??
        (row.type === 'TRANSFER' &&
        counterpart &&
        counterpart.currency !== currency &&
        this.inScope(caller, query.scope, counterpart.account)
          ? {
              currency: counterpart.currency,
              amountMinor: parseDecimalToMinor(
                counterpart.amount.toFixed(CURRENCY_EXPONENTS[counterpart.currency as Currency]),
                counterpart.currency as Currency,
              ),
            }
          : undefined);
      return {
        type: row.type,
        status: row.status,
        amountMinor: parseDecimalToMinor(row.amount.toFixed(exponent), currency),
        date: row.transactionDate.toISOString().slice(0, 10),
        categoryId: row.categoryId,
        merchantId: row.merchantId,
        accountType: row.account.type,
        conversion,
      };
    });
    // Income declared once ("I receive $3,500 a month") counts in the month it is due. A specific account
    // filter excludes it, because it belongs to no account.
    const declared = query.accountId
      ? []
      : await declaredIncomeFor(this.ctx.prisma, {
          householdId: household.id,
          sourceWhere: this.sourceScope(caller, query.scope),
          accountWhere,
          currency,
          from: query.from,
          to: query.to,
          today: todayIso(),
        });
    for (const entry of declared) {
      txs.push({
        type: 'INCOME',
        status: 'COMPLETED',
        amountMinor: entry.amountMinor,
        date: entry.date,
        categoryId: null,
        merchantId: null,
        accountType: 'FOREIGN_INCOME',
        declared: true,
      });
    }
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
    const conversionDto =
      (direction: 'in' | 'out') =>
      (entry: ConversionTotal): ConversionTotalDto => {
        const other = entry.currency as Currency;
        return {
          currency: other,
          amount: money(entry.amount),
          otherAmount: minorToDecimal(entry.otherAmount, other),
          // Units of the receiving currency per 1 unit of the sending currency.
          rate:
            direction === 'in'
              ? impliedRate(entry.amount, currency, entry.otherAmount, other)
              : impliedRate(entry.otherAmount, other, entry.amount, currency),
          count: entry.count,
        };
      };

    return {
      scope: query.scope,
      from: query.from,
      to: query.to,
      currency,
      currencies,
      granularity: result.granularity,
      summary: {
        income: money(result.income),
        incomeConverted: money(result.incomeConverted),
        incomeDeclared: money(result.incomeDeclared),
        expenses: money(result.expenses),
        net: money(result.net),
        saved: money(result.saved),
        savingsRate: result.savingsRate,
        transactionCount: result.transactionCount,
      },
      conversionsIn: result.conversionsIn.map(conversionDto('in')),
      conversionsOut: result.conversionsOut.map(conversionDto('out')),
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

  /**
   * For each foreign currency: what was received, how much of it was converted (and at what rate, from the
   * person's own transactions), and what the local spending in the same period is worth in the foreign
   * currency. The equivalent is an estimate: spending is not tied to a specific income.
   */
  async foreignIncome(
    caller: Caller,
    query: Pick<AnalyticsQuery, 'scope' | 'from' | 'to'>,
  ): Promise<ForeignIncomeResponseDto> {
    const { household } = caller.membership;
    const accountWhere = this.accountScope(caller, query.scope);
    const base = household.baseCurrency;
    const range = {
      gte: new Date(`${query.from}T00:00:00Z`),
      lte: new Date(`${query.to}T00:00:00Z`),
    };

    const links = await this.ctx.prisma.transferLink.findMany({
      where: {
        householdId: household.id,
        status: 'CONFIRMED',
        from: { is: { deletedAt: null, transactionDate: range, account: { is: accountWhere } } },
        to: { is: { deletedAt: null, account: { is: accountWhere } } },
      },
      select: {
        from: { select: { currency: true, amount: true } },
        to: { select: { currency: true, amount: true } },
      },
    });

    // (foreign -> local) pairs, summed in minor units of each currency.
    const pairs = new Map<
      string,
      { foreign: Currency; local: Currency; out: bigint; in: bigint; count: number }
    >();
    for (const link of links) {
      const foreign = link.from.currency as Currency;
      const local = link.to.currency as Currency;
      if (foreign === local) continue;
      const key = `${foreign}>${local}`;
      const pair = pairs.get(key) ?? { foreign, local, out: 0n, in: 0n, count: 0 };
      const outMinor = parseDecimalToMinor(
        link.from.amount.toFixed(CURRENCY_EXPONENTS[foreign]),
        foreign,
      );
      const inMinor = parseDecimalToMinor(link.to.amount.toFixed(CURRENCY_EXPONENTS[local]), local);
      pair.out += outMinor < 0n ? -outMinor : outMinor;
      pair.in += inMinor;
      pair.count += 1;
      pairs.set(key, pair);
    }

    // Payments the person marked as converted from a foreign income (no USD statement needed). A payment that
    // is also linked as a transfer is already counted above, so it is skipped here.
    const marked = await this.ctx.prisma.foreignConversion.findMany({
      where: {
        householdId: household.id,
        source: { is: { deletedAt: null, ...this.sourceScope(caller, query.scope) } },
        transaction: {
          is: {
            deletedAt: null,
            status: 'COMPLETED',
            transactionDate: range,
            account: { is: accountWhere },
            transferTo: { none: { status: 'CONFIRMED' } },
          },
        },
      },
      select: {
        foreignAmount: true,
        source: { select: { currency: true } },
        transaction: { select: { currency: true, amount: true } },
      },
    });
    for (const entry of marked) {
      const foreign = entry.source.currency as Currency;
      const local = entry.transaction.currency as Currency;
      const key = `${foreign}>${local}`;
      const pair = pairs.get(key) ?? { foreign, local, out: 0n, in: 0n, count: 0 };
      pair.out += parseDecimalToMinor(
        entry.foreignAmount.toFixed(CURRENCY_EXPONENTS[foreign]),
        foreign,
      );
      pair.in += parseDecimalToMinor(
        entry.transaction.amount.toFixed(CURRENCY_EXPONENTS[local]),
        local,
      );
      pair.count += 1;
      pairs.set(key, pair);
    }

    const overviewBase = await this.overview(caller, { ...query, currency: base });
    const foreignCurrencies = [
      ...new Set([
        ...overviewBase.currencies.filter((code) => code !== base),
        ...[...pairs.values()].map((pair) => pair.foreign),
      ]),
    ].sort();

    // Several foreign currencies funding the same local one would share its spending, so no equivalent then.
    const fundersOf = new Map<Currency, Set<Currency>>();
    for (const pair of pairs.values()) {
      fundersOf.set(pair.local, (fundersOf.get(pair.local) ?? new Set()).add(pair.foreign));
    }

    const sources: ForeignIncomeDto[] = [];
    for (const currency of foreignCurrencies) {
      const view = await this.overview(caller, { ...query, currency });
      const receivedMinor =
        parseDecimalToMinor(view.summary.income, currency) -
        parseDecimalToMinor(view.summary.incomeConverted, currency);
      const mine = [...pairs.values()].filter((pair) => pair.foreign === currency);
      const convertedOut = mine.reduce((total, pair) => total + pair.out, 0n);
      if (receivedMinor <= 0n && mine.length === 0) continue;

      let spent: ForeignIncomeDto['spent'] = null;
      const target = [...mine].sort((a, b) => (a.in > b.in ? -1 : 1))[0];
      if (target) {
        const localView = await this.overview(caller, { ...query, currency: target.local });
        const spentMinor = parseDecimalToMinor(localView.summary.expenses, target.local);
        const single = (fundersOf.get(target.local)?.size ?? 0) === 1 && target.in > 0n;
        spent = {
          currency: target.local,
          amount: minorToDecimal(spentMinor, target.local),
          foreignEquivalent: single
            ? minorToDecimal((spentMinor * target.out) / target.in, currency)
            : null,
        };
      }
      sources.push({
        currency,
        received: minorToDecimal(receivedMinor, currency),
        convertedOut: minorToDecimal(convertedOut, currency),
        convertedShare: receivedMinor > 0n ? percentOf(convertedOut, receivedMinor, 1) : null,
        remaining: minorToDecimal(receivedMinor - convertedOut, currency),
        conversions: mine.map((pair) => ({
          currency: pair.local,
          foreignAmount: minorToDecimal(pair.out, currency),
          localAmount: minorToDecimal(pair.in, pair.local),
          rate: impliedRate(pair.in, pair.local, pair.out, currency),
          count: pair.count,
        })),
        spent,
      });
    }
    return { scope: query.scope, from: query.from, to: query.to, sources };
  }
}
