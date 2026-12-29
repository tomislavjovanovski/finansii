import {
  CURRENCY_EXPONENTS,
  MoneyError,
  parseDecimalToMinor,
  type CreateTransactionInput,
  type Currency,
  type ListTransactionsQuery,
  type Paginated,
  type TransactionDto,
  type TransactionType,
  type UpdateTransactionInput,
} from '@finansii/shared';
import { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can, canModifyAccount } from '../households/policy';
import { computeFingerprint } from '../imports/domain/fingerprint';
import { TransactionsRepository, type TransactionRecord } from './transactions.repository';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

export function toTransactionDto(tx: TransactionRecord): TransactionDto {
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
      { path: 'type', message: `A ${type.toLowerCase()} cannot have a ${negative ? 'negative' : 'positive'} amount.` },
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
    return { data: data.map(toTransactionDto), page: query.page, pageSize: query.pageSize, total };
  }

  async get(caller: Caller, id: string): Promise<TransactionDto> {
    const { household, memberId } = caller.membership;
    const tx = await this.repo.findVisible(household.id, memberId, id);
    if (!tx) throw new NotFoundError('Transaction not found.');
    return toTransactionDto(tx);
  }

  async create(caller: Caller, input: CreateTransactionInput): Promise<TransactionDto> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'transactions:write')) throw new ForbiddenError();
    const account = await this.repo.findAccount(household.id, memberId, input.accountId);
    if (!account) throw new NotFoundError('Account not found.');
    if (!canModifyAccount({ memberId, role }, account)) throw new ForbiddenError();
    if (account.isArchived) {
      throw new ConflictError('ACCOUNT_INACTIVE', 'This account is inactive. Reactivate it to add transactions.');
    }

    const currency = account.currency as Currency;
    let minor: bigint;
    try {
      minor = parseDecimalToMinor(input.amount, currency);
    } catch (error) {
      const message = error instanceof MoneyError ? error.message : 'Invalid amount.';
      throw new ValidationError([{ path: 'amount', message }]);
    }
    if (minor === 0n) throw new ValidationError([{ path: 'amount', message: 'The amount cannot be zero.' }]);
    const negative = minor < 0n;
    const type: TransactionType = input.type ?? (negative ? 'EXPENSE' : 'INCOME');
    assertTypeMatchesSign(type, negative);

    const tx = await this.repo.create({
      householdId: household.id,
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
    return toTransactionDto(tx);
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

  /** Soft delete. The row keeps its place so a later re-import is recognised instead of resurrecting it. */
  async remove(caller: Caller, id: string): Promise<void> {
    const { role, household, memberId } = caller.membership;
    const existing = await this.repo.findVisible(household.id, memberId, id);
    if (!existing) throw new NotFoundError('Transaction not found.');
    const account = await this.repo.findAccount(household.id, memberId, existing.accountId);
    if (!account || !canModifyAccount({ memberId, role }, account) || role === 'VIEWER') {
      throw new ForbiddenError();
    }
    await this.repo.update(household.id, id, { deletedAt: new Date() });
    await this.audit(caller, 'transactions.deleted', id);
  }
}
