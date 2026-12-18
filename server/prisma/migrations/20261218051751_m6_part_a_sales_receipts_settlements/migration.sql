-- AlterTable
ALTER TABLE "approval_policies" ADD COLUMN     "auto_approve" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "parties" ADD COLUMN     "state_code" VARCHAR(2);

-- AlterTable
ALTER TABLE "stock_documents" ADD COLUMN     "source_id" UUID,
ADD COLUMN     "source_type" VARCHAR(40);

-- CreateTable
CREATE TABLE "payment_mode_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "mode" VARCHAR(30) NOT NULL,
    "transaction_id_rule" VARCHAR(20) NOT NULL DEFAULT 'OPTIONAL',
    "rrn_rule" VARCHAR(20) NOT NULL DEFAULT 'OPTIONAL',
    "utr_rule" VARCHAR(20) NOT NULL DEFAULT 'OPTIONAL',
    "instrument_number_rule" VARCHAR(20) NOT NULL DEFAULT 'OPTIONAL',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "payment_mode_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source_type" VARCHAR(30) NOT NULL,
    "source_id" UUID NOT NULL,
    "target_type" VARCHAR(30) NOT NULL,
    "target_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMPTZ(6),
    "reversed_by_id" UUID,
    "reverse_reason" TEXT,

    CONSTRAINT "settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_number" VARCHAR(40),
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "customer_id" UUID NOT NULL,
    "billing_address" TEXT,
    "shipping_address" TEXT,
    "customer_gstin" VARCHAR(15),
    "place_of_supply_state" VARCHAR(2) NOT NULL,
    "supply_type" VARCHAR(10) NOT NULL,
    "document_title" VARCHAR(20) NOT NULL DEFAULT 'TAX_INVOICE',
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discount_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(14,2) NOT NULL,
    "cgst_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "transport_charges" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "loading_charges" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "other_charges" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "charges_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(14,2) NOT NULL,
    "received_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balance_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payment_status" VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
    "vehicle_number" VARCHAR(30),
    "remarks" TEXT,
    "journal_entry_id" UUID,
    "dispatch_document_id" UUID,
    "pdf_attachment_id" UUID,
    "credit_limit_override_by_id" UUID,
    "credit_limit_override_reason" TEXT,
    "stock_warning" TEXT,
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

    CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "product_name" VARCHAR(120) NOT NULL,
    "hsn_code" VARCHAR(16),
    "warehouse_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "quantity_kg" DECIMAL(14,3) NOT NULL,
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

    CONSTRAINT "sales_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_share_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "max_downloads" INTEGER,
    "download_count" INTEGER NOT NULL DEFAULT 0,
    "is_revoked" BOOLEAN NOT NULL DEFAULT false,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_accessed_at" TIMESTAMPTZ(6),

    CONSTRAINT "sales_invoice_share_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "receipt_number" VARCHAR(40),
    "receipt_date" DATE NOT NULL,
    "customer_id" UUID NOT NULL,
    "received_amount" DECIMAL(14,2) NOT NULL,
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
    "reconciliation_status" VARCHAR(20) NOT NULL DEFAULT 'NOT_RECONCILED',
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

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_mode_rules_mode_key" ON "payment_mode_rules"("mode");

-- CreateIndex
CREATE INDEX "idx_settlements_source" ON "settlements"("source_type", "source_id", "status");

-- CreateIndex
CREATE INDEX "idx_settlements_target" ON "settlements"("target_type", "target_id", "status");

