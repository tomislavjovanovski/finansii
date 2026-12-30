import {
  CURRENCY_EXPONENTS,
  impliedRate,
  parseDecimalToMinor,
  type Currency,
  type DetectTransfersResultDto,
  type LinkTransferInput,
  type ListTransfersQuery,
  type Paginated,
  type TransactionType,
  type TransferDto,
} from '@finansii/shared';
import type { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can, canModifyAccount } from '../households/policy';
import type { Db } from '../imports/imports.repository';
import { visibleTransactionsWhere } from '../transactions/visibility';
import { detectConversions, detectTransfers, type TransferCandidate } from './domain/detect';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const LIVE = ['SUGGESTED', 'CONFIRMED'] as const;
const MAX_CANDIDATES = 20_000;

const legSelect = {
  id: true,
  accountId: true,
  type: true,
  amount: true,
  currency: true,
  transactionDate: true,
  description: true,
  account: { select: { name: true, visibility: true, ownerMemberId: true } },
} satisfies Prisma.TransactionSelect;

const linkInclude = {
  from: { select: legSelect },
  to: { select: legSelect },
} satisfies Prisma.TransferLinkInclude;
type LinkRecord = Prisma.TransferLinkGetPayload<{ include: typeof linkInclude }>;
type Leg = LinkRecord['from'];

function legDto(leg: Leg) {
  const currency = leg.currency as Currency;
  return {
    id: leg.id,
    accountId: leg.accountId,
    accountName: leg.account.name,
    transactionDate: leg.transactionDate.toISOString().slice(0, 10),
    description: leg.description,
    amount: { amount: leg.amount.toFixed(CURRENCY_EXPONENTS[currency]), currency },
  };
}

function toDto(link: LinkRecord): TransferDto {
  const fromCurrency = link.from.currency as Currency;
  const toCurrency = link.to.currency as Currency;
  const isConversion = fromCurrency !== toCurrency;
  const exponent = (currency: Currency) => CURRENCY_EXPONENTS[currency];
  return {
    id: link.id,
    isConversion,
    rate: isConversion
      ? impliedRate(
          parseDecimalToMinor(link.to.amount.toFixed(exponent(toCurrency)), toCurrency),
          toCurrency,
          -parseDecimalToMinor(link.from.amount.toFixed(exponent(fromCurrency)), fromCurrency),
          fromCurrency,
        )
      : null,
    status: link.status as 'SUGGESTED' | 'CONFIRMED',
    confidence: link.confidence,
    reason: link.reason,
    from: legDto(link.from),
    to: legDto(link.to),
  };
}

/** Marks both legs as TRANSFER so income and expense reports ignore them. */
async function applyTransferType(db: Db, householdId: string, ids: string[]): Promise<void> {
  await db.transaction.updateMany({
    where: { householdId, id: { in: ids } },
    data: { type: 'TRANSFER' },
  });
}

/**
 * Ends any live link a transaction takes part in (used when it is deleted), restoring the original types.
 * The pair is remembered as rejected so detection does not suggest it again.
 */
export async function releaseTransfersOf(
  db: Db,
  householdId: string,
  transactionId: string,
): Promise<void> {
  const links = await db.transferLink.findMany({
    where: {
      householdId,
      status: { in: [...LIVE] },
      OR: [{ fromTransactionId: transactionId }, { toTransactionId: transactionId }],
    },
  });
  for (const link of links) {
    if (link.status === 'CONFIRMED') {
      await db.transaction.updateMany({
        where: { householdId, id: link.fromTransactionId },
        data: { type: link.fromPreviousType },
      });
      await db.transaction.updateMany({
        where: { householdId, id: link.toTransactionId },
        data: { type: link.toPreviousType },
      });
    }
    await db.transferLink.updateMany({
      where: { id: link.id, householdId },
      data: { status: 'REJECTED' },
    });
  }
}

export interface DetectScope {
  householdId: string;
  memberId: string;
  role: AuthMembership['role'];
}

/**
 * Finds transfers among the transactions a member can see and may modify. Pairs that were rejected or are
 * already linked are skipped. Strong, unambiguous pairs are confirmed; the rest become suggestions.
 */
