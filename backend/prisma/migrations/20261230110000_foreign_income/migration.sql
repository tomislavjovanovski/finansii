-- CreateTable
CREATE TABLE "ForeignIncomeSource" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "ownerMemberId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "dayOfMonth" SMALLINT NOT NULL,
    "startMonth" DATE NOT NULL,
    "endMonth" DATE,
    "visibility" "AccountVisibility" NOT NULL DEFAULT 'SHARED',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ForeignIncomeSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ForeignIncomeMonth" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ForeignIncomeMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ForeignConversion" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "foreignAmount" DECIMAL(19,4) NOT NULL,
    "createdByMemberId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ForeignConversion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ForeignIncomeSource_householdId_ownerMemberId_idx" ON "ForeignIncomeSource"("householdId", "ownerMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "ForeignIncomeSource_id_householdId_key" ON "ForeignIncomeSource"("id", "householdId");

-- CreateIndex
CREATE UNIQUE INDEX "ForeignIncomeMonth_sourceId_month_key" ON "ForeignIncomeMonth"("sourceId", "month");

-- CreateIndex
CREATE INDEX "ForeignConversion_householdId_sourceId_idx" ON "ForeignConversion"("householdId", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "ForeignConversion_transactionId_key" ON "ForeignConversion"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "ForeignConversion_transactionId_householdId_key" ON "ForeignConversion"("transactionId", "householdId");

-- AddForeignKey
ALTER TABLE "ForeignIncomeSource" ADD CONSTRAINT "ForeignIncomeSource_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignIncomeSource" ADD CONSTRAINT "ForeignIncomeSource_ownerMemberId_householdId_fkey" FOREIGN KEY ("ownerMemberId", "householdId") REFERENCES "HouseholdMember"("id", "householdId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignIncomeMonth" ADD CONSTRAINT "ForeignIncomeMonth_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignIncomeMonth" ADD CONSTRAINT "ForeignIncomeMonth_sourceId_householdId_fkey" FOREIGN KEY ("sourceId", "householdId") REFERENCES "ForeignIncomeSource"("id", "householdId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignConversion" ADD CONSTRAINT "ForeignConversion_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignConversion" ADD CONSTRAINT "ForeignConversion_transactionId_householdId_fkey" FOREIGN KEY ("transactionId", "householdId") REFERENCES "Transaction"("id", "householdId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForeignConversion" ADD CONSTRAINT "ForeignConversion_sourceId_householdId_fkey" FOREIGN KEY ("sourceId", "householdId") REFERENCES "ForeignIncomeSource"("id", "householdId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written constraints (not expressible in the Prisma schema)
ALTER TABLE "ForeignIncomeSource" ADD CONSTRAINT "ForeignIncomeSource_amount_check" CHECK ("amount" > 0);
ALTER TABLE "ForeignIncomeSource" ADD CONSTRAINT "ForeignIncomeSource_day_check" CHECK ("dayOfMonth" BETWEEN 1 AND 31);
ALTER TABLE "ForeignIncomeSource" ADD CONSTRAINT "ForeignIncomeSource_months_check" CHECK ("endMonth" IS NULL OR "endMonth" >= "startMonth");
ALTER TABLE "ForeignIncomeSource" ADD CONSTRAINT "ForeignIncomeSource_month_start_check" CHECK (date_trunc('month', "startMonth") = "startMonth");
ALTER TABLE "ForeignIncomeMonth" ADD CONSTRAINT "ForeignIncomeMonth_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "ForeignIncomeMonth" ADD CONSTRAINT "ForeignIncomeMonth_month_check" CHECK (date_trunc('month', "month") = "month");
ALTER TABLE "ForeignConversion" ADD CONSTRAINT "ForeignConversion_amount_check" CHECK ("foreignAmount" > 0);

-- A conversion is a payment in a currency different from its source's, and the source must be reachable
-- only within the same household (composite foreign keys already guarantee that).
CREATE FUNCTION foreign_conversion_currency_guard() RETURNS trigger AS $$
DECLARE
  tx_currency text;
  src_currency text;
BEGIN
  SELECT "currency" INTO tx_currency FROM "Transaction" WHERE "id" = NEW."transactionId";
  SELECT "currency" INTO src_currency FROM "ForeignIncomeSource" WHERE "id" = NEW."sourceId";
  IF tx_currency = src_currency THEN
    RAISE EXCEPTION 'A conversion must be in a different currency than its foreign income';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ForeignConversion_currency_guard" BEFORE INSERT OR UPDATE ON "ForeignConversion"
  FOR EACH ROW EXECUTE FUNCTION foreign_conversion_currency_guard();