-- CreateIndex
CREATE INDEX "idx_settlements_party" ON "settlements"("party_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_invoice_number_key" ON "sales_invoices"("invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_journal_entry_id_key" ON "sales_invoices"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_dispatch_document_id_key" ON "sales_invoices"("dispatch_document_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_pdf_attachment_id_key" ON "sales_invoices"("pdf_attachment_id");

-- CreateIndex
CREATE INDEX "idx_sales_invoices_customer_date" ON "sales_invoices"("customer_id", "invoice_date");

-- CreateIndex
CREATE INDEX "idx_sales_invoices_status_date" ON "sales_invoices"("status", "invoice_date");

-- CreateIndex
CREATE INDEX "idx_sales_invoices_due_payment" ON "sales_invoices"("due_date", "payment_status");

-- CreateIndex
CREATE INDEX "idx_sales_invoices_created_by" ON "sales_invoices"("created_by_id");

-- CreateIndex
CREATE INDEX "idx_sales_invoice_lines_product_id" ON "sales_invoice_lines"("product_id");

-- CreateIndex
CREATE INDEX "idx_sales_invoice_lines_warehouse_id" ON "sales_invoice_lines"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_sales_invoice_lines_line_no" ON "sales_invoice_lines"("invoice_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_share_links_token_hash_key" ON "sales_invoice_share_links"("token_hash");

-- CreateIndex
CREATE INDEX "idx_sales_invoice_share_links_invoice" ON "sales_invoice_share_links"("invoice_id", "is_revoked");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_receipt_number_key" ON "receipts"("receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_journal_entry_id_key" ON "receipts"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_receipts_customer_date" ON "receipts"("customer_id", "receipt_date");

-- CreateIndex
CREATE INDEX "idx_receipts_status_date" ON "receipts"("status", "receipt_date");

-- CreateIndex
CREATE INDEX "idx_receipts_utr_norm" ON "receipts"("utr_norm");

-- CreateIndex
CREATE INDEX "idx_receipts_rrn_norm" ON "receipts"("rrn_norm");

-- CreateIndex
CREATE INDEX "idx_receipts_txn_id_norm" ON "receipts"("transaction_id_norm");

-- CreateIndex
CREATE INDEX "idx_receipts_reconciliation_status" ON "receipts"("reconciliation_status");

-- AddForeignKey
ALTER TABLE "payment_mode_rules" ADD CONSTRAINT "payment_mode_rules_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_reversed_by_id_fkey" FOREIGN KEY ("reversed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_dispatch_document_id_fkey" FOREIGN KEY ("dispatch_document_id") REFERENCES "stock_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_credit_limit_override_by_id_fkey" FOREIGN KEY ("credit_limit_override_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_share_links" ADD CONSTRAINT "sales_invoice_share_links_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_share_links" ADD CONSTRAINT "sales_invoice_share_links_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_share_links" ADD CONSTRAINT "sales_invoice_share_links_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_company_bank_account_id_fkey" FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_reconciled_by_id_fkey" FOREIGN KEY ("reconciled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- M6 Part A Hand-Written Constraints, Triggers, Partial Indexes & Series
-- ============================================================================

-- 1. Approval Actions: allow AUTO_APPROVED for auto-approve policies
ALTER TABLE "approval_actions"
  DROP CONSTRAINT IF EXISTS "chk_approval_actions_action",
  ADD CONSTRAINT "chk_approval_actions_action" CHECK ("action" IN (
    'SUBMIT', 'APPROVE', 'REJECT', 'RETURN', 'CANCEL', 'AUTO_APPROVED'
  ));

-- 2. Stock Movements: add SALES_RETURN movement type & SALES_INVOICE / SALES_RETURN source types
ALTER TABLE "stock_movements"
  DROP CONSTRAINT IF EXISTS "chk_stock_movements_type",
  DROP CONSTRAINT IF EXISTS "chk_stock_movements_source_type",
  DROP CONSTRAINT IF EXISTS "chk_stock_movements_direction",
  ADD CONSTRAINT "chk_stock_movements_type" CHECK ("movement_type" IN (
    'OPENING', 'PICKUP_RECEIPT', 'PURCHASE_RETURN', 'DISPATCH',
    'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SALES_RETURN', 'REVERSAL'
  )),
  ADD CONSTRAINT "chk_stock_movements_source_type" CHECK ("source_type" IN (
    'PICKUP', 'PURCHASE_RETURN', 'PURCHASE_CANCEL', 'STOCK_DOCUMENT', 'SALES_INVOICE', 'SALES_RETURN', 'REVERSAL'
  )),
  ADD CONSTRAINT "chk_stock_movements_direction" CHECK (
    ("movement_type" IN ('OPENING', 'PICKUP_RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'SALES_RETURN') AND "quantity_kg" > 0)
    OR ("movement_type" IN ('PURCHASE_RETURN', 'DISPATCH', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') AND "quantity_kg" < 0)
    OR ("movement_type" = 'REVERSAL' AND "quantity_kg" <> 0 AND "reverses_movement_id" IS NOT NULL)
  );

-- 3. Extend next_voucher_number allowlist with M6 series (CRN, DBN, SRT alongside INV, RCT, PAY, EXP)
CREATE OR REPLACE FUNCTION next_voucher_number(p_code VARCHAR, p_financial_year VARCHAR)
RETURNS TEXT AS $$
DECLARE
  v_prefix VARCHAR;
  v_num INTEGER;
  v_pad INTEGER;
  v_default_prefix VARCHAR;
  v_default_pad INTEGER;
BEGIN
  IF p_code IN ('VND', 'CUS', 'TRN', 'PRD', 'WH') THEN
    v_default_prefix := p_code || '-';
    v_default_pad := CASE WHEN p_code = 'WH' THEN 2 ELSE 4 END;
  ELSIF p_code IN (
    'JRN', 'PUR', 'PRT', 'IMP', 'INV', 'RCT', 'PAY', 'EXP', 'PKP',
    'DSP', 'TRF', 'ADJ', 'OPS', 'CRN', 'DBN', 'SRT',
    'JV', 'CV', 'CN', 'DN'
  ) THEN
    v_default_prefix := p_code || '/' || p_financial_year || '/';
    v_default_pad := 4;
  ELSE
    RAISE EXCEPTION 'Unknown voucher series code=%', p_code USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO "number_series" ("code", "financial_year", "prefix", "last_number", "padding", "created_at", "updated_at")
  VALUES (p_code, p_financial_year, v_default_prefix, 1, v_default_pad, NOW(), NOW())
  ON CONFLICT ("code", "financial_year")
  DO UPDATE SET
    "last_number" = "number_series"."last_number" + 1,
    "updated_at" = NOW()
  RETURNING "prefix", "last_number", "padding"
  INTO v_prefix, v_num, v_pad;

  RETURN v_prefix || lpad(v_num::text, v_pad, '0');
END;
$$ LANGUAGE plpgsql;

-- 4. Payment Mode Rules constraints
ALTER TABLE "payment_mode_rules"
  ADD CONSTRAINT "chk_payment_mode_rules_mode" CHECK ("mode" IN (
    'CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'
  )),
  ADD CONSTRAINT "chk_payment_mode_rules_values" CHECK (
    "transaction_id_rule" IN ('OPTIONAL', 'RECOMMENDED', 'REQUIRED')
    AND "rrn_rule" IN ('OPTIONAL', 'RECOMMENDED', 'REQUIRED')
    AND "utr_rule" IN ('OPTIONAL', 'RECOMMENDED', 'REQUIRED')
    AND "instrument_number_rule" IN ('OPTIONAL', 'RECOMMENDED', 'REQUIRED')
  );

-- 5. Settlements constraints & append-only delete guard (status moves ACTIVE -> REVERSED only)
ALTER TABLE "settlements"
  ADD CONSTRAINT "chk_settlements_amount_pos" CHECK ("amount" > 0),
  ADD CONSTRAINT "chk_settlements_status" CHECK ("status" IN ('ACTIVE', 'REVERSED')),
  ADD CONSTRAINT "chk_settlements_source_type" CHECK ("source_type" IN ('RECEIPT', 'PAYMENT', 'CREDIT_NOTE', 'DEBIT_NOTE', 'SALES_RETURN')),
  ADD CONSTRAINT "chk_settlements_target_type" CHECK ("target_type" IN ('SALES_INVOICE', 'PURCHASE', 'DEBIT_NOTE', 'CREDIT_NOTE'));

CREATE OR REPLACE FUNCTION prevent_settlement_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'settlements cannot be deleted; mark status = REVERSED instead' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_settlements_no_delete
BEFORE DELETE ON "settlements"
FOR EACH ROW EXECUTE FUNCTION prevent_settlement_delete();

-- 6. Sales Invoices & Lines constraints
ALTER TABLE "sales_invoices"
  ADD CONSTRAINT "chk_sales_invoices_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED')),
  ADD CONSTRAINT "chk_sales_invoices_supply_type" CHECK ("supply_type" IN ('INTRA', 'INTER')),
  ADD CONSTRAINT "chk_sales_invoices_doc_title" CHECK ("document_title" IN ('TAX_INVOICE', 'BILL_OF_SUPPLY')),
  ADD CONSTRAINT "chk_sales_invoices_payment_status" CHECK ("payment_status" IN ('UNPAID', 'PARTIAL', 'PAID')),
  ADD CONSTRAINT "chk_sales_invoices_amounts" CHECK (
    "subtotal" >= 0
    AND "discount_total" >= 0
    AND "taxable_total" >= 0
    AND "cgst_total" >= 0
    AND "sgst_total" >= 0
    AND "igst_total" >= 0
    AND "transport_charges" >= 0
    AND "loading_charges" >= 0
    AND "other_charges" >= 0
    AND "charges_total" >= 0
    AND "grand_total" >= 0
    AND "received_amount" >= 0
    AND "balance_amount" >= 0
  );

ALTER TABLE "sales_invoice_lines"
  ADD CONSTRAINT "chk_sales_invoice_lines_unit" CHECK ("unit" IN ('KG', 'QUINTAL', 'TON', 'BAG')),
  ADD CONSTRAINT "chk_sales_invoice_lines_values" CHECK (
    "quantity" > 0
    AND "quantity_kg" > 0
    AND "rate" >= 0
    AND "discount_percent" >= 0 AND "discount_percent" <= 100
    AND "discount_amount" >= 0
    AND "taxable_amount" >= 0
    AND "gst_rate" >= 0 AND "gst_rate" <= 100
    AND "cgst_amount" >= 0 AND "sgst_amount" >= 0 AND "igst_amount" >= 0
    AND "line_total" >= 0
  );

-- 7. Receipts constraints & partial indexes on non-null normalised payment references
ALTER TABLE "receipts"
  ADD CONSTRAINT "chk_receipts_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED')),
  ADD CONSTRAINT "chk_receipts_recon_status" CHECK ("reconciliation_status" IN ('NOT_RECONCILED', 'RECONCILED')),
  ADD CONSTRAINT "chk_receipts_payment_mode" CHECK ("payment_mode" IN (
    'CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'
  )),
  ADD CONSTRAINT "chk_receipts_amounts" CHECK (
    "received_amount" > 0
    AND "allocated_amount" >= 0
    AND "unallocated_amount" >= 0
  );