export async function detectAndStoreTransfers(
  db: Db,
  scope: DetectScope,
  createdByMemberId: string | null,
): Promise<DetectTransfersResultDto> {
  const rows = await db.transaction.findMany({
    where: {
      ...visibleTransactionsWhere(scope.householdId, scope.memberId),
      status: 'COMPLETED',
      type: { in: ['INCOME', 'EXPENSE'] },
      transferFrom: { none: { status: { in: [...LIVE] } } },
      transferTo: { none: { status: { in: [...LIVE] } } },
    },
    select: legSelect,
    orderBy: [{ transactionDate: 'desc' }, { id: 'asc' }],
    take: MAX_CANDIDATES,
  });
  const actor = { memberId: scope.memberId, role: scope.role };
  const editable = rows.filter((row) => canModifyAccount(actor, row.account));
  const byId = new Map(editable.map((row) => [row.id, row]));
  const candidates: TransferCandidate[] = editable.map((row) => ({
    id: row.id,
    accountId: row.accountId,
    amountMinor: parseDecimalToMinor(
      row.amount.toFixed(CURRENCY_EXPONENTS[row.currency as Currency]),
      row.currency as Currency,
    ),
    currency: row.currency,
    transactionDate: row.transactionDate.toISOString().slice(0, 10),
    description: row.description,
  }));

  const outcome = detectTransfers(candidates);
  // Conversions between currencies use whatever the same-currency pass did not pair.
  const paired = new Set(outcome.transfers.flatMap((found) => [found.fromId, found.toId]));
  const conversionOutcome = detectConversions(candidates.filter((c) => !paired.has(c.id)));
  const found = [
    ...outcome.transfers.map((entry) => ({ ...entry, conversion: false })),
    ...conversionOutcome.conversions.map((entry) => ({ ...entry, conversion: true })),
  ];
  const rejected = await db.transferLink.findMany({
    where: { householdId: scope.householdId, status: 'REJECTED' },
    select: { fromTransactionId: true, toTransactionId: true },
  });
  const rejectedKeys = new Set(rejected.map((r) => `${r.fromTransactionId}:${r.toTransactionId}`));

  let confirmed = 0;
  let suggested = 0;
  let conversions = 0;
  for (const entry of found) {
    if (rejectedKeys.has(`${entry.fromId}:${entry.toId}`)) continue;
    const from = byId.get(entry.fromId);
    const to = byId.get(entry.toId);
    if (!from || !to) continue;
    await db.transferLink.create({
      data: {
        householdId: scope.householdId,
        fromTransactionId: from.id,
        toTransactionId: to.id,
        status: entry.auto ? 'CONFIRMED' : 'SUGGESTED',
        confidence: entry.score,
        reason: entry.reason,
        fromPreviousType: from.type,
        toPreviousType: to.type,
        createdByMemberId,
      },
    });
    if (entry.auto) {
      await applyTransferType(db, scope.householdId, [from.id, to.id]);
      confirmed += 1;
    } else {
      suggested += 1;
      if (entry.conversion) conversions += 1;
    }
  }
  return {
    confirmed,
    suggested,
    conversions,
    ambiguous: outcome.ambiguous + conversionOutcome.ambiguous,
  };
}

export class TransfersService {
  constructor(private readonly ctx: AppContext) {}

  private audit(caller: Caller, action: string, id: string, metadata?: Prisma.InputJsonObject) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'TransferLink',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  private requireWrite(caller: Caller): void {
    if (!can(caller.membership.role, 'transactions:write')) throw new ForbiddenError();
  }

  private actor(caller: Caller) {
    return { memberId: caller.membership.memberId, role: caller.membership.role };
  }

  private visibleLeg(caller: Caller): Prisma.TransactionWhereInput {
    return visibleTransactionsWhere(caller.membership.household.id, caller.membership.memberId);
  }

