-- M3: Purchases, Purchase Returns, Generic Approval Engine, and Domain Events

-- AlterTable
ALTER TABLE "account_groups" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "accounting_settings" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "accounts" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "app_settings" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "company_bank_accounts" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "financial_years" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "number_series" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "parties" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "party_bank_accounts" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "party_vehicles" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "product_categories" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "products" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "roles" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "user_code_counters" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "email" SET DATA TYPE VARCHAR(160),
ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "vendor_types" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "warehouses" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voucher_number" VARCHAR(40),
    "purchase_date" DATE NOT NULL,
    "vendor_id" UUID NOT NULL,
    "bill_number" VARCHAR(80),
    "bill_date" DATE,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "payment_status" VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
    "subtotal" DECIMAL(14,2) NOT NULL,
    "charges_add" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "charges_deduct" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net_payable" DECIMAL(14,2) NOT NULL,
    "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "journal_entry_id" UUID,
    "source" VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
    "import_row_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "weight_kg" DECIMAL(14,3) NOT NULL,
    "rate" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,

    CONSTRAINT "purchase_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_charges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL DEFAULT 1,
    "charge_type" VARCHAR(30) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "direction" VARCHAR(10) NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "purchase_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_returns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "voucher_number" VARCHAR(40),
    "purchase_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "return_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "subtotal" DECIMAL(14,2) NOT NULL,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(14,2) NOT NULL,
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

    CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_return_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_return_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "purchase_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "weight_kg" DECIMAL(14,3) NOT NULL,
    "rate" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,

    CONSTRAINT "purchase_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_policies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entity_type" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "min_amount" DECIMAL(14,2) NOT NULL,
    "max_amount" DECIMAL(14,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "approval_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_policy_levels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "policy_id" UUID NOT NULL,
    "level_no" INTEGER NOT NULL,
    "approver_role_id" UUID NOT NULL,
    "require_distinct_approver" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "approval_policy_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "round_no" INTEGER NOT NULL DEFAULT 1,
    "amount_at_submit" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "current_level_no" INTEGER,
    "requested_by_id" UUID,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_steps" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "level_no" INTEGER NOT NULL,
    "approver_role_id" UUID NOT NULL,
    "require_distinct_approver" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(20) NOT NULL DEFAULT 'WAITING',
    "acted_by_id" UUID,
    "acted_at" TIMESTAMPTZ(6),
    "comment" TEXT,
    "is_owner_override" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "approval_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "step_id" UUID,
    "action" VARCHAR(20) NOT NULL,
    "actor_id" UUID,
    "comment" TEXT,
    "is_owner_override" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "domain_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),

    CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchases_voucher_number_key" ON "purchases"("voucher_number");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_journal_entry_id_key" ON "purchases"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_purchases_vendor_date" ON "purchases"("vendor_id", "purchase_date");

-- CreateIndex
CREATE INDEX "idx_purchases_status_date" ON "purchases"("status", "purchase_date");

-- CreateIndex
CREATE INDEX "idx_purchases_purchase_date" ON "purchases"("purchase_date");

-- CreateIndex
CREATE INDEX "idx_purchases_created_by" ON "purchases"("created_by_id");

-- CreateIndex
CREATE INDEX "idx_purchase_lines_product_id" ON "purchase_lines"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_lines_purchase_line_no" ON "purchase_lines"("purchase_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_charges_purchase_line_no" ON "purchase_charges"("purchase_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_voucher_number_key" ON "purchase_returns"("voucher_number");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_journal_entry_id_key" ON "purchase_returns"("journal_entry_id");

-- CreateIndex
CREATE INDEX "idx_purchase_returns_purchase_id" ON "purchase_returns"("purchase_id");

-- CreateIndex
CREATE INDEX "idx_purchase_returns_vendor_date" ON "purchase_returns"("vendor_id", "return_date");

-- CreateIndex
CREATE INDEX "idx_purchase_returns_status_date" ON "purchase_returns"("status", "return_date");

-- CreateIndex
CREATE INDEX "idx_purchase_return_lines_purchase_line_id" ON "purchase_return_lines"("purchase_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_return_lines_line_no" ON "purchase_return_lines"("purchase_return_id", "line_no");

-- CreateIndex
CREATE INDEX "idx_approval_policies_entity_active" ON "approval_policies"("entity_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "uq_approval_policy_levels_policy_level" ON "approval_policy_levels"("policy_id", "level_no");

-- CreateIndex
CREATE INDEX "idx_approval_requests_entity_status" ON "approval_requests"("entity_type", "entity_id", "status");

-- CreateIndex
CREATE INDEX "idx_approval_requests_status_level" ON "approval_requests"("status", "current_level_no");

-- CreateIndex
CREATE UNIQUE INDEX "uq_approval_requests_entity_round" ON "approval_requests"("entity_type", "entity_id", "round_no");

-- CreateIndex
CREATE INDEX "idx_approval_steps_status_role" ON "approval_steps"("status", "approver_role_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_approval_steps_request_level" ON "approval_steps"("request_id", "level_no");

-- CreateIndex
CREATE INDEX "idx_approval_actions_request_created" ON "approval_actions"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_domain_events_unprocessed" ON "domain_events"("processed_at", "created_at");

-- CreateIndex
CREATE INDEX "idx_domain_events_entity" ON "domain_events"("entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_charges" ADD CONSTRAINT "purchase_charges_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_purchase_return_id_fkey" FOREIGN KEY ("purchase_return_id") REFERENCES "purchase_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_purchase_line_id_fkey" FOREIGN KEY ("purchase_line_id") REFERENCES "purchase_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_policy_levels" ADD CONSTRAINT "approval_policy_levels_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "approval_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_policy_levels" ADD CONSTRAINT "approval_policy_levels_approver_role_id_fkey" FOREIGN KEY ("approver_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "approval_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_approver_role_id_fkey" FOREIGN KEY ("approver_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_acted_by_id_fkey" FOREIGN KEY ("acted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "approval_steps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M3 Check Constraints, Partial Unique Indexes, and Append-Only Triggers

ALTER TABLE "purchases"
  ADD CONSTRAINT "chk_purchases_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED')),
  ADD CONSTRAINT "chk_purchases_payment_status" CHECK ("payment_status" IN ('UNPAID', 'PARTIAL', 'PAID')),
  ADD CONSTRAINT "chk_purchases_source" CHECK ("source" IN ('MANUAL', 'EXCEL_IMPORT')),
  ADD CONSTRAINT "chk_purchases_amounts" CHECK (
    "subtotal" >= 0 AND "charges_add" >= 0 AND "charges_deduct" >= 0
    AND "tax_total" >= 0 AND "net_payable" >= 0 AND "paid_amount" >= 0
    AND "round_off" >= -0.50 AND "round_off" <= 0.50
  );

ALTER TABLE "purchase_lines"
  ADD CONSTRAINT "chk_purchase_lines_unit" CHECK ("unit" IN ('KG', 'QUINTAL', 'TON', 'BAG')),
  ADD CONSTRAINT "chk_purchase_lines_values" CHECK (
    "quantity" > 0 AND "weight_kg" > 0 AND "rate" > 0
    AND "amount" >= 0 AND "tax_rate" >= 0 AND "tax_amount" >= 0
    AND ("unit" <> 'BAG' OR ("bag_weight_kg" IS NOT NULL AND "bag_weight_kg" > 0))
  );

ALTER TABLE "purchase_charges"
  ADD CONSTRAINT "chk_purchase_charges_type" CHECK ("charge_type" IN ('LOADING', 'TRANSPORTATION', 'LABOUR', 'COMMISSION', 'OTHER')),
  ADD CONSTRAINT "chk_purchase_charges_dir" CHECK ("direction" IN ('ADD', 'DEDUCT')),
  ADD CONSTRAINT "chk_purchase_charges_amount" CHECK ("amount" > 0);

ALTER TABLE "purchase_returns"
  ADD CONSTRAINT "chk_purchase_returns_status" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED')),
  ADD CONSTRAINT "chk_purchase_returns_amounts" CHECK (
    "subtotal" >= 0 AND "tax_total" >= 0 AND "net_amount" >= 0
    AND "round_off" >= -0.50 AND "round_off" <= 0.50
  );

ALTER TABLE "purchase_return_lines"
  ADD CONSTRAINT "chk_purchase_return_lines_unit" CHECK ("unit" IN ('KG', 'QUINTAL', 'TON', 'BAG')),
  ADD CONSTRAINT "chk_purchase_return_lines_values" CHECK (
    "quantity" > 0 AND "weight_kg" > 0 AND "rate" > 0
    AND "amount" >= 0 AND "tax_rate" >= 0 AND "tax_amount" >= 0
    AND ("unit" <> 'BAG' OR ("bag_weight_kg" IS NOT NULL AND "bag_weight_kg" > 0))
  );

ALTER TABLE "approval_policies"
  ADD CONSTRAINT "chk_approval_policies_range" CHECK ("min_amount" >= 0 AND ("max_amount" IS NULL OR "max_amount" > "min_amount"));

ALTER TABLE "approval_policy_levels"
  ADD CONSTRAINT "chk_approval_policy_levels_no" CHECK ("level_no" >= 1);

ALTER TABLE "approval_requests"
  ADD CONSTRAINT "chk_approval_requests_status" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED')),
  ADD CONSTRAINT "chk_approval_requests_values" CHECK ("round_no" >= 1 AND "amount_at_submit" >= 0);

ALTER TABLE "approval_steps"
  ADD CONSTRAINT "chk_approval_steps_status" CHECK ("status" IN ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'RETURNED', 'SKIPPED')),
  ADD CONSTRAINT "chk_approval_steps_level" CHECK ("level_no" >= 1);

ALTER TABLE "approval_actions"
  ADD CONSTRAINT "chk_approval_actions_action" CHECK ("action" IN ('SUBMIT', 'APPROVE', 'REJECT', 'RETURN', 'CANCEL'));

-- Ensure at most one active PENDING approval request per entity, and one PENDING step per request
CREATE UNIQUE INDEX "uq_approval_requests_one_pending_per_entity"
  ON "approval_requests"("entity_type", "entity_id")
  WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "uq_approval_steps_one_pending_per_request"
  ON "approval_steps"("request_id")
  WHERE "status" = 'PENDING';

-- Fast duplicate bill lookup on non-cancelled purchases
CREATE INDEX "idx_purchases_vendor_bill_number"
  ON "purchases"("vendor_id", LOWER(TRIM("bill_number")))
  WHERE "bill_number" IS NOT NULL AND "status" <> 'CANCELLED';

-- Append-only immutability trigger on approval_actions
CREATE OR REPLACE FUNCTION prevent_approval_actions_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'approval_actions is append-only; UPDATE and DELETE are forbidden' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_approval_actions_append_only
BEFORE UPDATE OR DELETE ON "approval_actions"
FOR EACH ROW EXECUTE FUNCTION prevent_approval_actions_mutation();

CREATE OR REPLACE FUNCTION prevent_approval_actions_truncate()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE on approval_actions is forbidden; approval history is append-only' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_approval_actions_no_truncate
BEFORE TRUNCATE ON "approval_actions"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_approval_actions_truncate();
