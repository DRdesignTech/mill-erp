-- AlterTable
ALTER TABLE "financial_years" ADD COLUMN     "closed_at" TIMESTAMPTZ(6),
ADD COLUMN     "closed_by_id" UUID,
ADD COLUMN     "closing_entry_id" UUID,
ADD COLUMN     "closing_note" TEXT;

-- CreateTable
CREATE TABLE "stock_valuations" (
    "id" UUID NOT NULL,
    "as_on_date" DATE NOT NULL,
    "total_value" DECIMAL(14,2) NOT NULL,
    "method" VARCHAR(30) NOT NULL,
    "notes" TEXT,
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_valuations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_valuation_lines" (
    "id" UUID NOT NULL,
    "valuation_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity_kg" DECIMAL(14,3) NOT NULL,
    "rate_per_kg" DECIMAL(14,4) NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "stock_valuation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_stock_valuations_as_on_date" ON "stock_valuations"("as_on_date", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_stock_valuation_lines_prod" ON "stock_valuation_lines"("valuation_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_years_closing_entry_id_key" ON "financial_years"("closing_entry_id");

-- AddForeignKey
ALTER TABLE "financial_years" ADD CONSTRAINT "financial_years_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_years" ADD CONSTRAINT "financial_years_closing_entry_id_fkey" FOREIGN KEY ("closing_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_valuations" ADD CONSTRAINT "stock_valuations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_valuations" ADD CONSTRAINT "stock_valuations_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_valuation_lines" ADD CONSTRAINT "stock_valuation_lines_valuation_id_fkey" FOREIGN KEY ("valuation_id") REFERENCES "stock_valuations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_valuation_lines" ADD CONSTRAINT "stock_valuation_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M7 Part A Constraints, Indexes & Append-Only Triggers

-- 1. Add CLOSING voucher_type to journal_entries
ALTER TABLE "journal_entries" DROP CONSTRAINT IF EXISTS "journal_entries_voucher_type_check";
ALTER TABLE "journal_entries"
  ADD CONSTRAINT "journal_entries_voucher_type_check" CHECK ("voucher_type" IN (
    'MANUAL_JOURNAL', 'CONTRA', 'OPENING_BALANCE',
    'PURCHASE', 'PURCHASE_RETURN', 'SALES_INVOICE', 'SALES_RETURN',
    'RECEIPT', 'PAYMENT', 'EXPENSE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REVERSAL', 'CLOSING'
  ));

-- 2. Extend expenses reconciliation_status CHECK constraint for CASH (NOT_APPLICABLE)
ALTER TABLE "expenses" DROP CONSTRAINT IF EXISTS "chk_expenses_reconciliation_status";
ALTER TABLE "expenses"
  ADD CONSTRAINT "chk_expenses_reconciliation_status" CHECK ("reconciliation_status" IN ('NOT_RECONCILED', 'RECONCILED', 'NOT_APPLICABLE'));

-- 3. Stock Valuations constraints & append-only triggers
ALTER TABLE "stock_valuations"
  ADD CONSTRAINT "chk_stock_valuations_method" CHECK ("method" IN ('MANUAL', 'WEIGHTED_AVERAGE')),
  ADD CONSTRAINT "chk_stock_valuations_total_non_neg" CHECK ("total_value" >= 0);

ALTER TABLE "stock_valuation_lines"
  ADD CONSTRAINT "chk_stock_valuation_lines_non_neg" CHECK ("quantity_kg" >= 0 AND "rate_per_kg" >= 0 AND "value" >= 0);

CREATE OR REPLACE FUNCTION prevent_stock_valuation_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'stock_valuations and stock_valuation_lines are append-only; UPDATE and DELETE are forbidden' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_stock_valuations_append_only
BEFORE UPDATE OR DELETE ON "stock_valuations"
FOR EACH ROW EXECUTE FUNCTION prevent_stock_valuation_mutation();

CREATE TRIGGER trg_stock_valuation_lines_append_only
BEFORE UPDATE OR DELETE ON "stock_valuation_lines"
FOR EACH ROW EXECUTE FUNCTION prevent_stock_valuation_mutation();

-- 4. Report performance indexes
CREATE INDEX "idx_journal_entries_voucher_date" ON "journal_entries"("voucher_type", "entry_date", "id");
CREATE INDEX "idx_journal_lines_entry_account" ON "journal_lines"("entry_id", "account_id");
CREATE INDEX "idx_receipts_reconciled_date" ON "receipts"("company_bank_account_id", "reconciliation_status", "receipt_date");
CREATE INDEX "idx_payments_reconciled_date" ON "payments"("company_bank_account_id", "reconciliation_status", "payment_date");
CREATE INDEX "idx_expenses_reconciled_date" ON "expenses"("company_bank_account_id", "reconciliation_status", "expense_date");

