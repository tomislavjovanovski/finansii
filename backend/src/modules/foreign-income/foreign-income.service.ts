import {
  CURRENCY_EXPONENTS,
  minorToDecimal,
  parseDecimalToMinor,
  type CreateForeignIncomeSourceInput,
  type Currency,
  type ForeignConversionDto,
  type ForeignIncomeSourceDto,
  type MarkForeignConversionInput,
  type UpdateForeignIncomeSourceInput,
} from '@finansii/shared';
import type { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can, canChangeVisibility, canModifyAccount, canViewAccount } from '../households/policy';
import type { Db } from '../imports/imports.repository';
import { visibleTransactionsWhere } from '../transactions/visibility';
import { countedIn, monthSchedule, monthsBetween, type SourceDef } from './domain/schedule';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const MONTHS_SHOWN = 6;

/** Service-layer clock: the domain never reads the time, it is handed `today`. */
export const todayIso = (): string => new Date().toISOString().slice(0, 10);
const monthOfDate = (date: Date): string => date.toISOString().slice(0, 7);
const firstOfMonth = (month: string): Date => new Date(`${month}-01T00:00:00Z`);

type SourceRow = Prisma.ForeignIncomeSourceGetPayload<object>;

export function toSourceDef(row: SourceRow): SourceDef {
  const currency = row.currency as Currency;
  return {
    amountMinor: parseDecimalToMinor(row.amount.toFixed(CURRENCY_EXPONENTS[currency]), currency),
    dayOfMonth: row.dayOfMonth,
    startMonth: monthOfDate(row.startMonth),
    endMonth: row.endMonth ? monthOfDate(row.endMonth) : null,
    isActive: row.isActive,
  };
}

/** Months in which real income in `currency` exists in the given accounts: declared income yields to it. */
export async function loadActualMonths(
  db: Db,
  params: {
    householdId: string;
    accountWhere: Prisma.BankAccountWhereInput;
    currency: string;
    firstMonth: string;
    lastMonth: string;
  },
): Promise<Set<string>> {
  const last = monthsBetween(params.lastMonth, params.lastMonth)[0] ?? params.lastMonth;
  const end = new Date(firstOfMonth(last));
  end.setUTCMonth(end.getUTCMonth() + 1);
  const rows = await db.transaction.findMany({
    where: {
      householdId: params.householdId,
      deletedAt: null,
      status: 'COMPLETED',
      type: 'INCOME',
      currency: params.currency,
      // A payment that is itself marked as converted foreign income is not "real foreign income".
      foreignConversion: null,
      transactionDate: { gte: firstOfMonth(params.firstMonth), lt: end },
      account: { is: params.accountWhere },
    },
    select: { transactionDate: true },
  });
  return new Set(rows.map((row) => monthOfDate(row.transactionDate)));
}

export interface DeclaredIncome {
  sourceId: string;
  date: string;
  amountMinor: bigint;
}

/** Declared income that counts inside a date range, for one currency and one scope. Used by analytics. */
export async function declaredIncomeFor(
  db: Db,
  params: {
    householdId: string;
    sourceWhere: Prisma.ForeignIncomeSourceWhereInput;
    accountWhere: Prisma.BankAccountWhereInput;
    currency: Currency;
    from: string;
    to: string;
    today: string;
  },
): Promise<DeclaredIncome[]> {
  const sources = await db.foreignIncomeSource.findMany({
    where: {
      householdId: params.householdId,
      deletedAt: null,
      isActive: true,
      currency: params.currency,
      ...params.sourceWhere,
    },
  });
  if (sources.length === 0) return [];
  const firstMonth = params.from.slice(0, 7);
  const lastMonth = params.to.slice(0, 7);
  const months = monthsBetween(firstMonth, lastMonth);
  const [adjustments, actual] = await Promise.all([
    db.foreignIncomeMonth.findMany({
      where: {
        householdId: params.householdId,
        sourceId: { in: sources.map((s) => s.id) },
        month: { gte: firstOfMonth(firstMonth), lte: firstOfMonth(lastMonth) },
      },
    }),
    loadActualMonths(db, {
      householdId: params.householdId,
      accountWhere: params.accountWhere,
      currency: params.currency,
      firstMonth,
      lastMonth,
    }),
  ]);
  return sources.flatMap((source) => {
    const overrides = new Map(
      adjustments
        .filter((entry) => entry.sourceId === source.id)
        .map((entry) => [
          monthOfDate(entry.month),
          parseDecimalToMinor(
            entry.amount.toFixed(CURRENCY_EXPONENTS[params.currency]),
            params.currency,
          ),
        ]),
    );
    return countedIn(
      monthSchedule(toSourceDef(source), overrides, months, {
        today: params.today,
        actualMonths: actual,
      }),
      { from: params.from, to: params.to },
    ).map((entry) => ({ sourceId: source.id, date: entry.date, amountMinor: entry.amountMinor }));
  });
}

