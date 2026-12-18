-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "payment_number" VARCHAR(40),
    "payment_date" DATE NOT NULL,
    "payee_type" VARCHAR(20) NOT NULL DEFAULT 'VENDOR',
    "party_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payment_mode" VARCHAR(30) NOT NULL,
    "company_bank_account_id" UUID,
    "transaction_id" VARCHAR(60),
    "transaction_id_norm" VARCHAR(60),
    "rrn" VARCHAR(60),
    "rrn_norm" VARCHAR(60),
    "utr" VARCHAR(60),
    "utr_norm" VARCHAR(60),
    "transaction_date" DATE,
    "counterparty_bank" VARCHAR(160),
    "counterparty_upi" VARCHAR(160),
    "instrument_number" VARCHAR(60),
    "instrument_number_norm" VARCHAR(60),
    "instrument_date" DATE,
    "remarks" TEXT,
    "pending_allocations" JSONB,
    "allocated_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unallocated_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "reconciliation_status" VARCHAR(30) NOT NULL DEFAULT 'NOT_RECONCILED',
    "reconciled_at" TIMESTAMPTZ(6),
    "reconciled_by_id" UUID,
    "bank_statement_row_id" UUID,
    "journal_entry_id" UUID,
    "confirm_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_ref_details" JSONB,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "account_id" UUID NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "expense_number" VARCHAR(40),
    "expense_date" DATE NOT NULL,
    "category_id" UUID NOT NULL,
    "payee_name" VARCHAR(160),
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "gst_applicable" BOOLEAN NOT NULL DEFAULT false,
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "cgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "payment_mode" VARCHAR(30) NOT NULL,
    "company_bank_account_id" UUID,
    "transaction_id" VARCHAR(60),
    "transaction_id_norm" VARCHAR(60),
    "rrn" VARCHAR(60),
    "rrn_norm" VARCHAR(60),
    "utr" VARCHAR(60),
    "utr_norm" VARCHAR(60),
    "transaction_date" DATE,
    "counterparty_bank" VARCHAR(160),
    "counterparty_upi" VARCHAR(160),
    "instrument_number" VARCHAR(60),
    "instrument_number_norm" VARCHAR(60),
    "instrument_date" DATE,
    "remarks" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "reconciliation_status" VARCHAR(30) NOT NULL DEFAULT 'NOT_RECONCILED',
    "reconciled_at" TIMESTAMPTZ(6),
    "reconciled_by_id" UUID,
    "bank_statement_row_id" UUID,
    "journal_entry_id" UUID,
    "confirm_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_ref_details" JSONB,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adjustment_notes" (
    "id" UUID NOT NULL,
    "note_number" VARCHAR(40),
    "note_type" VARCHAR(30) NOT NULL,
    "note_date" DATE NOT NULL,
    "party_id" UUID NOT NULL,
    "reference_type" VARCHAR(30),
    "reference_id" UUID,
    "sales_invoice_id" UUID,
    "purchase_id" UUID,
    "reason_category" VARCHAR(40) NOT NULL,
    "reason" TEXT NOT NULL,
    "place_of_supply_state" VARCHAR(4),
    "is_inter_state" BOOLEAN NOT NULL DEFAULT false,
    "taxable_amount" DECIMAL(14,2) NOT NULL,
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "cgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "allocated_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unallocated_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "journal_entry_id" UUID,
    "metadata" JSONB,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "adjustment_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_returns" (
    "id" UUID NOT NULL,
    "return_number" VARCHAR(40),
    "return_date" DATE NOT NULL,
    "invoice_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "is_inter_state" BOOLEAN NOT NULL DEFAULT false,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "taxable_total" DECIMAL(14,2) NOT NULL,
    "cgst_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "allocated_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unallocated_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "journal_entry_id" UUID,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_return_lines" (
    "id" UUID NOT NULL,
    "sales_return_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "invoice_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(16) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "weight_kg" DECIMAL(14,3) NOT NULL,
    "rate" DECIMAL(14,2) NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxable_amount" DECIMAL(14,2) NOT NULL,
    "gst_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "cgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(14,2) NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "sales_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_payment_number_key" ON "payments"("payment_number");

-- CreateIndex
CREATE UNIQUE INDEX "payments_journal_entry_id_key" ON "payments"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_payments_party_date" ON "payments"("party_id", "payment_date");

-- CreateIndex
CREATE INDEX "idx_payments_type_status_date" ON "payments"("payee_type", "status", "payment_date");

-- CreateIndex
CREATE INDEX "idx_payments_utr_norm" ON "payments"("utr_norm");

-- CreateIndex
CREATE INDEX "idx_payments_rrn_norm" ON "payments"("rrn_norm");

-- CreateIndex
CREATE INDEX "idx_payments_txn_id_norm" ON "payments"("transaction_id_norm");

-- CreateIndex
CREATE INDEX "idx_payments_reconciliation_status" ON "payments"("reconciliation_status");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_code_key" ON "expense_categories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_name_key" ON "expense_categories"("name");

-- CreateIndex
CREATE INDEX "idx_expense_categories_account_id" ON "expense_categories"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_expense_number_key" ON "expenses"("expense_number");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_journal_entry_id_key" ON "expenses"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_expenses_category_date" ON "expenses"("category_id", "expense_date");

-- CreateIndex
CREATE INDEX "idx_expenses_status_date" ON "expenses"("status", "expense_date");

-- CreateIndex
CREATE INDEX "idx_expenses_reconciliation_status" ON "expenses"("reconciliation_status");

-- CreateIndex
CREATE UNIQUE INDEX "adjustment_notes_note_number_key" ON "adjustment_notes"("note_number");

-- CreateIndex
CREATE UNIQUE INDEX "adjustment_notes_journal_entry_id_key" ON "adjustment_notes"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_adjustment_notes_party_date" ON "adjustment_notes"("party_id", "note_date");

-- CreateIndex
CREATE INDEX "idx_adjustment_notes_type_status_date" ON "adjustment_notes"("note_type", "status", "note_date");

-- CreateIndex
CREATE INDEX "idx_adjustment_notes_ref" ON "adjustment_notes"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_returns_return_number_key" ON "sales_returns"("return_number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_returns_journal_entry_id_key" ON "sales_returns"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_sales_returns_invoice_id" ON "sales_returns"("invoice_id");

-- CreateIndex
CREATE INDEX "idx_sales_returns_customer_date" ON "sales_returns"("customer_id", "return_date");

-- CreateIndex
CREATE INDEX "idx_sales_returns_status_date" ON "sales_returns"("status", "return_date");

-- CreateIndex
CREATE INDEX "idx_sales_return_lines_invoice_line_id" ON "sales_return_lines"("invoice_line_id");

-- CreateIndex
CREATE INDEX "idx_sales_return_lines_product_id" ON "sales_return_lines"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_sales_return_lines_line_no" ON "sales_return_lines"("sales_return_id", "line_no");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_company_bank_account_id_fkey" FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_reconciled_by_id_fkey" FOREIGN KEY ("reconciled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_bank_account_id_fkey" FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_reconciled_by_id_fkey" FOREIGN KEY ("reconciled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_sales_invoice_id_fkey" FOREIGN KEY ("sales_invoice_id") REFERENCES "sales_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_notes" ADD CONSTRAINT "adjustment_notes_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_sales_return_id_fkey" FOREIGN KEY ("sales_return_id") REFERENCES "sales_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_invoice_line_id_fkey" FOREIGN KEY ("invoice_line_id") REFERENCES "sales_invoice_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M6 Part B Custom Constraints & Partial Indexes
ALTER TABLE "payments"
  ADD CONSTRAINT "chk_payments_payee_type" CHECK ("payee_type" IN ('VENDOR', 'CUSTOMER')),
  ADD CONSTRAINT "chk_payments_amount_pos" CHECK ("amount" > 0),
  ADD CONSTRAINT "chk_payments_alloc_bounds" CHECK ("allocated_amount" >= 0 AND "unallocated_amount" >= 0 AND "allocated_amount" + "unallocated_amount" <= "amount"),
  ADD CONSTRAINT "chk_payments_mode" CHECK ("payment_mode" IN ('CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER')),
  ADD CONSTRAINT "chk_payments_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED')),
  ADD CONSTRAINT "chk_payments_reconciliation_status" CHECK ("reconciliation_status" IN ('NOT_RECONCILED', 'RECONCILED'));

CREATE INDEX "idx_payments_active_utr" ON "payments"("utr_norm") WHERE "status" <> 'CANCELLED' AND "utr_norm" IS NOT NULL;
CREATE INDEX "idx_payments_active_rrn" ON "payments"("rrn_norm") WHERE "status" <> 'CANCELLED' AND "rrn_norm" IS NOT NULL;
CREATE INDEX "idx_payments_active_txn" ON "payments"("transaction_id_norm", "amount") WHERE "status" <> 'CANCELLED' AND "transaction_id_norm" IS NOT NULL;

ALTER TABLE "expenses"
  ADD CONSTRAINT "chk_expenses_amount_pos" CHECK ("amount" > 0 AND "total_amount" > 0),
  ADD CONSTRAINT "chk_expenses_gst_non_neg" CHECK ("gst_rate" >= 0 AND "cgst_amount" >= 0 AND "sgst_amount" >= 0 AND "igst_amount" >= 0),
  ADD CONSTRAINT "chk_expenses_mode" CHECK ("payment_mode" IN ('CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER')),
  ADD CONSTRAINT "chk_expenses_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED')),
  ADD CONSTRAINT "chk_expenses_reconciliation_status" CHECK ("reconciliation_status" IN ('NOT_RECONCILED', 'RECONCILED'));

CREATE INDEX "idx_expenses_active_utr" ON "expenses"("utr_norm") WHERE "status" <> 'CANCELLED' AND "utr_norm" IS NOT NULL;
CREATE INDEX "idx_expenses_active_rrn" ON "expenses"("rrn_norm") WHERE "status" <> 'CANCELLED' AND "rrn_norm" IS NOT NULL;

ALTER TABLE "adjustment_notes"
  ADD CONSTRAINT "chk_adjustment_notes_type" CHECK ("note_type" IN ('SALES_CREDIT', 'SALES_DEBIT', 'PURCHASE_DEBIT', 'PURCHASE_CREDIT')),
  ADD CONSTRAINT "chk_adjustment_notes_reason_cat" CHECK ("reason_category" IN ('RATE_DIFFERENCE', 'WEIGHT_DIFFERENCE', 'QUALITY_DEDUCTION', 'SHORTAGE', 'GOODS_RETURN', 'OTHER')),
  ADD CONSTRAINT "chk_adjustment_notes_amounts" CHECK ("taxable_amount" > 0 AND "total_amount" > 0 AND "gst_rate" >= 0 AND "cgst_amount" >= 0 AND "sgst_amount" >= 0 AND "igst_amount" >= 0),
  ADD CONSTRAINT "chk_adjustment_notes_alloc" CHECK ("allocated_amount" >= 0 AND "unallocated_amount" >= 0 AND "allocated_amount" + "unallocated_amount" <= "total_amount"),
  ADD CONSTRAINT "chk_adjustment_notes_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'));

ALTER TABLE "sales_returns"
  ADD CONSTRAINT "chk_sales_returns_totals" CHECK ("subtotal" > 0 AND "taxable_total" > 0 AND "total_amount" > 0 AND "cgst_total" >= 0 AND "sgst_total" >= 0 AND "igst_total" >= 0),
  ADD CONSTRAINT "chk_sales_returns_alloc" CHECK ("allocated_amount" >= 0 AND "unallocated_amount" >= 0 AND "allocated_amount" + "unallocated_amount" <= "total_amount"),
  ADD CONSTRAINT "chk_sales_returns_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'));

ALTER TABLE "sales_return_lines"
  ADD CONSTRAINT "chk_sales_return_lines_pos" CHECK ("quantity" > 0 AND "weight_kg" > 0 AND "rate" >= 0 AND "taxable_amount" >= 0 AND "gst_rate" >= 0 AND "line_total" >= 0),
  ADD CONSTRAINT "chk_sales_return_lines_unit" CHECK ("unit" IN ('KG', 'QUINTAL', 'TON', 'BAG'));

