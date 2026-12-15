-- M4: Excel Automation, Staging Tables, Mapping Templates, Aliases & Background Job Queue

-- CreateTable
CREATE TABLE "purchase_import_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_number" VARCHAR(40) NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file_count" INTEGER NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'UPLOADED',
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "purchase_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_files" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_id" UUID NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "attachment_id" UUID,
    "size_bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "mime_detected" VARCHAR(120) NOT NULL,
    "format" VARCHAR(16) NOT NULL,
    "sheet_count" INTEGER NOT NULL DEFAULT 0,
    "vendor_id" UUID,
    "template_id" UUID,
    "detected_header_info" JSONB,
    "status" VARCHAR(30) NOT NULL DEFAULT 'UPLOADED',
    "failure_code" VARCHAR(60),
    "failure_message" TEXT,
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "warning_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
    "imported_rows" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "uploaded_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_import_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "file_id" UUID NOT NULL,
    "sheet_name" VARCHAR(120) NOT NULL,
    "group_key" VARCHAR(200) NOT NULL,
    "vendor_id" UUID,
    "vendor_name_raw" VARCHAR(200),
    "purchase_date" DATE,
    "bill_number" VARCHAR(80),
    "bill_date" DATE,
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT_STAGED',
    "purchase_id" UUID,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "charges_add" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "charges_deduct" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round_off" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net_payable" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sheet_net_amount" DECIMAL(14,2),
    "charges" JSONB,
    "issues" JSONB,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "warning_count" INTEGER NOT NULL DEFAULT 0,
    "use_calculated_totals" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "rejected_by_id" UUID,
    "rejected_at" TIMESTAMPTZ(6),
    "reject_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_import_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_rows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" UUID,
    "file_id" UUID NOT NULL,
    "sheet_name" VARCHAR(120) NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw_data" JSONB NOT NULL,
    "mapped_data" JSONB NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'VALID',
    "issues" JSONB,
    "edited_by_id" UUID,
    "edited_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "purchase_import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_row_edits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "row_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "sheet_name" VARCHAR(120) NOT NULL,
    "row_number" INTEGER NOT NULL,
    "field" VARCHAR(60) NOT NULL,
    "old_value" JSONB,
    "new_value" JSONB,
    "edited_by_id" UUID,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_import_row_edits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_mapping_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(160) NOT NULL,
    "vendor_id" UUID,
    "sheet_name_pattern" VARCHAR(120),
    "header_row" INTEGER,
    "column_map" JSONB NOT NULL,
    "date_format" VARCHAR(40),
    "grouping_mode" VARCHAR(30) NOT NULL DEFAULT 'PER_ROW',
    "default_unit" VARCHAR(20),
    "rate_unit_default" VARCHAR(20),
    "vendor_source" VARCHAR(30) NOT NULL DEFAULT 'COLUMN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "usage_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_mapping_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_field_synonyms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "field_key" VARCHAR(40) NOT NULL,
    "synonym" VARCHAR(120) NOT NULL,
    "language" VARCHAR(16) NOT NULL DEFAULT 'EN',
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_field_synonyms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "party_id" UUID NOT NULL,
    "alias" VARCHAR(200) NOT NULL,
    "created_by_id" UUID,
    "created_from" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_aliases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "alias" VARCHAR(200) NOT NULL,
    "created_by_id" UUID,
    "created_from" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "run_after" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by" VARCHAR(120),
    "locked_at" TIMESTAMPTZ(6),
    "heartbeat_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_import_batches_batch_number_key" ON "purchase_import_batches"("batch_number");

-- CreateIndex
CREATE INDEX "idx_purchase_import_batches_uploader_date" ON "purchase_import_batches"("uploaded_by_id", "uploaded_at");

-- CreateIndex
CREATE INDEX "idx_purchase_import_batches_status" ON "purchase_import_batches"("status");

-- CreateIndex
CREATE INDEX "idx_purchase_import_files_sha256" ON "purchase_import_files"("sha256");

-- CreateIndex
CREATE INDEX "idx_purchase_import_files_batch_id" ON "purchase_import_files"("batch_id");