export class ForeignIncomeService {
  constructor(private readonly ctx: AppContext) {}

  private actor(caller: Caller) {
    return { memberId: caller.membership.memberId, role: caller.membership.role };
  }

  private audit(caller: Caller, action: string, id: string, metadata?: Prisma.InputJsonObject) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'ForeignIncomeSource',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  private requireManage(caller: Caller): void {
    if (!can(caller.membership.role, 'accounts:create')) throw new ForbiddenError();
  }

  /** Visible sources: shared ones plus the caller's own private ones. */
  private visibleWhere(caller: Caller): Prisma.ForeignIncomeSourceWhereInput {
    return {
      householdId: caller.membership.household.id,
      deletedAt: null,
      OR: [{ visibility: 'SHARED' }, { ownerMemberId: caller.membership.memberId }],
    };
  }

  private async load(caller: Caller, id: string): Promise<SourceRow> {
    const row = await this.ctx.prisma.foreignIncomeSource.findFirst({
      where: { id, ...this.visibleWhere(caller) },
    });
    if (!row) throw new NotFoundError('Foreign income not found.');
    return row;
  }

  private async toDto(caller: Caller, row: SourceRow): Promise<ForeignIncomeSourceDto> {
    const currency = row.currency as Currency;
    const { household, memberId } = caller.membership;
    const today = todayIso();
    const thisMonth = today.slice(0, 7);
    const firstShown = monthsBetween('1900-01', thisMonth).slice(-MONTHS_SHOWN)[0] ?? thisMonth;
    const months = monthsBetween(firstShown, thisMonth);

    const [adjustments, actual] = await Promise.all([
      this.ctx.prisma.foreignIncomeMonth.findMany({
        where: { householdId: household.id, sourceId: row.id },
      }),
      loadActualMonths(this.ctx.prisma, {
        householdId: household.id,
        accountWhere: {
          householdId: household.id,
          deletedAt: null,
          OR: [{ visibility: 'SHARED' }, { ownerMemberId: memberId }],
        },
        currency,
        firstMonth: firstShown,
        lastMonth: thisMonth,
      }),
    ]);
    const overrides = new Map(
      adjustments.map((entry) => [
        monthOfDate(entry.month),
        parseDecimalToMinor(entry.amount.toFixed(CURRENCY_EXPONENTS[currency]), currency),
      ]),
    );
    const schedule = monthSchedule(toSourceDef(row), overrides, months, {
      today,
      actualMonths: actual,
    });
    return {
      id: row.id,
      name: row.name,
      currency,
      amount: row.amount.toFixed(CURRENCY_EXPONENTS[currency]),
      dayOfMonth: row.dayOfMonth,
      startMonth: monthOfDate(row.startMonth),
      endMonth: row.endMonth ? monthOfDate(row.endMonth) : null,
      visibility: row.visibility,
      ownerMemberId: row.ownerMemberId,
      isActive: row.isActive,
      months: schedule
        .map((entry) => ({
          month: entry.month,
          date: entry.date,
          amount: minorToDecimal(entry.amountMinor, currency),
          adjusted: entry.adjusted,
          status: entry.status,
        }))
        .reverse(),
    };
  }

