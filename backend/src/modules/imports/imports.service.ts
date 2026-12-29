import { randomUUID } from 'node:crypto';
import {
  importMappingSchema,
  minorToDecimal,
  parseDecimalToMinor,
  type Currency,
  type ImportBatchDto,
  type ImportMapping,
  type ImportParsedRowDto,
  type ImportResolution,
  type ImportRowDto,
  type ImportRowErrorDto,
  type Paginated,
  type ParserInfoDto,
  type UploadImportQuery,
} from '@finansii/shared';
import { Prisma } from '../../db';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { loadCategorizationContext } from '../categorization/categorization.service';
import { categorize } from '../categorization/domain/engine';
import { can, canModifyAccount } from '../households/policy';
import { detectAndStoreTransfers } from '../transfers/transfers.service';
import {
  classifyRows,
  fingerprintFor,
  fingerprintKey,
  type NormalizedImportTx,
  type RowClassification,
} from './domain/dedupe';
import {
  loadExistingIndex,
  withFingerprints,
  ImportsRepository,
  type BatchRecord,
  type Db,
} from './imports.repository';
import {
  DEFAULT_PARSER_KEY,
  findUsableParser,
  listParsers,
  selectParser,
} from './parsers/registry';
import type { RawTable } from './parsers/types';
import { readUploadedFile } from './readers';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const COMMIT_TIMEOUT_MS = 120_000;
const CHUNK = 500;

// ---- parsed-row JSON ------------------------------------------------------------------------------

function toParsedJson(tx: NormalizedImportTx): Prisma.InputJsonObject {
  return {
    transactionDate: tx.transactionDate,
    bookingDate: tx.bookingDate,
    description: tx.description,
    originalDescription: tx.originalDescription,
    amount: tx.amount,
    currency: tx.currency,
    bankReference: tx.bankReference,
    externalReference: tx.externalReference,
    counterpartyName: tx.counterpartyName,
    bankCategory: tx.bankCategory,
    status: tx.status,
    balanceAfter:
      tx.balanceAfterMinor === null
        ? null
        : minorToDecimal(tx.balanceAfterMinor, tx.currency as Currency),
  };
}

function fromParsedJson(json: unknown): NormalizedImportTx {
  const value = json as Record<string, string | null>;
  const currency = value['currency'] as Currency;
  return {
    transactionDate: value['transactionDate'] as string,
    bookingDate: value['bookingDate'] ?? null,
    description: value['description'] as string,
    originalDescription: (value['originalDescription'] ?? value['description']) as string,
    amount: value['amount'] as string,
    amountMinor: parseDecimalToMinor(value['amount'] as string, currency),
    currency,
    bankReference: value['bankReference'] ?? null,
    externalReference: value['externalReference'] ?? null,
    counterpartyName: value['counterpartyName'] ?? null,
    bankCategory: value['bankCategory'] ?? null,
    status: value['status'] === 'PENDING' ? 'PENDING' : 'COMPLETED',
    balanceAfterMinor: value['balanceAfter']
      ? parseDecimalToMinor(value['balanceAfter'], currency)
      : null,
  };
}

function parsedToDto(json: unknown): ImportParsedRowDto | null {
  if (!json) return null;
  const tx = fromParsedJson(json);
  return {
    transactionDate: tx.transactionDate,
    bookingDate: tx.bookingDate,
    description: tx.description,
    amount: tx.amount,
    currency: tx.currency,
    type: tx.amountMinor < 0n ? 'EXPENSE' : 'INCOME',
    status: tx.status,
    bankReference: tx.bankReference,
    counterpartyName: tx.counterpartyName,
  };
}

// ---- analysis -------------------------------------------------------------------------------------

interface TableLike {
  headers: string[];
  rows: string[][];
  rowNumbers: number[];
}

function isUsableMapping(mapping: Partial<ImportMapping>): boolean {
  return (
    mapping.date !== undefined &&
    mapping.description !== undefined &&
    (mapping.amount !== undefined || (mapping.debit !== undefined && mapping.credit !== undefined))
  );
}