-- CreateIndex
CREATE INDEX "idx_purchase_import_files_status" ON "purchase_import_files"("status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_import_groups_purchase_id_key" ON "purchase_import_groups"("purchase_id");

-- CreateIndex
CREATE INDEX "idx_purchase_import_groups_file_status" ON "purchase_import_groups"("file_id", "status");

-- CreateIndex
CREATE INDEX "idx_purchase_import_groups_vendor_bill" ON "purchase_import_groups"("vendor_id", "bill_number");

-- CreateIndex
CREATE INDEX "idx_purchase_import_rows_file_status" ON "purchase_import_rows"("file_id", "status");

-- CreateIndex
CREATE INDEX "idx_purchase_import_rows_group_id" ON "purchase_import_rows"("group_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_import_rows_file_sheet_row" ON "purchase_import_rows"("file_id", "sheet_name", "row_number");

-- CreateIndex
CREATE INDEX "idx_purchase_import_row_edits_row_id" ON "purchase_import_row_edits"("row_id");

-- CreateIndex
CREATE INDEX "idx_purchase_import_row_edits_file_id" ON "purchase_import_row_edits"("file_id");

-- CreateIndex
CREATE INDEX "idx_import_mapping_templates_vendor_active" ON "import_mapping_templates"("vendor_id", "is_active");

-- CreateIndex
CREATE INDEX "idx_import_field_synonyms_synonym" ON "import_field_synonyms"("synonym");

-- CreateIndex
CREATE UNIQUE INDEX "uq_import_field_synonyms_key_synonym" ON "import_field_synonyms"("field_key", "synonym");

-- CreateIndex
CREATE UNIQUE INDEX "vendor_aliases_alias_key" ON "vendor_aliases"("alias");

-- CreateIndex
CREATE INDEX "idx_vendor_aliases_party_id" ON "vendor_aliases"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_aliases_alias_key" ON "product_aliases"("alias");

-- CreateIndex
CREATE INDEX "idx_product_aliases_product_id" ON "product_aliases"("product_id");

-- CreateIndex
CREATE INDEX "idx_background_jobs_status_run_after" ON "background_jobs"("status", "run_after");

-- AddForeignKey
ALTER TABLE "purchase_import_batches" ADD CONSTRAINT "purchase_import_batches_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_files" ADD CONSTRAINT "purchase_import_files_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "purchase_import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_files" ADD CONSTRAINT "purchase_import_files_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_files" ADD CONSTRAINT "purchase_import_files_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "import_mapping_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_files" ADD CONSTRAINT "purchase_import_files_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_groups" ADD CONSTRAINT "purchase_import_groups_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "purchase_import_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_groups" ADD CONSTRAINT "purchase_import_groups_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_groups" ADD CONSTRAINT "purchase_import_groups_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_groups" ADD CONSTRAINT "purchase_import_groups_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_groups" ADD CONSTRAINT "purchase_import_groups_rejected_by_id_fkey" FOREIGN KEY ("rejected_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_rows" ADD CONSTRAINT "purchase_import_rows_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "purchase_import_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_rows" ADD CONSTRAINT "purchase_import_rows_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "purchase_import_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_rows" ADD CONSTRAINT "purchase_import_rows_edited_by_id_fkey" FOREIGN KEY ("edited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_row_edits" ADD CONSTRAINT "purchase_import_row_edits_edited_by_id_fkey" FOREIGN KEY ("edited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_mapping_templates" ADD CONSTRAINT "import_mapping_templates_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_aliases" ADD CONSTRAINT "vendor_aliases_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_aliases" ADD CONSTRAINT "vendor_aliases_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_aliases" ADD CONSTRAINT "product_aliases_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_aliases" ADD CONSTRAINT "product_aliases_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M4 Check Constraints, Immutability Triggers, and IMP Voucher Series

ALTER TABLE "purchase_import_batches"
  ADD CONSTRAINT "chk_purchase_import_batches_count" CHECK ("file_count" >= 1),
  ADD CONSTRAINT "chk_purchase_import_batches_status" CHECK ("status" IN ('UPLOADED', 'PROCESSING', 'NEEDS_MAPPING', 'READY_FOR_REVIEW', 'PARTIALLY_APPROVED', 'COMPLETED', 'FAILED', 'CANCELLED'));

ALTER TABLE "purchase_import_files"
  ADD CONSTRAINT "chk_purchase_import_files_size" CHECK ("size_bytes" > 0),
  ADD CONSTRAINT "chk_purchase_import_files_format" CHECK ("format" IN ('XLSX', 'XLS', 'CSV')),
  ADD CONSTRAINT "chk_purchase_import_files_progress" CHECK ("progress_percent" >= 0 AND "progress_percent" <= 100),
  ADD CONSTRAINT "chk_purchase_import_files_status" CHECK ("status" IN ('UPLOADED', 'QUEUED', 'PROCESSING', 'NEEDS_MAPPING', 'READY_FOR_REVIEW', 'PARTIALLY_APPROVED', 'COMPLETED', 'FAILED', 'CANCELLED'));

ALTER TABLE "purchase_import_groups"
  ADD CONSTRAINT "chk_purchase_import_groups_status" CHECK ("status" IN ('DRAFT_STAGED', 'VALID', 'WARNING', 'ERROR', 'SKIPPED', 'REJECTED', 'IMPORTED', 'FAILED')),
  ADD CONSTRAINT "chk_purchase_import_groups_amounts" CHECK (
    "subtotal" >= 0 AND "charges_add" >= 0 AND "charges_deduct" >= 0
    AND "tax_total" >= 0 AND "net_payable" >= 0
    AND "round_off" >= -0.50 AND "round_off" <= 0.50
  );

ALTER TABLE "purchase_import_rows"
  ADD CONSTRAINT "chk_purchase_import_rows_status" CHECK ("status" IN ('VALID', 'WARNING', 'ERROR', 'SKIPPED_SUMMARY', 'SKIPPED_BLANK'));

ALTER TABLE "import_mapping_templates"
  ADD CONSTRAINT "chk_import_mapping_templates_grouping" CHECK ("grouping_mode" IN ('PER_ROW', 'BY_BILL_NUMBER', 'BY_VENDOR_DATE')),
  ADD CONSTRAINT "chk_import_mapping_templates_vendor_source" CHECK ("vendor_source" IN ('COLUMN', 'SHEET_HEADER_BLOCK', 'FILE_VENDOR', 'SHEET_NAME', 'FILE_NAME'));

ALTER TABLE "background_jobs"
  ADD CONSTRAINT "chk_background_jobs_status" CHECK ("status" IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'));

-- Guard 1: raw_data on purchase_import_rows is immutable once inserted
CREATE OR REPLACE FUNCTION prevent_import_row_raw_data_mutation()
RETURNS trigger AS $$
BEGIN
  IF NEW."raw_data" IS DISTINCT FROM OLD."raw_data" THEN
    RAISE EXCEPTION 'raw_data on purchase_import_rows is immutable and cannot be modified' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_purchase_import_rows_raw_immutable
BEFORE UPDATE ON "purchase_import_rows"
FOR EACH ROW EXECUTE FUNCTION prevent_import_row_raw_data_mutation();

-- Guard 2: purchase_import_row_edits is append-only (no UPDATE, DELETE, or TRUNCATE)
CREATE OR REPLACE FUNCTION prevent_import_row_edits_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'purchase_import_row_edits is append-only; UPDATE and DELETE are forbidden' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_purchase_import_row_edits_append_only
BEFORE UPDATE OR DELETE ON "purchase_import_row_edits"
FOR EACH ROW EXECUTE FUNCTION prevent_import_row_edits_mutation();

CREATE OR REPLACE FUNCTION prevent_import_row_edits_truncate()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE on purchase_import_row_edits is forbidden' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_purchase_import_row_edits_no_truncate
BEFORE TRUNCATE ON "purchase_import_row_edits"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_import_row_edits_truncate();

-- Extend next_voucher_number allowlist to include IMP (Purchase Import Batch series)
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
  ELSIF p_code IN ('JRN', 'PUR', 'PRT', 'IMP', 'INV', 'RCT', 'PAY', 'EXP', 'PKP', 'JV', 'CV', 'CN', 'DN') THEN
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
