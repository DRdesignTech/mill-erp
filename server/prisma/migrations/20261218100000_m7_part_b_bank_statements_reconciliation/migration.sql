-- M7 Part B: Bank Statements, Statement Rows, Row Edits, Matches, Templates, Party Aliases & Events

-- 1. Update next_voucher_number() to support BST (Bank Statement)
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
    'DSP', 'TRF', 'ADJ', 'OPS', 'CRN', 'DBN', 'SRT', 'BST',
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

  RETURN v_prefix || LPAD(v_num::TEXT, v_pad, '0');
END;
$$ LANGUAGE plpgsql;

-- 2. bank_statement_templates
CREATE TABLE "bank_statement_templates" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "company_bank_account_id" UUID,
  "bank_name" VARCHAR(120),
  "name" VARCHAR(120) NOT NULL,
  "column_mapping" JSONB NOT NULL,
  "header_row_index" INTEGER,
  "date_format" VARCHAR(20) NOT NULL DEFAULT 'DMY',
  "skip_patterns" JSONB,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "bank_statement_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_statement_templates_company_bank_account_id_fkey"
    FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_statement_templates_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "idx_bank_stmt_templates_acct" ON "bank_statement_templates"("company_bank_account_id", "is_active");

-- 3. bank_statements
CREATE TABLE "bank_statements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "statement_number" VARCHAR(40) NOT NULL,
  "company_bank_account_id" UUID NOT NULL,
  "original_name" VARCHAR(255) NOT NULL,
  "storage_key" VARCHAR(255) NOT NULL,
  "attachment_id" UUID,
  "size_bytes" INTEGER NOT NULL,
  "sha256" VARCHAR(64) NOT NULL,
  "format" VARCHAR(20) NOT NULL,
  "mime_detected" VARCHAR(120) NOT NULL,
  "period_from" DATE,
  "period_to" DATE,
  "opening_balance" DECIMAL(14,2),
  "closing_balance" DECIMAL(14,2),
  "status" VARCHAR(30) NOT NULL DEFAULT 'QUEUED',
  "failure_code" VARCHAR(60),
  "failure_message" TEXT,
  "total_rows" INTEGER NOT NULL DEFAULT 0,
  "matched_rows" INTEGER NOT NULL DEFAULT 0,
  "unmatched_rows" INTEGER NOT NULL DEFAULT 0,
  "ignored_rows" INTEGER NOT NULL DEFAULT 0,
  "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
  "header_info" JSONB,
  "balance_check_passed" BOOLEAN NOT NULL DEFAULT true,
  "balance_check_message" TEXT,
  "template_id" UUID,
  "uploaded_by_id" UUID,
  "committed_by_id" UUID,
  "committed_at" TIMESTAMPTZ(6),
  "discarded_by_id" UUID,
  "discarded_at" TIMESTAMPTZ(6),
  "discard_reason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "bank_statements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_bank_statements_size" CHECK ("size_bytes" > 0),
  CONSTRAINT "chk_bank_statements_format" CHECK ("format" IN ('XLSX', 'XLS', 'CSV', 'PDF')),
  CONSTRAINT "chk_bank_statements_status" CHECK ("status" IN (
    'QUEUED', 'PROCESSING', 'NEEDS_MAPPING', 'NEEDS_REVIEW', 'READY_FOR_MATCHING',
    'MATCHING_IN_PROGRESS', 'COMMITTED', 'DISCARDED', 'FAILED'
  )),
  CONSTRAINT "bank_statements_company_bank_account_id_fkey"
    FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "bank_statements_attachment_id_fkey"
    FOREIGN KEY ("attachment_id") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_statements_template_id_fkey"
    FOREIGN KEY ("template_id") REFERENCES "bank_statement_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_statements_uploaded_by_id_fkey"
    FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "bank_statements_committed_by_id_fkey"
    FOREIGN KEY ("committed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "bank_statements_discarded_by_id_fkey"
    FOREIGN KEY ("discarded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "bank_statements_statement_number_key" ON "bank_statements"("statement_number");
CREATE INDEX "idx_bank_statements_acct_period" ON "bank_statements"("company_bank_account_id", "period_to");
CREATE INDEX "idx_bank_statements_sha256" ON "bank_statements"("sha256");
CREATE INDEX "idx_bank_statements_status" ON "bank_statements"("status");

-- 4. bank_statement_rows
CREATE TABLE "bank_statement_rows" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "statement_id" UUID NOT NULL,
  "row_number" INTEGER NOT NULL,
  "txn_date" DATE NOT NULL,
  "value_date" DATE,
  "description" TEXT NOT NULL,
  "raw_reference" TEXT,
  "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "running_balance" DECIMAL(14,2),
  "amount" DECIMAL(14,2) NOT NULL,
  "direction" VARCHAR(4) NOT NULL,
  "raw_data" JSONB NOT NULL,
  "extracted_refs" JSONB NOT NULL,
  "row_hash" VARCHAR(64) NOT NULL,
  "is_duplicate_row" BOOLEAN NOT NULL DEFAULT false,
  "duplicate_of_row_id" UUID,
  "match_status" VARCHAR(30) NOT NULL DEFAULT 'UNMATCHED',
  "ignore_reason" TEXT,
  "suggested_party_id" UUID,
  "suggestion_note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "bank_statement_rows_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_bank_statement_rows_amounts" CHECK (
    "debit" >= 0 AND "credit" >= 0 AND "amount" > 0
    AND (("debit" > 0 AND "credit" = 0 AND "direction" = 'DR') OR ("credit" > 0 AND "debit" = 0 AND "direction" = 'CR'))
  ),
  CONSTRAINT "chk_bank_statement_rows_status" CHECK ("match_status" IN ('UNMATCHED', 'SUGGESTED', 'MATCHED', 'IGNORED', 'VOUCHER_CREATED')),
  CONSTRAINT "bank_statement_rows_statement_id_fkey"
    FOREIGN KEY ("statement_id") REFERENCES "bank_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "bank_statement_rows_suggested_party_id_fkey"
    FOREIGN KEY ("suggested_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "uq_bank_statement_rows_stmt_row" ON "bank_statement_rows"("statement_id", "row_number");
CREATE INDEX "idx_bank_statement_rows_stmt_status" ON "bank_statement_rows"("statement_id", "match_status");
CREATE INDEX "idx_bank_statement_rows_txn_date" ON "bank_statement_rows"("txn_date");
CREATE INDEX "idx_bank_statement_rows_row_hash" ON "bank_statement_rows"("row_hash");
CREATE INDEX "idx_bank_statement_rows_refs_gin" ON "bank_statement_rows" USING GIN ("extracted_refs");

CREATE OR REPLACE FUNCTION prevent_bank_row_raw_data_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD."raw_data" IS DISTINCT FROM NEW."raw_data" THEN
    RAISE EXCEPTION 'bank_statement_rows.raw_data is immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_bank_statement_rows_raw_immutable
BEFORE UPDATE ON "bank_statement_rows"
FOR EACH ROW EXECUTE FUNCTION prevent_bank_row_raw_data_mutation();

-- 5. bank_statement_row_edits (append-only)
CREATE TABLE "bank_statement_row_edits" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "row_id" UUID NOT NULL,
  "edited_by_id" UUID,
  "edited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "field_name" VARCHAR(60) NOT NULL,
  "old_value" TEXT,
  "new_value" TEXT,
  "reason" TEXT NOT NULL,
  CONSTRAINT "bank_statement_row_edits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_statement_row_edits_row_id_fkey"
    FOREIGN KEY ("row_id") REFERENCES "bank_statement_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "bank_statement_row_edits_edited_by_id_fkey"
    FOREIGN KEY ("edited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "idx_bank_statement_row_edits_row" ON "bank_statement_row_edits"("row_id", "edited_at");

CREATE OR REPLACE FUNCTION prevent_bank_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'bank statement audit tables are append-only; UPDATE and DELETE are forbidden' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_bank_statement_row_edits_append_only
BEFORE UPDATE OR DELETE ON "bank_statement_row_edits"
FOR EACH ROW EXECUTE FUNCTION prevent_bank_audit_mutation();

-- 6. bank_matches & bank_match_lines
CREATE TABLE "bank_matches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "statement_id" UUID NOT NULL,
  "company_bank_account_id" UUID NOT NULL,
  "match_type" VARCHAR(20) NOT NULL,
  "confidence" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "status" VARCHAR(20) NOT NULL DEFAULT 'SUGGESTED',
  "reason" TEXT,
  "matched_by_id" UUID,
  "approved_by_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "rejected_by_id" UUID,
  "rejected_at" TIMESTAMPTZ(6),
  "unmatched_by_id" UUID,
  "unmatched_at" TIMESTAMPTZ(6),
  "unmatch_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "bank_matches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_bank_matches_type" CHECK ("match_type" IN ('AUTO_EXACT', 'AUTO_RULE', 'MANUAL', 'BULK')),
  CONSTRAINT "chk_bank_matches_status" CHECK ("status" IN ('SUGGESTED', 'APPROVED', 'REJECTED', 'UNMATCHED')),
  CONSTRAINT "bank_matches_statement_id_fkey"
    FOREIGN KEY ("statement_id") REFERENCES "bank_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "bank_matches_company_bank_account_id_fkey"
    FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "bank_matches_matched_by_id_fkey"
    FOREIGN KEY ("matched_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_matches_approved_by_id_fkey"
    FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_matches_rejected_by_id_fkey"
    FOREIGN KEY ("rejected_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_matches_unmatched_by_id_fkey"
    FOREIGN KEY ("unmatched_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "idx_bank_matches_stmt_status" ON "bank_matches"("statement_id", "status");
CREATE INDEX "idx_bank_matches_acct_status" ON "bank_matches"("company_bank_account_id", "status");

CREATE TABLE "bank_match_lines" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "match_id" UUID NOT NULL,
  "side" VARCHAR(10) NOT NULL,
  "bank_row_id" UUID,
  "book_entity_type" VARCHAR(30),
  "book_entity_id" UUID,
  "amount" DECIMAL(14,2) NOT NULL,
  "is_approved" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "bank_match_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_bank_match_lines_side" CHECK (
    ("side" = 'BANK' AND "bank_row_id" IS NOT NULL AND "book_entity_id" IS NULL)
    OR ("side" = 'BOOK' AND "bank_row_id" IS NULL AND "book_entity_id" IS NOT NULL AND "book_entity_type" IN ('RECEIPT', 'PAYMENT', 'EXPENSE', 'JOURNAL_ENTRY'))
  ),
  CONSTRAINT "chk_bank_match_lines_amount" CHECK ("amount" > 0),
  CONSTRAINT "bank_match_lines_match_id_fkey"
    FOREIGN KEY ("match_id") REFERENCES "bank_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "bank_match_lines_bank_row_id_fkey"
    FOREIGN KEY ("bank_row_id") REFERENCES "bank_statement_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "idx_bank_match_lines_match" ON "bank_match_lines"("match_id");
CREATE INDEX "idx_bank_match_lines_bank_row" ON "bank_match_lines"("bank_row_id");
CREATE INDEX "idx_bank_match_lines_book_item" ON "bank_match_lines"("book_entity_type", "book_entity_id");

-- Enforce 1-to-1 / many-to-many non-overlapping APPROVED matches at DB level
CREATE UNIQUE INDEX "uq_bank_match_lines_approved_bank_row"
  ON "bank_match_lines"("bank_row_id")
  WHERE "is_approved" = true AND "bank_row_id" IS NOT NULL;
CREATE UNIQUE INDEX "uq_bank_match_lines_approved_book_item"
  ON "bank_match_lines"("book_entity_type", "book_entity_id")
  WHERE "is_approved" = true AND "book_entity_id" IS NOT NULL;

-- 7. bank_party_aliases
CREATE TABLE "bank_party_aliases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "alias_text" VARCHAR(160) NOT NULL,
  "alias_norm" VARCHAR(160) NOT NULL,
  "party_id" UUID NOT NULL,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_party_aliases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_party_aliases_party_id_fkey"
    FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "bank_party_aliases_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "bank_party_aliases_alias_norm_key" ON "bank_party_aliases"("alias_norm");
CREATE INDEX "idx_bank_party_aliases_party" ON "bank_party_aliases"("party_id");

-- 8. bank_match_events (append-only)
CREATE TABLE "bank_match_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "match_id" UUID,
  "row_id" UUID,
  "statement_id" UUID,
  "event_type" VARCHAR(40) NOT NULL,
  "actor_id" UUID,
  "details" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_match_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_match_events_match_id_fkey"
    FOREIGN KEY ("match_id") REFERENCES "bank_matches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_match_events_row_id_fkey"
    FOREIGN KEY ("row_id") REFERENCES "bank_statement_rows"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_match_events_statement_id_fkey"
    FOREIGN KEY ("statement_id") REFERENCES "bank_statements"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "bank_match_events_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "idx_bank_match_events_stmt" ON "bank_match_events"("statement_id", "created_at");
CREATE INDEX "idx_bank_match_events_match" ON "bank_match_events"("match_id");

CREATE TRIGGER trg_bank_match_events_append_only
BEFORE UPDATE OR DELETE ON "bank_match_events"
FOR EACH ROW EXECUTE FUNCTION prevent_bank_audit_mutation();