function summarize(classifications: readonly RowClassification[]) {
  const count = (decision: string) => classifications.filter((c) => c.decision === decision).length;
  return {
    rowsDetected: classifications.length,
    rowsInvalid: count('INVALID'),
    rowsValid: classifications.length - count('INVALID'),
    rowsDuplicate: count('DUPLICATE'),
    rowsNeedsReview: count('NEEDS_REVIEW'),
  };
}

export function toBatchDto(
  batch: BatchRecord,
  extras: {
    fileAlreadyImported: boolean;
    unresolvedReviewRows: number;
    suggestedMapping: Partial<ImportMapping> | null;
  },
): ImportBatchDto {
  const details = (batch.errorDetails ?? {}) as { warnings?: string[] };
  const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
  return {
    id: batch.id,
    accountId: batch.accountId,
    accountName: batch.account.name,
    currency: batch.account.currency,
    status: batch.status,
    originalFilename: batch.originalFilename,
    fileHash: batch.fileHash,
    fileSizeBytes: batch.fileSizeBytes,
    fileFormat: batch.fileFormat as 'csv' | 'xlsx',
    sheetName: batch.sheetName,
    parserKey: batch.parserKey,
    headers: batch.headers as string[],
    mapping: (batch.mapping as ImportMapping | null) ?? null,
    suggestedMapping: extras.suggestedMapping,
    rowsDetected: batch.rowsDetected,
    rowsValid: batch.rowsValid,
    rowsInvalid: batch.rowsInvalid,
    rowsDuplicate: batch.rowsDuplicate,
    rowsNeedsReview: batch.rowsNeedsReview,
    rowsImported: batch.rowsImported,
    rowsSkippedDuplicate: batch.rowsSkippedDuplicate,
    rowsSkippedByUser: batch.rowsSkippedByUser,
    rowsUpdated: batch.rowsUpdated,
    periodFrom: iso(batch.periodFrom),
    periodTo: iso(batch.periodTo),
    fileAlreadyImported: extras.fileAlreadyImported,
    unresolvedReviewRows: extras.unresolvedReviewRows,
    warnings: details.warnings ?? [],
    createdAt: batch.createdAt.toISOString(),
    committedAt: batch.committedAt?.toISOString() ?? null,
  };
}

const RESOLUTIONS_BY_REASON: Record<string, ImportResolution[]> = {
  REFERENCE_CONFLICT: ['IMPORT_AS_NEW', 'SKIP'],
  POSSIBLE_DUPLICATE: ['IMPORT_AS_NEW', 'SKIP'],
  PENDING_COMPLETION: ['UPDATE_EXISTING', 'IMPORT_AS_NEW', 'SKIP'],
};

export class ImportsService {
  private readonly repo: ImportsRepository;

  constructor(private readonly ctx: AppContext) {
    this.repo = new ImportsRepository(ctx.prisma);
  }

  formats(): ParserInfoDto[] {
    return listParsers();
  }

  private audit(caller: Caller, action: string, id: string, metadata?: Prisma.InputJsonObject) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'ImportBatch',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  private async loadBatch(caller: Caller, id: string): Promise<BatchRecord> {
    const { household, memberId } = caller.membership;
    const batch = await this.repo.findBatch(household.id, memberId, id);
    if (!batch) throw new NotFoundError('Import not found.');
    return batch;
  }