  async list(caller: Caller, query: ListTransfersQuery): Promise<Paginated<TransferDto>> {
    const where: Prisma.TransferLinkWhereInput = {
      householdId: caller.membership.household.id,
      status: query.status ? query.status : { in: [...LIVE] },
      from: { is: this.visibleLeg(caller) },
      to: { is: this.visibleLeg(caller) },
    };
    const [data, total] = await Promise.all([
      this.ctx.prisma.transferLink.findMany({
        where,
        include: linkInclude,
        orderBy: [{ status: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.ctx.prisma.transferLink.count({ where }),
    ]);
    return { data: data.map(toDto), page: query.page, pageSize: query.pageSize, total };
  }

  private async loadLink(caller: Caller, id: string): Promise<LinkRecord> {
    const link = await this.ctx.prisma.transferLink.findFirst({
      where: {
        id,
        householdId: caller.membership.household.id,
        from: { is: this.visibleLeg(caller) },
        to: { is: this.visibleLeg(caller) },
      },
      include: linkInclude,
    });
    if (!link) throw new NotFoundError('Transfer not found.');
    if (
      !canModifyAccount(this.actor(caller), link.from.account) ||
      !canModifyAccount(this.actor(caller), link.to.account)
    ) {
      throw new ForbiddenError();
    }
    return link;
  }

  /** Links two transactions the user says are the same movement of money. Amounts may differ (fees, exchange). */
  async link(caller: Caller, input: LinkTransferInput): Promise<TransferDto> {
    this.requireWrite(caller);
    const { household } = caller.membership;
    if (input.fromTransactionId === input.toTransactionId) {
      throw new ValidationError([
        { path: 'toTransactionId', message: 'Choose two different transactions.' },
      ]);
    }
    const legs = await this.ctx.prisma.transaction.findMany({
      where: {
        ...this.visibleLeg(caller),
        id: { in: [input.fromTransactionId, input.toTransactionId] },
      },
      select: legSelect,
    });
    const from = legs.find((leg) => leg.id === input.fromTransactionId);
    const to = legs.find((leg) => leg.id === input.toTransactionId);
    if (!from || !to) throw new NotFoundError('Transaction not found.');
    if (
      !canModifyAccount(this.actor(caller), from.account) ||
      !canModifyAccount(this.actor(caller), to.account)
    ) {
      throw new ForbiddenError();
    }
    if (
      !from.amount.isNegative() ||
      from.amount.isZero() ||
      !to.amount.isPositive() ||
      to.amount.isZero()
    ) {
      throw new ValidationError([
        { path: 'fromTransactionId', message: 'A transfer links an outflow to an inflow.' },
      ]);
    }
    if (from.accountId === to.accountId) {
      throw new ValidationError([
        { path: 'toTransactionId', message: 'A transfer must connect two different accounts.' },
      ]);
    }
    if (from.type === 'TRANSFER' || to.type === 'TRANSFER') {
      throw new ConflictError(
        'ALREADY_LINKED',
        'One of these transactions is already part of a transfer.',
      );
    }

    const link = await this.ctx.prisma.$transaction(async (tx) => {
      const existing = await tx.transferLink.findFirst({
        where: {
          householdId: household.id,
          status: { in: [...LIVE] },
          OR: [
            { fromTransactionId: { in: [from.id, to.id] } },
            { toTransactionId: { in: [from.id, to.id] } },
          ],
        },
      });
      if (existing)
        throw new ConflictError(
          'ALREADY_LINKED',
          'One of these transactions is already part of a transfer.',
        );
      const created = await tx.transferLink.create({
        data: {
          householdId: household.id,
          fromTransactionId: from.id,
          toTransactionId: to.id,
          status: 'CONFIRMED',
          confidence: 100,
          reason: 'Linked manually',
          fromPreviousType: from.type,
          toPreviousType: to.type,
          createdByMemberId: caller.membership.memberId,
        },
        include: linkInclude,
      });
      await applyTransferType(tx, household.id, [from.id, to.id]);
      return created;
    });
    await this.audit(caller, 'transfers.linked', link.id);
    return toDto({
      ...link,
      from: { ...link.from, type: 'TRANSFER' },
      to: { ...link.to, type: 'TRANSFER' },
    });
  }

  async confirm(caller: Caller, id: string): Promise<TransferDto> {
    this.requireWrite(caller);
    const link = await this.loadLink(caller, id);
    if (link.status !== 'SUGGESTED')
      throw new ConflictError('INVALID_STATE', 'Only suggested transfers can be confirmed.');
    await this.ctx.prisma.$transaction(async (tx) => {
      await tx.transferLink.updateMany({
        where: { id, householdId: link.householdId },
        data: {
          status: 'CONFIRMED',
          fromPreviousType: link.from.type,
          toPreviousType: link.to.type,
        },
      });
      await applyTransferType(tx, link.householdId, [link.fromTransactionId, link.toTransactionId]);
    });
    await this.audit(caller, 'transfers.confirmed', id);
    return toDto(await this.loadLink(caller, id));
  }

  /** Dismisses a suggestion, or unlinks a confirmed transfer (restoring both transactions). Never suggested again. */
  async dismiss(caller: Caller, id: string): Promise<void> {
    this.requireWrite(caller);
    const link = await this.loadLink(caller, id);
    await this.ctx.prisma.$transaction(async (tx) => {
      if (link.status === 'CONFIRMED') {
        await restoreTypes(tx, link);
      }
      await tx.transferLink.updateMany({
        where: { id, householdId: link.householdId },
        data: { status: 'REJECTED' },
      });
    });
    await this.audit(
      caller,
      link.status === 'CONFIRMED' ? 'transfers.unlinked' : 'transfers.rejected',
      id,
    );
  }

  async detect(caller: Caller): Promise<DetectTransfersResultDto> {
    this.requireWrite(caller);
    const { household, memberId, role } = caller.membership;
    const result = await this.ctx.prisma.$transaction(
      (tx) => detectAndStoreTransfers(tx, { householdId: household.id, memberId, role }, memberId),
      { timeout: 60_000 },
    );
    await this.audit(caller, 'transfers.detected', household.id, { ...result });
    return result;
  }
}

async function restoreTypes(db: Db, link: LinkRecord): Promise<void> {
  const restore = (id: string, type: TransactionType) =>
    db.transaction.updateMany({ where: { id, householdId: link.householdId }, data: { type } });
  await restore(link.fromTransactionId, link.fromPreviousType);
  await restore(link.toTransactionId, link.toPreviousType);
}
