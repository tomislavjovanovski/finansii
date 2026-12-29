-- CreateEnum
CREATE TYPE "CategoryKind" AS ENUM ('INCOME', 'EXPENSE', 'SAVINGS');

-- CreateEnum
CREATE TYPE "CategorySource" AS ENUM ('UNCATEGORIZED', 'BANK', 'RULE', 'MANUAL');

-- CreateEnum
CREATE TYPE "RuleMatchField" AS ENUM ('DESCRIPTION', 'MERCHANT', 'COUNTERPARTY', 'REFERENCE', 'ANY');

-- CreateEnum
CREATE TYPE "RuleMatchType" AS ENUM ('CONTAINS', 'EQUALS', 'STARTS_WITH');

-- CreateEnum
CREATE TYPE "RuleDirection" AS ENUM ('ANY', 'INFLOW', 'OUTFLOW');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('SUGGESTED', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "bankCategory" VARCHAR(100),
ADD COLUMN     "categorizationRuleId" UUID,
ADD COLUMN     "categoryConfidence" SMALLINT,
ADD COLUMN     "categoryExplanation" VARCHAR(200),
ADD COLUMN     "categoryId" UUID,
ADD COLUMN     "categorySource" "CategorySource" NOT NULL DEFAULT 'UNCATEGORIZED',
ADD COLUMN     "merchantId" UUID;

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "parentId" UUID,
    "name" VARCHAR(80) NOT NULL,
    "kind" "CategoryKind" NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Merchant" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "normalizedName" VARCHAR(120) NOT NULL,
    "defaultCategoryId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantAlias" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "alias" VARCHAR(120) NOT NULL,
    "normalizedAlias" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategorizationRule" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "matchField" "RuleMatchField" NOT NULL,
    "matchType" "RuleMatchType" NOT NULL,
    "pattern" VARCHAR(200) NOT NULL,
    "normalizedPattern" VARCHAR(200) NOT NULL,
    "direction" "RuleDirection" NOT NULL DEFAULT 'ANY',
    "categoryId" UUID NOT NULL,
    "merchantId" UUID,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "confidence" SMALLINT NOT NULL DEFAULT 90,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByMemberId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CategorizationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferLink" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "fromTransactionId" UUID NOT NULL,
    "toTransactionId" UUID NOT NULL,
    "status" "TransferStatus" NOT NULL,
    "confidence" SMALLINT NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "fromPreviousType" "TransactionType" NOT NULL,
    "toPreviousType" "TransactionType" NOT NULL,
    "createdByMemberId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TransferLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Category_householdId_parentId_idx" ON "Category"("householdId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_id_householdId_key" ON "Category"("id", "householdId");

-- CreateIndex
CREATE INDEX "Merchant_householdId_idx" ON "Merchant"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "Merchant_id_householdId_key" ON "Merchant"("id", "householdId");

-- CreateIndex
CREATE INDEX "MerchantAlias_merchantId_idx" ON "MerchantAlias"("merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantAlias_householdId_normalizedAlias_key" ON "MerchantAlias"("householdId", "normalizedAlias");

-- CreateIndex
CREATE INDEX "CategorizationRule_householdId_isActive_priority_idx" ON "CategorizationRule"("householdId", "isActive", "priority");

-- CreateIndex
CREATE INDEX "TransferLink_householdId_status_idx" ON "TransferLink"("householdId", "status");

-- CreateIndex
CREATE INDEX "Transaction_householdId_categoryId_transactionDate_idx" ON "Transaction"("householdId", "categoryId", "transactionDate");

-- CreateIndex
CREATE INDEX "Transaction_householdId_merchantId_idx" ON "Transaction"("householdId", "merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_id_householdId_key" ON "Transaction"("id", "householdId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_categorizationRuleId_fkey" FOREIGN KEY ("categorizationRuleId") REFERENCES "CategorizationRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_defaultCategoryId_fkey" FOREIGN KEY ("defaultCategoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantAlias" ADD CONSTRAINT "MerchantAlias_merchantId_householdId_fkey" FOREIGN KEY ("merchantId", "householdId") REFERENCES "Merchant"("id", "householdId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategorizationRule" ADD CONSTRAINT "CategorizationRule_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategorizationRule" ADD CONSTRAINT "CategorizationRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategorizationRule" ADD CONSTRAINT "CategorizationRule_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLink" ADD CONSTRAINT "TransferLink_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLink" ADD CONSTRAINT "TransferLink_fromTransactionId_householdId_fkey" FOREIGN KEY ("fromTransactionId", "householdId") REFERENCES "Transaction"("id", "householdId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferLink" ADD CONSTRAINT "TransferLink_toTransactionId_householdId_fkey" FOREIGN KEY ("toTransactionId", "householdId") REFERENCES "Transaction"("id", "householdId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written constraints that Prisma cannot express ------------------------------------------

-- Names are unique among live siblings (a NULL parent means "top level"), ignoring case.
CREATE UNIQUE INDEX "Category_sibling_name_unique" ON "Category"(
  "householdId", COALESCE("parentId", '00000000-0000-0000-0000-000000000000'::uuid), lower("name")
) WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Merchant_normalizedName_unique" ON "Merchant"("householdId", "normalizedName")
  WHERE "deletedAt" IS NULL;

ALTER TABLE "CategorizationRule" ADD CONSTRAINT "CategorizationRule_confidence_check" CHECK ("confidence" BETWEEN 0 AND 100);
ALTER TABLE "CategorizationRule" ADD CONSTRAINT "CategorizationRule_priority_check" CHECK ("priority" >= 0);

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_categoryConfidence_check" CHECK ("categoryConfidence" IS NULL OR "categoryConfidence" BETWEEN 0 AND 100);
-- An uncategorized transaction cannot carry a category.
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_uncategorized_check" CHECK ("categorySource" <> 'UNCATEGORIZED' OR "categoryId" IS NULL);

-- A transfer links two different transactions, and each transaction is in at most one live link.
ALTER TABLE "TransferLink" ADD CONSTRAINT "TransferLink_distinct_check" CHECK ("fromTransactionId" <> "toTransactionId");
ALTER TABLE "TransferLink" ADD CONSTRAINT "TransferLink_confidence_check" CHECK ("confidence" BETWEEN 0 AND 100);
CREATE UNIQUE INDEX "TransferLink_from_live_unique" ON "TransferLink"("fromTransactionId") WHERE "status" IN ('SUGGESTED', 'CONFIRMED');
CREATE UNIQUE INDEX "TransferLink_to_live_unique" ON "TransferLink"("toTransactionId") WHERE "status" IN ('SUGGESTED', 'CONFIRMED');

-- Optional references cannot use composite foreign keys, so triggers keep them inside one household.
CREATE FUNCTION "transaction_refs_same_household"() RETURNS trigger AS $$
BEGIN
  IF NEW."categoryId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Category" WHERE "id" = NEW."categoryId" AND "householdId" = NEW."householdId"
  ) THEN
    RAISE EXCEPTION 'Transaction category belongs to another household';
  END IF;
  IF NEW."merchantId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Merchant" WHERE "id" = NEW."merchantId" AND "householdId" = NEW."householdId"
  ) THEN
    RAISE EXCEPTION 'Transaction merchant belongs to another household';
  END IF;
  IF NEW."categorizationRuleId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "CategorizationRule" WHERE "id" = NEW."categorizationRuleId" AND "householdId" = NEW."householdId"
  ) THEN
    RAISE EXCEPTION 'Transaction rule belongs to another household';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Transaction_refs_same_household"
  BEFORE INSERT OR UPDATE OF "categoryId", "merchantId", "categorizationRuleId", "householdId" ON "Transaction"
  FOR EACH ROW EXECUTE FUNCTION "transaction_refs_same_household"();

CREATE FUNCTION "category_parent_same_household"() RETURNS trigger AS $$
BEGIN
  IF NEW."parentId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Category" WHERE "id" = NEW."parentId" AND "householdId" = NEW."householdId"
  ) THEN
    RAISE EXCEPTION 'Parent category belongs to another household';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Category_parent_same_household"
  BEFORE INSERT OR UPDATE OF "parentId", "householdId" ON "Category"
  FOR EACH ROW EXECUTE FUNCTION "category_parent_same_household"();

CREATE FUNCTION "merchant_category_same_household"() RETURNS trigger AS $$
BEGIN
  IF NEW."defaultCategoryId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Category" WHERE "id" = NEW."defaultCategoryId" AND "householdId" = NEW."householdId"
  ) THEN
    RAISE EXCEPTION 'Merchant default category belongs to another household';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Merchant_category_same_household"
  BEFORE INSERT OR UPDATE OF "defaultCategoryId", "householdId" ON "Merchant"
  FOR EACH ROW EXECUTE FUNCTION "merchant_category_same_household"();

CREATE FUNCTION "rule_refs_same_household"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Category" WHERE "id" = NEW."categoryId" AND "householdId" = NEW."householdId") THEN
    RAISE EXCEPTION 'Rule category belongs to another household';
  END IF;
  IF NEW."merchantId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Merchant" WHERE "id" = NEW."merchantId" AND "householdId" = NEW."householdId"
  ) THEN
    RAISE EXCEPTION 'Rule merchant belongs to another household';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "CategorizationRule_refs_same_household"
  BEFORE INSERT OR UPDATE OF "categoryId", "merchantId", "householdId" ON "CategorizationRule"
  FOR EACH ROW EXECUTE FUNCTION "rule_refs_same_household"();

