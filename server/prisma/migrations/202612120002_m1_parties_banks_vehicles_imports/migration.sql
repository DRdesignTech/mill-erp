-- M1 Step 3: parties, party_bank_accounts, party_vehicles, party_import_batches, party_import_rows

CREATE TABLE "parties" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(30) NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "contact_person" VARCHAR(120),
    "mobile" VARCHAR(20) NOT NULL,
    "email" VARCHAR(160),
    "address_line1" VARCHAR(200),
    "address_line2" VARCHAR(200),
    "city" VARCHAR(80),
    "state" VARCHAR(80),
    "pincode" VARCHAR(10),
    "gstin" VARCHAR(15),
    "pan" VARCHAR(10),
    "vendor_type_id" UUID,
    "billing_address" TEXT,
    "shipping_address" TEXT,
    "credit_limit" DECIMAL(14,2),
    "payment_terms_days" INTEGER NOT NULL DEFAULT 0,
    "payment_terms_note" VARCHAR(200),
    "opening_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "opening_balance_side" VARCHAR(4),
    "opening_balance_date" TIMESTAMPTZ(6),
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "parties_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "parties_type_check" CHECK ("type" IN ('VENDOR', 'CUSTOMER', 'TRANSPORTER')),
    CONSTRAINT "parties_mobile_check" CHECK ("mobile" ~ '^[6-9]\d{9}$'),
    CONSTRAINT "parties_pincode_check" CHECK ("pincode" IS NULL OR "pincode" ~ '^\d{6}$'),
    CONSTRAINT "parties_gstin_check" CHECK ("gstin" IS NULL OR "gstin" ~ '^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
    CONSTRAINT "parties_pan_check" CHECK ("pan" IS NULL OR "pan" ~ '^[A-Z]{5}\d{4}[A-Z]$'),
    CONSTRAINT "parties_credit_limit_check" CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0),
    CONSTRAINT "parties_payment_terms_days_check" CHECK ("payment_terms_days" >= 0),
    CONSTRAINT "parties_opening_balance_check" CHECK ("opening_balance" >= 0),
    CONSTRAINT "parties_opening_balance_side_check" CHECK ("opening_balance" = 0 OR "opening_balance_side" IN ('DR', 'CR'))
);

CREATE UNIQUE INDEX "parties_code_key" ON "parties"("code");
CREATE UNIQUE INDEX "uq_parties_gstin_type" ON "parties"("gstin", "type") WHERE "gstin" IS NOT NULL;
CREATE INDEX "idx_parties_type_active" ON "parties"("type", "is_active");
CREATE INDEX "idx_parties_mobile" ON "parties"("mobile");
CREATE INDEX "idx_parties_gstin" ON "parties"("gstin");
CREATE INDEX "idx_parties_pan" ON "parties"("pan");
CREATE INDEX "idx_parties_vendor_type" ON "parties"("vendor_type_id");
CREATE INDEX "idx_parties_name_trgm" ON "parties" USING gin ("name" gin_trgm_ops);

ALTER TABLE "parties"
  ADD CONSTRAINT "parties_vendor_type_id_fkey"
  FOREIGN KEY ("vendor_type_id") REFERENCES "vendor_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "party_bank_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "party_id" UUID NOT NULL,
    "account_holder" VARCHAR(160) NOT NULL,
    "bank_name" VARCHAR(120) NOT NULL,
    "branch" VARCHAR(120),
    "account_number_enc" TEXT NOT NULL,
    "account_last4" VARCHAR(4) NOT NULL,
    "ifsc" VARCHAR(11) NOT NULL,
    "upi_id" VARCHAR(120),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "party_bank_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "party_bank_accounts_ifsc_check" CHECK ("ifsc" ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
    CONSTRAINT "party_bank_accounts_last4_check" CHECK ("account_last4" ~ '^\d{4}$')
);

CREATE INDEX "idx_party_bank_accounts_party_id" ON "party_bank_accounts"("party_id");
CREATE UNIQUE INDEX "uq_party_bank_single_primary" ON "party_bank_accounts"("party_id") WHERE "is_primary" = true;

ALTER TABLE "party_bank_accounts"
  ADD CONSTRAINT "party_bank_accounts_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "party_vehicles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "party_id" UUID NOT NULL,
    "vehicle_number" VARCHAR(30) NOT NULL,
    "vehicle_type" VARCHAR(80),
    "driver_name" VARCHAR(120),
    "driver_mobile" VARCHAR(20),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "party_vehicles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "party_vehicles_driver_mobile_check" CHECK ("driver_mobile" IS NULL OR "driver_mobile" ~ '^[6-9]\d{9}$')
);

CREATE UNIQUE INDEX "uq_party_vehicles_party_number" ON "party_vehicles"("party_id", "vehicle_number");

ALTER TABLE "party_vehicles"
  ADD CONSTRAINT "party_vehicles_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "party_import_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" VARCHAR(20) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "attachment_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'UPLOADED',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
    "committed_rows" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committed_at" TIMESTAMPTZ(6),
    CONSTRAINT "party_import_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "party_import_batches_type_check" CHECK ("type" IN ('VENDOR', 'CUSTOMER')),
    CONSTRAINT "party_import_batches_status_check" CHECK ("status" IN ('UPLOADED', 'VALIDATED', 'COMMITTED', 'FAILED'))
);

CREATE INDEX "idx_party_import_batches_type_status" ON "party_import_batches"("type", "status");

CREATE TABLE "party_import_rows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "mapped" JSONB,
    "status" VARCHAR(20) NOT NULL,
    "errors" JSONB,
    "party_id" UUID,
    CONSTRAINT "party_import_rows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "party_import_rows_status_check" CHECK ("status" IN ('VALID', 'ERROR', 'DUPLICATE', 'COMMITTED'))
);

CREATE UNIQUE INDEX "uq_party_import_rows_batch_row" ON "party_import_rows"("batch_id", "row_number");
CREATE INDEX "idx_party_import_rows_batch_status" ON "party_import_rows"("batch_id", "status");

ALTER TABLE "party_import_rows"
  ADD CONSTRAINT "party_import_rows_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "party_import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "party_import_rows"
  ADD CONSTRAINT "party_import_rows_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