  private async authorizeWrite(caller: Caller, batch: BatchRecord): Promise<void> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'imports:manage')) throw new ForbiddenError();
    const account = await this.repo.findAccount(household.id, memberId, batch.accountId);
    if (!account || !canModifyAccount({ memberId, role }, account)) throw new ForbiddenError();
  }

  private async toDto(batch: BatchRecord): Promise<ImportBatchDto> {
    const householdId = batch.householdId;
    const [fileAlreadyImported, unresolved] = await Promise.all([
      this.repo.fileWasCommitted(householdId, batch.accountId, batch.fileHash, batch.id),
      this.repo.countUnresolvedReview(batch.id, householdId),
    ]);
    const suggested =
      batch.status === 'PREVIEW' && !batch.mapping
        ? (findUsableParser(batch.parserKey)?.suggestMapping({
            headers: batch.headers as string[],
          } as RawTable) ?? null)
        : null;
    return toBatchDto(batch, {
      fileAlreadyImported,
      unresolvedReviewRows: unresolved,
      suggestedMapping: suggested,
    });
  }

  /** Parse every row with the mapping, then decide NEW / DUPLICATE / NEEDS_REVIEW against the account's history. */
  private async analyse(
    db: Db,
    householdId: string,
    account: { id: string; currency: string },
    table: TableLike,
    mapping: ImportMapping,
  ) {
    const parser = findUsableParser(DEFAULT_PARSER_KEY);
    if (!parser) throw new ConflictError('NO_PARSER', 'No usable parser is available.');
    const currency = account.currency as Currency;
    const parsed = parser.parseRows(
      {
        ...table,
        format: 'csv',
        headerRowNumber: 1,
        sheetName: null,
        sheetNames: [],
        delimiter: null,
        encoding: null,
        warnings: [],
        layoutKey: null,
        statementCurrency: null,
      },
      { accountCurrency: currency, mapping },
    );
    const txs = parsed.map((p) => p.tx).filter((tx): tx is NormalizedImportTx => tx !== null);
    const base = await loadExistingIndex(db, householdId, account.id, currency, txs);
    const index = await withFingerprints(
      db,
      householdId,
      account.id,
      base,
      txs.map((tx) => fingerprintFor(account.id, tx)),
    );
    const classifications = classifyRows(
      account.id,
      parsed.map((p, i) => ({ rowIndex: table.rowNumbers[i] as number, tx: p.tx })),
      index,
    );
    return { parsed, classifications };
  }

  private rowCreates(
    batchId: string,
    householdId: string,
    table: TableLike,
    analysis: Awaited<ReturnType<ImportsService['analyse']>> | null,
  ): Prisma.ImportRowCreateManyInput[] {
    return table.rows.map((raw, i) => {
      const rowIndex = table.rowNumbers[i] as number;
      const parsed = analysis?.parsed[i];
      const cls = analysis?.classifications[i];
      const errors = parsed?.errors ?? [];
      return {
        batchId,
        householdId,
        rowIndex,
        raw,
        parsed: parsed?.tx ? toParsedJson(parsed.tx) : Prisma.DbNull,
        fingerprint: cls?.fingerprint ?? null,
        fingerprintSeq: cls?.fingerprintSeq ?? null,
        bankReference: parsed?.tx?.bankReference ?? null,
        decision: cls?.decision ?? 'INVALID',
        reviewReason: cls?.reviewReason ?? null,
        matchedTransactionId: cls?.matchedTransactionId ?? null,
        errors: errors.length > 0 ? (errors as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
      };
    });
  }

  private async insertRows(db: Db, rows: Prisma.ImportRowCreateManyInput[]): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      await db.importRow.createMany({ data: rows.slice(i, i + CHUNK) });
    }
  }

  private batchStats(
    analysis: Awaited<ReturnType<ImportsService['analyse']>> | null,
    rowCount: number,
  ) {
    if (!analysis) {
      return {
        rowsDetected: rowCount,
        rowsValid: 0,
        rowsInvalid: 0,
        rowsDuplicate: 0,
        rowsNeedsReview: 0,
        periodFrom: null,
        periodTo: null,
      };
    }
    const dates = analysis.parsed
      .map((p) => p.tx?.transactionDate)
      .filter((d): d is string => !!d)
      .sort();
    const toDate = (iso: string | undefined) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
    return {
      ...summarize(analysis.classifications),
      periodFrom: toDate(dates[0]),
      periodTo: toDate(dates[dates.length - 1]),
    };
  }

  // ---- workflow -----------------------------------------------------------------------------------

  async upload(caller: Caller, query: UploadImportQuery, body: unknown): Promise<ImportBatchDto> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'imports:manage')) throw new ForbiddenError();
    if (!Buffer.isBuffer(body)) {
      throw new AppError(
        415,
        'UNSUPPORTED_CONTENT_TYPE',
        'Unsupported content type',
        'Send the file as the request body with Content-Type: application/octet-stream.',
      );
    }
    const account = await this.repo.findAccount(household.id, memberId, query.accountId);
    if (!account) throw new NotFoundError('Account not found.');
    if (!canModifyAccount({ memberId, role }, account)) throw new ForbiddenError();
    if (account.isArchived) {
      throw new ConflictError(
        'ACCOUNT_INACTIVE',
        'This account is inactive. Reactivate it before importing.',
      );
    }

    const { table, fileHash, displayName } = await readUploadedFile({
      buffer: body,
      filename: query.filename,
      sheet: query.sheet,
      headerRow: query.headerRow,
      limits: this.ctx.config.imports,
    });

    if (table.statementCurrency && table.statementCurrency !== account.currency) {
      throw new ConflictError(
        'CURRENCY_MISMATCH',
        `This statement is for a ${table.statementCurrency} account, but the selected account is in ${account.currency}.`,
      );
    }

    const parser = selectParser(table);
    const suggested = parser.suggestMapping(table);
    const mapping = isUsableMapping(suggested) ? importMappingSchema.parse(suggested) : null;

    const analysis = mapping
      ? await this.analyse(this.ctx.prisma, household.id, account, table, mapping)
      : null;
    const stats = this.batchStats(analysis, table.rows.length);

    const batch = await this.ctx.prisma.$transaction(async (tx) => {
      const created = await tx.importBatch.create({
        data: {
          householdId: household.id,
          accountId: account.id,
          createdByMemberId: memberId,
          originalFilename: displayName,
          fileHash,
          fileSizeBytes: body.length,
          fileFormat: table.format,
          sheetName: table.sheetName,
          parserKey: parser.key,
          headers: table.headers,
          mapping: mapping ? (mapping as unknown as Prisma.InputJsonObject) : Prisma.DbNull,
          errorDetails: table.warnings.length ? { warnings: table.warnings } : Prisma.DbNull,
          ...stats,
        },
        include: { account: { select: { id: true, name: true, currency: true } } },
      });
      await this.insertRows(tx, this.rowCreates(created.id, household.id, table, analysis));
      return created;
    });

    await this.audit(caller, 'imports.uploaded', batch.id, {
      rows: table.rows.length,
      format: table.format,
    });
    return this.toDto(batch);
  }

  async get(caller: Caller, id: string): Promise<ImportBatchDto> {
    return this.toDto(await this.loadBatch(caller, id));
  }

  async list(
    caller: Caller,
    query: { accountId?: string | undefined; page: number; pageSize: number },
  ) {
    const { household, memberId } = caller.membership;
    const { data, total } = await this.repo.listBatches(
      household.id,
      memberId,
      query.accountId,
      (query.page - 1) * query.pageSize,
      query.pageSize,
    );
    const dtos = await Promise.all(data.map((batch) => this.toDto(batch)));
    return {
      data: dtos,
      page: query.page,
      pageSize: query.pageSize,
      total,
    } satisfies Paginated<ImportBatchDto>;
  }

  async rows(
    caller: Caller,
    id: string,
    query: {
      decision?: 'NEW' | 'DUPLICATE' | 'NEEDS_REVIEW' | 'INVALID' | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<Paginated<ImportRowDto>> {
    const batch = await this.loadBatch(caller, id);
    const [rows, total] = await this.repo.listRows(
      batch.id,
      batch.householdId,
      query.decision,
      (query.page - 1) * query.pageSize,
      query.pageSize,
    );
    const data = rows.map((row): ImportRowDto => ({
      id: row.id,
      rowIndex: row.rowIndex,
      decision: row.decision,
      reviewReason: row.reviewReason,
      resolution: row.resolution,
      outcome: row.outcome,
      parsed: parsedToDto(row.parsed),
      errors: (row.errors as ImportRowErrorDto[] | null) ?? [],
      matchedTransactionId: row.matchedTransactionId,
      raw: row.raw as string[],
    }));
    return { data, page: query.page, pageSize: query.pageSize, total };
  }

  async setMapping(caller: Caller, id: string, input: ImportMapping): Promise<ImportBatchDto> {
    const batch = await this.loadBatch(caller, id);
    await this.authorizeWrite(caller, batch);
    if (batch.status !== 'PREVIEW')
      throw new ConflictError('IMPORT_NOT_EDITABLE', 'This import can no longer be changed.');

    const headers = batch.headers as string[];
    const fields = [
      'date',
      'description',
      'amount',
      'debit',
      'credit',
      'currency',
      'bookingDate',
      'reference',
      'externalReference',
      'counterparty',
      'bankCategory',
      'status',
      'balance',
    ] as const;
    const errors = fields.flatMap((field) => {
      const index = input[field];
      return index !== undefined && index >= headers.length
        ? [{ path: field, message: `The file has only ${headers.length} columns.` }]
        : [];
    });
    if (errors.length) throw new ValidationError(errors);

    const stored = await this.ctx.prisma.importRow.findMany({
      where: { batchId: batch.id, householdId: batch.householdId },
      orderBy: { rowIndex: 'asc' },
      select: { rowIndex: true, raw: true },
    });
    const table: TableLike = {
      headers,
      rows: stored.map((row) => row.raw as string[]),
      rowNumbers: stored.map((row) => row.rowIndex),
    };
    const account = batch.account;
    const analysis = await this.analyse(this.ctx.prisma, batch.householdId, account, table, input);
    const stats = this.batchStats(analysis, table.rows.length);

    await this.ctx.prisma.$transaction(async (tx) => {
      // Re-mapping recomputes interpretation only: the source cells are carried over unchanged.
      await tx.importRow.deleteMany({
        where: { batchId: batch.id, householdId: batch.householdId },
      });
      await this.insertRows(tx, this.rowCreates(batch.id, batch.householdId, table, analysis));
      await tx.importBatch.updateMany({
        where: { id: batch.id, householdId: batch.householdId, status: 'PREVIEW' },
        data: { mapping: input, ...stats },
      });
    });
    return this.get(caller, id);
  }

  async resolveRow(
    caller: Caller,
    id: string,
    rowId: string,
    resolution: ImportResolution,
  ): Promise<ImportRowDto> {
    const batch = await this.loadBatch(caller, id);
    await this.authorizeWrite(caller, batch);
    if (batch.status !== 'PREVIEW')
      throw new ConflictError('IMPORT_NOT_EDITABLE', 'This import can no longer be changed.');
    const row = await this.repo.findRow(batch.id, batch.householdId, rowId);
    if (!row) throw new NotFoundError('Row not found.');
    if (row.decision !== 'NEEDS_REVIEW' || !row.reviewReason) {
      throw new ConflictError(
        'ROW_NOT_REVIEWABLE',
        'Only rows flagged for review can be resolved.',
      );
    }
    if (!RESOLUTIONS_BY_REASON[row.reviewReason]?.includes(resolution)) {
      throw new ValidationError([
        { path: 'resolution', message: `"${resolution}" is not available for this kind of match.` },
      ]);
    }
    await this.ctx.prisma.importRow.updateMany({
      where: { id: row.id, batchId: batch.id, householdId: batch.householdId },
      data: { resolution },
    });
    const updated = await this.repo.findRow(batch.id, batch.householdId, rowId);
    return {
      id: row.id,
      rowIndex: row.rowIndex,
      decision: row.decision,
      reviewReason: row.reviewReason,
      resolution: updated?.resolution ?? null,
      outcome: row.outcome,
      parsed: parsedToDto(row.parsed),
      errors: (row.errors as ImportRowErrorDto[] | null) ?? [],
      matchedTransactionId: row.matchedTransactionId,
      raw: row.raw as string[],
    };
  }

  async cancel(caller: Caller, id: string): Promise<void> {
    const batch = await this.loadBatch(caller, id);
    await this.authorizeWrite(caller, batch);
    if (batch.status !== 'PREVIEW') {
      throw new ConflictError(
        'IMPORT_NOT_CANCELLABLE',
        'Only an import that has not been confirmed can be cancelled.',
      );
    }
    await this.ctx.prisma.importBatch.updateMany({
      where: { id: batch.id, householdId: batch.householdId, status: 'PREVIEW' },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    await this.audit(caller, 'imports.cancelled', batch.id);
  }

  async commit(
    caller: Caller,
    id: string,
    input: { confirmReimport: boolean },
  ): Promise<ImportBatchDto> {
    const { household } = caller.membership;
    const batch = await this.loadBatch(caller, id);
    await this.authorizeWrite(caller, batch);

    if (batch.status === 'COMMITTED') return this.toDto(batch); // idempotent
    if (batch.status !== 'PREVIEW') {
      throw new ConflictError(
        'IMPORT_NOT_COMMITTABLE',
        'This import was cancelled or failed and cannot be confirmed.',
      );
    }
    if (!batch.mapping)
      throw new ConflictError(
        'MAPPING_REQUIRED',
        'Choose which columns hold the date, description and amount first.',
      );
    const account = await this.repo.findAccount(
      household.id,
      caller.membership.memberId,
      batch.accountId,
    );
    if (!account) throw new NotFoundError('Account not found.');
    if (account.isArchived)
      throw new ConflictError(
        'ACCOUNT_INACTIVE',
        'This account is inactive. Reactivate it before importing.',
      );

    const unresolved = await this.repo.countUnresolvedReview(batch.id, household.id);
    if (unresolved > 0) {
      throw new ConflictError(
        'REVIEW_REQUIRED',
        `${unresolved} row(s) still need a decision (import, skip or update).`,
      );
    }
    if (
      !input.confirmReimport &&
      (await this.repo.fileWasCommitted(household.id, batch.accountId, batch.fileHash, batch.id))
    ) {
      throw new ConflictError(
        'FILE_ALREADY_IMPORTED',
        'This exact file was already imported into this account. Confirm to process it again; rows already present are skipped as duplicates.',
      );
    }

    const outcome = await this.ctx.prisma.$transaction(
      async (tx) => {
        // Serialize all imports into one account: concurrent commits cannot interleave, and the second one
        // re-evaluates duplicates against what the first one wrote. Unique indexes remain the last defence.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import-account:${account.id}`}))`;
        const claim = await tx.importBatch.updateMany({
          where: { id: batch.id, householdId: household.id, status: 'PREVIEW' },
          data: { status: 'COMMITTED', committedAt: new Date() },
        });
        if (claim.count === 0) return false;
        await this.commitRows(tx, household.id, batch, account);
        return true;
      },
      { timeout: COMMIT_TIMEOUT_MS, maxWait: 15_000 },
    );

    if (outcome) {
      // Best effort: the import is already committed, so a failure here must not fail it.
      try {
        await this.ctx.prisma.$transaction(
          (tx) =>
            detectAndStoreTransfers(
              tx,
              {
                householdId: household.id,
                memberId: caller.membership.memberId,
                role: caller.membership.role,
              },
              caller.membership.memberId,
            ),
          { timeout: 60_000 },
        );
      } catch (error) {
        this.ctx.logger.error({ err: error }, 'transfer detection after import failed');
      }
    }

    const fresh = await this.loadBatch(caller, id);
    if (outcome) {
      await this.audit(caller, 'imports.committed', batch.id, {
        imported: fresh.rowsImported,
        skippedDuplicate: fresh.rowsSkippedDuplicate,
        skippedByUser: fresh.rowsSkippedByUser,
        updated: fresh.rowsUpdated,
        invalid: fresh.rowsInvalid,
      });
    }
    return this.toDto(fresh);
  }

  private async commitRows(
    tx: Prisma.TransactionClient,
    householdId: string,
    batch: BatchRecord,
    account: { id: string; currency: string },
  ): Promise<void> {
    const currency = account.currency as Currency;
    const categorizationContext = await loadCategorizationContext(tx, householdId);
    const categoryFields = (tx0: NormalizedImportTx) => {
      const result = categorize(
        {
          description: tx0.description,
          counterpartyName: tx0.counterpartyName,
          bankReference: tx0.bankReference,
          externalReference: tx0.externalReference,
          bankCategory: tx0.bankCategory,
          outflow: tx0.amountMinor < 0n,
        },
        categorizationContext,
      );
      return {
        categoryId: result.categoryId,
        merchantId: result.merchantId,
        categorySource: result.source,
        categorizationRuleId: result.ruleId,
        categoryConfidence: result.confidence,
        categoryExplanation: result.explanation,
      };
    };
    const rows = await tx.importRow.findMany({
      where: { batchId: batch.id, householdId },
      orderBy: { rowIndex: 'asc' },
    });
    const valid = rows.filter((row) => row.parsed !== null);
    const txs = valid.map((row) => fromParsedJson(row.parsed));

    // Fresh look at the account's history, inside the lock.
    const base = await loadExistingIndex(tx, householdId, account.id, currency, txs);
    const index = await withFingerprints(
      tx,
      householdId,
      account.id,
      base,
      txs.map((t) => fingerprintFor(account.id, t)),
    );
    const fresh = new Map(
      classifyRows(
        account.id,
        valid.map((row, i) => ({ rowIndex: row.rowIndex, tx: txs[i] ?? null })),
        index,
      ).map((c) => [c.rowIndex, c]),
    );
    const parsedByRow = new Map(
      valid.map((row, i) => [row.rowIndex, txs[i] as NormalizedImportTx]),
    );

    type Outcome =
      'IMPORTED' | 'SKIPPED_DUPLICATE' | 'SKIPPED_BY_USER' | 'UPDATED_EXISTING' | 'INVALID';
    const outcomes = new Map<string, { outcome: Outcome; transactionId: string | null }>();
    const inserts: { rowId: string; data: Prisma.TransactionCreateManyInput }[] = [];
    const usedKeys = new Set<string>();
    const updates: { rowId: string; transactionId: string; bookingDate: string | null }[] = [];

    for (const row of rows) {
      const tx0 = parsedByRow.get(row.rowIndex);
      if (!tx0) {
        outcomes.set(row.id, { outcome: 'INVALID', transactionId: null });
        continue;
      }
      let action: 'insert' | 'forcedInsert' | 'update' | 'skipDuplicate' | 'skipUser';
      if (row.decision === 'DUPLICATE') action = 'skipDuplicate';
      else if (row.decision === 'NEEDS_REVIEW') {
        if (row.resolution === 'SKIP') action = 'skipUser';
        else if (row.resolution === 'UPDATE_EXISTING') action = 'update';
        else action = 'forcedInsert';
      } else {
        action = fresh.get(row.rowIndex)?.decision === 'DUPLICATE' ? 'skipDuplicate' : 'insert';
      }

      if (action === 'skipDuplicate')
        outcomes.set(row.id, { outcome: 'SKIPPED_DUPLICATE', transactionId: null });
      else if (action === 'skipUser')
        outcomes.set(row.id, { outcome: 'SKIPPED_BY_USER', transactionId: null });
      else if (action === 'update' && row.matchedTransactionId) {
        updates.push({
          rowId: row.id,
          transactionId: row.matchedTransactionId,
          bookingDate: tx0.bookingDate,
        });
      } else {
        const classification = fresh.get(row.rowIndex);
        const fingerprint =
          classification?.fingerprint ?? row.fingerprint ?? fingerprintFor(account.id, tx0);
        let seq = classification?.fingerprintSeq ?? row.fingerprintSeq ?? 1;
        while (
          usedKeys.has(fingerprintKey(fingerprint, seq)) ||
          index.byFingerprint.has(fingerprintKey(fingerprint, seq))
        ) {
          seq += 1;
        }
        usedKeys.add(fingerprintKey(fingerprint, seq));
        // A forced import of a reference conflict keeps the bank reference as a plain external reference,
        // because the reference itself is unique per account.
        const keepReference = row.reviewReason !== 'REFERENCE_CONFLICT';
        const id = randomUUID();
        inserts.push({
          rowId: row.id,
          data: {
            id,
            householdId,
            accountId: account.id,
            importBatchId: batch.id,
            type: tx0.amountMinor < 0n ? 'EXPENSE' : 'INCOME',
            status: tx0.status,
            direction: tx0.amountMinor < 0n ? 'OUTFLOW' : 'INFLOW',
            amount: new Prisma.Decimal(tx0.amount),
            currency,
            transactionDate: new Date(`${tx0.transactionDate}T00:00:00Z`),
            bookingDate: tx0.bookingDate ? new Date(`${tx0.bookingDate}T00:00:00Z`) : null,
            description: tx0.description,
            originalDescription: tx0.originalDescription,
            counterpartyName: tx0.counterpartyName,
            bankCategory: tx0.bankCategory,
            ...categoryFields(tx0),
            bankReference: keepReference ? tx0.bankReference : null,
            externalReference: keepReference
              ? tx0.externalReference
              : (tx0.bankReference ?? tx0.externalReference),
            balanceAfter:
              tx0.balanceAfterMinor === null
                ? null
                : new Prisma.Decimal(minorToDecimal(tx0.balanceAfterMinor, currency)),
            fingerprint,
            fingerprintSeq: seq,
            source: 'IMPORT',
          },
        });
      }
    }

    // Inserts in chunks. skipDuplicates relies on the unique indexes, so a transaction that appeared
    // concurrently is skipped rather than duplicated.
    for (let i = 0; i < inserts.length; i += CHUNK) {
      const chunk = inserts.slice(i, i + CHUNK);
      const result = await tx.transaction.createMany({
        data: chunk.map((c) => c.data),
        skipDuplicates: true,
      });
      const insertedIds =
        result.count === chunk.length
          ? new Set(chunk.map((c) => c.data.id as string))
          : new Set(
              (
                await tx.transaction.findMany({
                  where: { id: { in: chunk.map((c) => c.data.id as string) }, householdId },
                  select: { id: true },
                })
              ).map((t) => t.id),
            );
      for (const item of chunk) {
        const id = item.data.id as string;
        outcomes.set(
          item.rowId,
          insertedIds.has(id)
            ? { outcome: 'IMPORTED', transactionId: id }
            : { outcome: 'SKIPPED_DUPLICATE', transactionId: null },
        );
      }
    }

    // Pending transactions that completed: update status/booking date; the original description and
    // amounts stay as they were and the source row remains in ImportRow.raw.
    for (const update of updates) {
      const result = await tx.transaction.updateMany({
        where: {
          id: update.transactionId,
          householdId,
          accountId: account.id,
          status: 'PENDING',
          deletedAt: null,
        },
        data: {
          status: 'COMPLETED',
          ...(update.bookingDate
            ? { bookingDate: new Date(`${update.bookingDate}T00:00:00Z`) }
            : {}),
        },
      });
      outcomes.set(
        update.rowId,
        result.count > 0
          ? { outcome: 'UPDATED_EXISTING', transactionId: update.transactionId }
          : { outcome: 'SKIPPED_DUPLICATE', transactionId: null },
      );
    }

    // Record outcomes (bulk).
    const entries = [...outcomes.entries()];
    for (let i = 0; i < entries.length; i += 1000) {
      const part = entries.slice(i, i + 1000);
      const ids = part.map(([id]) => id);
      const results = part.map(([, value]) => value.outcome);
      const transactionIds = part.map(([, value]) => value.transactionId);
      await tx.$executeRaw`
        UPDATE "ImportRow" AS r
        SET "outcome" = v."outcome"::"ImportRowOutcome", "transactionId" = v."transactionId"
        FROM (
          SELECT unnest(${ids}::uuid[]) AS "id", unnest(${results}::text[]) AS "outcome", unnest(${transactionIds}::uuid[]) AS "transactionId"
        ) AS v
        WHERE r."id" = v."id"`;
    }

    const count = (wanted: Outcome) =>
      [...outcomes.values()].filter((v) => v.outcome === wanted).length;
    await tx.importBatch.update({
      where: { id: batch.id },
      data: {
        rowsImported: count('IMPORTED'),
        rowsSkippedDuplicate: count('SKIPPED_DUPLICATE'),
        rowsSkippedByUser: count('SKIPPED_BY_USER'),
        rowsUpdated: count('UPDATED_EXISTING'),
      },
    });
  }
}