  async list(caller: Caller): Promise<ForeignIncomeSourceDto[]> {
    const rows = await this.ctx.prisma.foreignIncomeSource.findMany({
      where: this.visibleWhere(caller),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return Promise.all(rows.map((row) => this.toDto(caller, row)));
  }

  private assertMonths(startMonth: string, endMonth: string | null | undefined): void {
    if (endMonth && endMonth < startMonth) {
      throw new ValidationError([
        { path: 'endMonth', message: 'The end month must not be before the start month.' },
      ]);
    }
  }

  async create(
    caller: Caller,
    input: CreateForeignIncomeSourceInput,
  ): Promise<ForeignIncomeSourceDto> {
    this.requireManage(caller);
    this.assertMonths(input.startMonth, input.endMonth);
    try {
      parseDecimalToMinor(input.amount, input.currency);
    } catch {
      throw new ValidationError([
        {
          path: 'amount',
          message: `${input.currency} allows at most ${CURRENCY_EXPONENTS[input.currency]} decimal places`,
        },
      ]);
    }
    const row = await this.ctx.prisma.foreignIncomeSource.create({
      data: {
        householdId: caller.membership.household.id,
        ownerMemberId: caller.membership.memberId,
        name: input.name,
        currency: input.currency,
        amount: input.amount,
        dayOfMonth: input.dayOfMonth,
        startMonth: firstOfMonth(input.startMonth),
        endMonth: input.endMonth ? firstOfMonth(input.endMonth) : null,
        visibility: input.visibility,
        isActive: input.isActive,
      },
    });
    await this.audit(caller, 'foreign_income.created', row.id, { currency: input.currency });
    return this.toDto(caller, row);
  }

  async update(
    caller: Caller,
    id: string,
    input: UpdateForeignIncomeSourceInput,
  ): Promise<ForeignIncomeSourceDto> {
    this.requireManage(caller);
    const row = await this.load(caller, id);
    if (!canModifyAccount(this.actor(caller), row)) throw new ForbiddenError();
    if (
      input.visibility !== undefined &&
      input.visibility !== row.visibility &&
      !canChangeVisibility(this.actor(caller), row)
    ) {
      throw new ForbiddenError('Only the owner can change who sees this income.');
    }
    const start = input.startMonth ?? monthOfDate(row.startMonth);
    const end =
      input.endMonth === undefined
        ? row.endMonth
          ? monthOfDate(row.endMonth)
          : null
        : input.endMonth;
    this.assertMonths(start, end);
    if (input.amount !== undefined) {
      try {
        parseDecimalToMinor(input.amount, row.currency as Currency);
      } catch {
        throw new ValidationError([
          {
            path: 'amount',
            message: `${row.currency} allows at most ${CURRENCY_EXPONENTS[row.currency as Currency]} decimal places`,
          },
        ]);
      }
    }
    await this.ctx.prisma.foreignIncomeSource.updateMany({
      where: { id, householdId: caller.membership.household.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
        ...(input.dayOfMonth !== undefined ? { dayOfMonth: input.dayOfMonth } : {}),
        ...(input.startMonth !== undefined ? { startMonth: firstOfMonth(input.startMonth) } : {}),
        ...(input.endMonth !== undefined
          ? { endMonth: input.endMonth ? firstOfMonth(input.endMonth) : null }
          : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await this.audit(caller, 'foreign_income.updated', id, { fields: Object.keys(input) });
    return this.toDto(caller, await this.load(caller, id));
  }

  async remove(caller: Caller, id: string): Promise<void> {
    this.requireManage(caller);
    const row = await this.load(caller, id);
    if (!canModifyAccount(this.actor(caller), row)) throw new ForbiddenError();
    // Soft delete: payments marked as converted from it keep their link, so history stays explainable.
    await this.ctx.prisma.foreignIncomeSource.updateMany({
      where: { id, householdId: caller.membership.household.id },
      data: { deletedAt: new Date() },
    });
    await this.audit(caller, 'foreign_income.deleted', id);
  }

  async setMonth(
    caller: Caller,
    id: string,
    month: string,
    amount: string,
  ): Promise<ForeignIncomeSourceDto> {
    this.requireManage(caller);
    const row = await this.load(caller, id);
    if (!canModifyAccount(this.actor(caller), row)) throw new ForbiddenError();
    try {
      parseDecimalToMinor(amount, row.currency as Currency);
    } catch {
      throw new ValidationError([
        {
          path: 'amount',
          message: `${row.currency} allows at most ${CURRENCY_EXPONENTS[row.currency as Currency]} decimal places`,
        },
      ]);
    }
    await this.ctx.prisma.foreignIncomeMonth.upsert({
      where: { sourceId_month: { sourceId: id, month: firstOfMonth(month) } },
      create: { householdId: row.householdId, sourceId: id, month: firstOfMonth(month), amount },
      update: { amount },
    });
    await this.audit(caller, 'foreign_income.month_set', id, { month });
    return this.toDto(caller, row);
  }

  async clearMonth(caller: Caller, id: string, month: string): Promise<ForeignIncomeSourceDto> {
    this.requireManage(caller);
    const row = await this.load(caller, id);
    if (!canModifyAccount(this.actor(caller), row)) throw new ForbiddenError();
    await this.ctx.prisma.foreignIncomeMonth.deleteMany({
      where: { householdId: row.householdId, sourceId: id, month: firstOfMonth(month) },
    });
    await this.audit(caller, 'foreign_income.month_cleared', id, { month });
    return this.toDto(caller, row);
  }

  // ---- converted payments ---------------------------------------------------------------------------

  /** Marks an incoming payment as money converted from a foreign income, and how much of it was used. */
  async markConversion(
    caller: Caller,
    input: MarkForeignConversionInput,
  ): Promise<ForeignConversionDto> {
    if (!can(caller.membership.role, 'transactions:write')) throw new ForbiddenError();
    const { household, memberId } = caller.membership;
    const source = await this.load(caller, input.sourceId);
    const tx = await this.ctx.prisma.transaction.findFirst({
      where: { id: input.transactionId, ...visibleTransactionsWhere(household.id, memberId) },
      include: {
        account: { select: { visibility: true, ownerMemberId: true } },
        transferTo: { where: { status: { in: ['SUGGESTED', 'CONFIRMED'] } }, select: { id: true } },
        transferFrom: {
          where: { status: { in: ['SUGGESTED', 'CONFIRMED'] } },
          select: { id: true },
        },
      },
    });
    if (!tx) throw new NotFoundError('Transaction not found.');
    if (!canModifyAccount(this.actor(caller), tx.account)) throw new ForbiddenError();
    if (tx.amount.isNegative() || tx.amount.isZero() || tx.type === 'TRANSFER') {
      throw new ValidationError([
        {
          path: 'transactionId',
          message: 'Only an incoming payment can be marked as converted income.',
        },
      ]);
    }
    if (tx.currency === source.currency) {
      throw new ValidationError([
        {
          path: 'sourceId',
          message: 'The payment must be in a different currency than the foreign income.',
        },
      ]);
    }
    if (tx.transferTo.length > 0 || tx.transferFrom.length > 0) {
      throw new ConflictError(
        'ALREADY_LINKED',
        'This payment is already linked as a transfer between your accounts.',
      );
    }
    const currency = source.currency as Currency;
    try {
      parseDecimalToMinor(input.foreignAmount, currency);
    } catch {
      throw new ValidationError([
        {
          path: 'foreignAmount',
          message: `${currency} allows at most ${CURRENCY_EXPONENTS[currency]} decimal places`,
        },
      ]);
    }
    await this.ctx.prisma.foreignConversion.upsert({
      where: { transactionId: tx.id },
      create: {
        householdId: household.id,
        transactionId: tx.id,
        sourceId: source.id,
        foreignAmount: input.foreignAmount,
        createdByMemberId: memberId,
      },
      update: { sourceId: source.id, foreignAmount: input.foreignAmount },
    });
    await this.audit(caller, 'foreign_income.conversion_marked', source.id, {
      transactionId: tx.id,
    });
    return {
      sourceId: source.id,
      sourceName: source.name,
      currency,
      amount:
        parseDecimalToMinor(input.foreignAmount, currency) >= 0n
          ? minorToDecimal(parseDecimalToMinor(input.foreignAmount, currency), currency)
          : input.foreignAmount,
    };
  }

  async clearConversion(caller: Caller, transactionId: string): Promise<void> {
    if (!can(caller.membership.role, 'transactions:write')) throw new ForbiddenError();
    const { household, memberId } = caller.membership;
    const tx = await this.ctx.prisma.transaction.findFirst({
      where: { id: transactionId, ...visibleTransactionsWhere(household.id, memberId) },
      include: {
        account: { select: { visibility: true, ownerMemberId: true } },
        foreignConversion: true,
      },
    });
    if (!tx?.foreignConversion) throw new NotFoundError('Conversion not found.');
    if (!canModifyAccount(this.actor(caller), tx.account)) throw new ForbiddenError();
    await this.ctx.prisma.foreignConversion.deleteMany({
      where: { transactionId, householdId: household.id },
    });
    await this.audit(caller, 'foreign_income.conversion_cleared', tx.foreignConversion.sourceId, {
      transactionId,
    });
  }
}

/** Whether a source may be shown to this member (used when a transaction mentions its source). */
export function canSeeSource(
  actor: { memberId: string; role: AuthMembership['role'] },
  source: { visibility: 'SHARED' | 'PRIVATE'; ownerMemberId: string },
): boolean {
  return canViewAccount(actor, source);
}
