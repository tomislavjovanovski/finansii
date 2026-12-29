import { parseDecimalToMinor, type Currency } from '@finansii/shared';
import { Prisma, type PrismaClient } from '../../db';
import { visibleAccountsWhere } from '../accounts/visibility';
import { PENDING_WINDOW_DAYS } from './domain/dedupe';
import {
  fingerprintKey,
  type ExistingIndex,
  type ExistingTx,
  type NormalizedImportTx,
} from './domain/dedupe';

export type Db = PrismaClient | Prisma.TransactionClient;

const batchInclude = {
  account: { select: { id: true, name: true, currency: true } },
} satisfies Prisma.ImportBatchInclude;
export type BatchRecord = Prisma.ImportBatchGetPayload<{ include: typeof batchInclude }>;

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);
const addDays = (iso: string, days: number): Date =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000);

/**
 * Loads the part of the account's history that the duplicate rules need, for the rows of one upload.
 * Soft-deleted transactions are included on purpose (see dedupe.ts).
 */
export async function loadExistingIndex(
  db: Db,
  householdId: string,
  accountId: string,
  currency: Currency,
  txs: readonly NormalizedImportTx[],
): Promise<ExistingIndex> {
  const empty: ExistingIndex = { byReference: new Map(), byFingerprint: new Map(), candidates: [] };
  if (txs.length === 0) return empty;

  const references = [
    ...new Set(txs.map((tx) => tx.bankReference).filter((v): v is string => !!v)),
  ];
  const dates = txs.map((tx) => tx.transactionDate).sort();
  const amounts = [...new Set(txs.map((tx) => tx.amount))];

  const toExisting = (row: {
    id: string;
    bankReference: string | null;
    fingerprint: string;
    fingerprintSeq: number;
    status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
    amount: Prisma.Decimal;
    currency: string;
    transactionDate: Date;
    description: string;
    deletedAt: Date | null;
  }): ExistingTx => ({
    id: row.id,
    bankReference: row.bankReference,
    fingerprint: row.fingerprint,
    fingerprintSeq: row.fingerprintSeq,
    status: row.status,
    amountMinor: parseDecimalToMinor(row.amount.toFixed(4), row.currency as Currency),
    currency: row.currency,
    transactionDate: isoDate(row.transactionDate),
    description: row.description,
    deleted: row.deletedAt !== null,
  });

  const select = {
    id: true,
    bankReference: true,
    fingerprint: true,
    fingerprintSeq: true,
    status: true,
    amount: true,
    currency: true,
    transactionDate: true,
    description: true,
    deletedAt: true,
  } as const;

  const [byRef, candidates] = await Promise.all([
    references.length
      ? db.transaction.findMany({
          where: { householdId, accountId, bankReference: { in: references } },
          select,
        })
      : Promise.resolve([]),
    db.transaction.findMany({
      where: {
        householdId,
        accountId,
        currency,
        amount: { in: amounts.map((value) => new Prisma.Decimal(value)) },
        transactionDate: {
          gte: addDays(dates[0] as string, -PENDING_WINDOW_DAYS),
          lte: addDays(dates[dates.length - 1] as string, PENDING_WINDOW_DAYS),
        },
      },
      select,
    }),
  ]);

  const byReference = new Map<string, ExistingTx>();
  for (const row of byRef)
    if (row.bankReference) byReference.set(row.bankReference, toExisting(row));

  return { byReference, byFingerprint: new Map(), candidates: candidates.map(toExisting) };
}

/** Second step: fetch exact fingerprint matches once the file's fingerprints are known. */
export async function withFingerprints(
  db: Db,
  householdId: string,
  accountId: string,
  base: ExistingIndex,
  fingerprints: readonly string[],
): Promise<ExistingIndex> {
  if (fingerprints.length === 0) return base;
  const rows = await db.transaction.findMany({
    where: { householdId, accountId, fingerprint: { in: [...new Set(fingerprints)] } },
    select: {
      id: true,
      bankReference: true,
      fingerprint: true,
      fingerprintSeq: true,
      status: true,
      amount: true,
      currency: true,
      transactionDate: true,
      description: true,
      deletedAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });
  const byFingerprint = new Map<string, ExistingTx>();
  for (const row of rows) {
    const key = fingerprintKey(row.fingerprint, row.fingerprintSeq);
    if (byFingerprint.has(key)) continue;
    byFingerprint.set(key, {
      id: row.id,
      bankReference: row.bankReference,
      fingerprint: row.fingerprint,
      fingerprintSeq: row.fingerprintSeq,
      status: row.status,
      amountMinor: parseDecimalToMinor(row.amount.toFixed(4), row.currency as Currency),
      currency: row.currency,
      transactionDate: isoDate(row.transactionDate),
      description: row.description,
      deleted: row.deletedAt !== null,
    });
  }
  return { ...base, byFingerprint };
}

/** Tenant-scoped access to import data: every method needs the household (and the viewer for account privacy). */
export class ImportsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findAccount(householdId: string, viewerMemberId: string, accountId: string) {
    return this.prisma.bankAccount.findFirst({
      where: { id: accountId, ...visibleAccountsWhere(householdId, viewerMemberId) },
    });
  }

  findBatch(householdId: string, viewerMemberId: string, id: string, db: Db = this.prisma) {
    return db.importBatch.findFirst({
      where: {
        id,
        householdId,
        account: { is: visibleAccountsWhere(householdId, viewerMemberId) },
      },
      include: batchInclude,
    });
  }

  async listBatches(
    householdId: string,
    viewerMemberId: string,
    accountId: string | undefined,
    skip: number,
    take: number,
  ) {
    const where: Prisma.ImportBatchWhereInput = {
      householdId,
      ...(accountId ? { accountId } : {}),
      account: { is: visibleAccountsWhere(householdId, viewerMemberId) },
    };
    const [data, total] = await Promise.all([
      this.prisma.importBatch.findMany({
        where,
        include: batchInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.importBatch.count({ where }),
    ]);
    return { data, total };
  }

  /** True when this exact file content was already committed into the account (by another batch). */
  async fileWasCommitted(
    householdId: string,
    accountId: string,
    fileHash: string,
    exceptBatchId: string,
  ) {
    const count = await this.prisma.importBatch.count({
      where: {
        householdId,
        accountId,
        fileHash,
        status: 'COMMITTED',
        id: { not: exceptBatchId },
      },
    });
    return count > 0;
  }

  countUnresolvedReview(batchId: string, householdId: string) {
    return this.prisma.importRow.count({
      where: { batchId, householdId, decision: 'NEEDS_REVIEW', resolution: null },
    });
  }

  listRows(
    batchId: string,
    householdId: string,
    decision: 'NEW' | 'DUPLICATE' | 'NEEDS_REVIEW' | 'INVALID' | undefined,
    skip: number,
    take: number,
  ) {
    const where: Prisma.ImportRowWhereInput = {
      batchId,
      householdId,
      ...(decision ? { decision } : {}),
    };
    return Promise.all([
      this.prisma.importRow.findMany({ where, orderBy: { rowIndex: 'asc' }, skip, take }),
      this.prisma.importRow.count({ where }),
    ]);
  }

  findRow(batchId: string, householdId: string, rowId: string) {
    return this.prisma.importRow.findFirst({ where: { id: rowId, batchId, householdId } });
  }
}
