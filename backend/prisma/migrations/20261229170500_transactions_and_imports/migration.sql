-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER', 'REFUND', 'REVERSAL');

-- CreateEnum
CREATE TYPE "TransactionStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransactionDirection" AS ENUM ('INFLOW', 'OUTFLOW');

-- CreateEnum
CREATE TYPE "TransactionSource" AS ENUM ('MANUAL', 'IMPORT');

-- CreateEnum
CREATE TYPE "ImportBatchStatus" AS ENUM ('PREVIEW', 'COMMITTED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowDecision" AS ENUM ('NEW', 'DUPLICATE', 'NEEDS_REVIEW', 'INVALID');

-- CreateEnum
CREATE TYPE "ImportReviewReason" AS ENUM ('REFERENCE_CONFLICT', 'POSSIBLE_DUPLICATE', 'PENDING_COMPLETION');

-- CreateEnum
CREATE TYPE "ImportResolution" AS ENUM ('IMPORT_AS_NEW', 'SKIP', 'UPDATE_EXISTING');

-- CreateEnum
CREATE TYPE "ImportRowOutcome" AS ENUM ('IMPORTED', 'SKIPPED_DUPLICATE', 'SKIPPED_BY_USER', 'UPDATED_EXISTING', 'INVALID');

-- CreateTable
CREATE TABLE "Transaction" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "importBatchId" UUID,
    "type" "TransactionType" NOT NULL,
    "status" "TransactionStatus" NOT NULL DEFAULT 'COMPLETED',
    "direction" "TransactionDirection" NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "transactionDate" DATE NOT NULL,
    "bookingDate" DATE,
    "description" VARCHAR(500) NOT NULL,
    "originalDescription" VARCHAR(1000) NOT NULL,
    "counterpartyName" VARCHAR(200),
    "bankReference" VARCHAR(120),
    "externalReference" VARCHAR(200),
    "balanceAfter" DECIMAL(19,4),
    "fingerprint" CHAR(64) NOT NULL,
    "fingerprintSeq" INTEGER NOT NULL DEFAULT 1,
    "source" "TransactionSource" NOT NULL,
    "notes" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "createdByMemberId" UUID,
    "status" "ImportBatchStatus" NOT NULL DEFAULT 'PREVIEW',
    "originalFilename" VARCHAR(200) NOT NULL,
    "fileHash" CHAR(64) NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "fileFormat" VARCHAR(10) NOT NULL,
    "sheetName" VARCHAR(100),
    "parserKey" VARCHAR(40) NOT NULL,
    "headers" JSONB NOT NULL,
    "mapping" JSONB,
    "rowsDetected" INTEGER NOT NULL DEFAULT 0,
    "rowsValid" INTEGER NOT NULL DEFAULT 0,
    "rowsInvalid" INTEGER NOT NULL DEFAULT 0,
    "rowsDuplicate" INTEGER NOT NULL DEFAULT 0,
    "rowsNeedsReview" INTEGER NOT NULL DEFAULT 0,
    "rowsImported" INTEGER NOT NULL DEFAULT 0,
    "rowsSkippedDuplicate" INTEGER NOT NULL DEFAULT 0,
    "rowsSkippedByUser" INTEGER NOT NULL DEFAULT 0,
    "rowsUpdated" INTEGER NOT NULL DEFAULT 0,
    "periodFrom" DATE,
    "periodTo" DATE,
    "errorDetails" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "committedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "parsed" JSONB,
    "fingerprint" CHAR(64),
    "fingerprintSeq" INTEGER,
    "bankReference" VARCHAR(120),
    "decision" "ImportRowDecision" NOT NULL,
    "reviewReason" "ImportReviewReason",
    "matchedTransactionId" UUID,
    "resolution" "ImportResolution",
    "outcome" "ImportRowOutcome",
    "errors" JSONB,
    "transactionId" UUID,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Transaction_householdId_transactionDate_id_idx" ON "Transaction"("householdId", "transactionDate" DESC, "id");

-- CreateIndex
CREATE INDEX "Transaction_accountId_transactionDate_idx" ON "Transaction"("accountId", "transactionDate" DESC);

-- CreateIndex
CREATE INDEX "Transaction_accountId_amount_transactionDate_idx" ON "Transaction"("accountId", "amount", "transactionDate");

-- CreateIndex
CREATE INDEX "Transaction_importBatchId_idx" ON "Transaction"("importBatchId");

-- CreateIndex
CREATE INDEX "ImportBatch_householdId_createdAt_idx" ON "ImportBatch"("householdId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ImportBatch_accountId_fileHash_idx" ON "ImportBatch"("accountId", "fileHash");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_id_householdId_key" ON "ImportBatch"("id", "householdId");

-- CreateIndex
CREATE INDEX "ImportRow_batchId_decision_idx" ON "ImportRow"("batchId", "decision");

-- CreateIndex
CREATE INDEX "ImportRow_householdId_idx" ON "ImportRow"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_batchId_rowIndex_key" ON "ImportRow"("batchId", "rowIndex");

-- CreateIndex
CREATE UNIQUE INDEX "BankAccount_id_householdId_key" ON "BankAccount"("id", "householdId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountId_householdId_fkey" FOREIGN KEY ("accountId", "householdId") REFERENCES "BankAccount"("id", "householdId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_accountId_householdId_fkey" FOREIGN KEY ("accountId", "householdId") REFERENCES "BankAccount"("id", "householdId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_batchId_householdId_fkey" FOREIGN KEY ("batchId", "householdId") REFERENCES "ImportBatch"("id", "householdId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written constraints that Prisma cannot express ------------------------------------------

-- Money integrity: signed non-zero amount whose sign agrees with direction and type.
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_amount_nonzero_check" CHECK ("amount" <> 0);
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_direction_sign_check" CHECK (
  ("direction" = 'INFLOW' AND "amount" > 0) OR ("direction" = 'OUTFLOW' AND "amount" < 0)
);
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_type_sign_check" CHECK (
  ("type" = 'INCOME' AND "amount" > 0)
  OR ("type" = 'EXPENSE' AND "amount" < 0)
  OR ("type" = 'REFUND' AND "amount" > 0)
  OR "type" IN ('TRANSFER', 'REVERSAL')
);
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_fingerprint_check" CHECK ("fingerprint" ~ '^[0-9a-f]{64}$');
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_fingerprintSeq_check" CHECK ("fingerprintSeq" >= 1);

-- Duplicate protection, enforced by the database even under concurrent imports.
-- 1) A bank-supplied reference identifies at most one transaction per account (soft-deleted rows keep their
--    place, so re-importing a deleted transaction is recognised instead of silently resurrecting it).
CREATE UNIQUE INDEX "Transaction_account_bankReference_unique" ON "Transaction"("accountId", "bankReference")
  WHERE "bankReference" IS NOT NULL;
-- 2) Without a reference, an imported (fingerprint, occurrence) pair is unique per account. Identical rows in one
--    file get increasing fingerprintSeq values, so legitimate same-day identical purchases are kept.
CREATE UNIQUE INDEX "Transaction_account_fingerprint_unique" ON "Transaction"("accountId", "fingerprint", "fingerprintSeq")
  WHERE "source" = 'IMPORT' AND "bankReference" IS NULL;

-- An uploaded file is recorded once per batch; committed files can be recognised by hash.
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_fileHash_check" CHECK ("fileHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_counts_check" CHECK (
  "rowsDetected" >= 0 AND "rowsValid" >= 0 AND "rowsInvalid" >= 0 AND "rowsDuplicate" >= 0
  AND "rowsNeedsReview" >= 0 AND "rowsImported" >= 0 AND "rowsSkippedDuplicate" >= 0
  AND "rowsSkippedByUser" >= 0 AND "rowsUpdated" >= 0
);

