-- M2 Step 1: Chart of accounts, financial years, accounting settings, journal entries and lines

CREATE TABLE "account_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "nature" VARCHAR(20) NOT NULL,
    "parent_group_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "account_groups_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_groups_nature_check" CHECK ("nature" IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'))
);
CREATE UNIQUE INDEX "account_groups_code_key" ON "account_groups"("code");
CREATE UNIQUE INDEX "account_groups_name_key" ON "account_groups"("name");
CREATE INDEX "idx_account_groups_nature" ON "account_groups"("nature");
ALTER TABLE "account_groups"
  ADD CONSTRAINT "account_groups_parent_group_id_fkey"
  FOREIGN KEY ("parent_group_id") REFERENCES "account_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "group_id" UUID NOT NULL,
    "parent_id" UUID,
    "control_type" VARCHAR(20) NOT NULL DEFAULT 'NONE',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "allow_manual_posting" BOOLEAN NOT NULL DEFAULT false,
    "company_bank_account_id" UUID,
    "normal_side" VARCHAR(10) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accounts_control_type_check" CHECK ("control_type" IN ('NONE', 'DEBTORS', 'CREDITORS')),
    CONSTRAINT "accounts_normal_side_check" CHECK ("normal_side" IN ('DEBIT', 'CREDIT'))
);
CREATE UNIQUE INDEX "accounts_code_key" ON "accounts"("code");
CREATE UNIQUE INDEX "accounts_company_bank_account_id_key" ON "accounts"("company_bank_account_id");
CREATE INDEX "idx_accounts_group_id" ON "accounts"("group_id");
CREATE INDEX "idx_accounts_control_type" ON "accounts"("control_type");
CREATE INDEX "idx_accounts_name_trgm" ON "accounts" USING gin ("name" gin_trgm_ops);
ALTER TABLE "accounts"
  ADD CONSTRAINT "accounts_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "account_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "accounts"
  ADD CONSTRAINT "accounts_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "accounts"
  ADD CONSTRAINT "accounts_company_bank_account_id_fkey"
  FOREIGN KEY ("company_bank_account_id") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "financial_years" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" VARCHAR(16) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "is_closed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "financial_years_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "financial_years_dates_check" CHECK ("start_date" < "end_date")
);
CREATE UNIQUE INDEX "financial_years_label_key" ON "financial_years"("label");

CREATE TABLE "accounting_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "singleton_key" VARCHAR(20) NOT NULL DEFAULT 'DEFAULT',
    "lock_date" DATE,
    "opening_balance_account_id" UUID,
    "round_off_account_id" UUID,
    "opening_balances_posted_at" TIMESTAMPTZ(6),
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "accounting_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accounting_settings_singleton_check" CHECK ("singleton_key" = 'DEFAULT')
);
CREATE UNIQUE INDEX "accounting_settings_singleton_key_key" ON "accounting_settings"("singleton_key");
ALTER TABLE "accounting_settings"
  ADD CONSTRAINT "accounting_settings_opening_balance_account_id_fkey"
  FOREIGN KEY ("opening_balance_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "accounting_settings"
  ADD CONSTRAINT "accounting_settings_round_off_account_id_fkey"
  FOREIGN KEY ("round_off_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entry_number" VARCHAR(40) NOT NULL,
    "entry_date" DATE NOT NULL,
    "financial_year_id" UUID NOT NULL,
    "voucher_type" VARCHAR(30) NOT NULL,
    "source_type" VARCHAR(40),
    "source_id" VARCHAR(80),
    "source_number" VARCHAR(40),
    "narration" TEXT NOT NULL,
    "posting_key" VARCHAR(160) NOT NULL,
    "reverses_entry_id" UUID,
    "posted_by_id" UUID,
    "posted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "total_amount" DECIMAL(14,2) NOT NULL,
    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "journal_entries_voucher_type_check" CHECK ("voucher_type" IN (
      'MANUAL_JOURNAL', 'CONTRA', 'OPENING_BALANCE',
      'PURCHASE', 'PURCHASE_RETURN', 'SALES_INVOICE', 'SALES_RETURN',
      'RECEIPT', 'PAYMENT', 'EXPENSE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REVERSAL'
    )),
    CONSTRAINT "journal_entries_total_amount_check" CHECK ("total_amount" > 0)
);
CREATE UNIQUE INDEX "journal_entries_entry_number_key" ON "journal_entries"("entry_number");
CREATE UNIQUE INDEX "journal_entries_posting_key_key" ON "journal_entries"("posting_key");
CREATE UNIQUE INDEX "journal_entries_reverses_entry_id_key" ON "journal_entries"("reverses_entry_id");
CREATE INDEX "idx_journal_entries_entry_date" ON "journal_entries"("entry_date", "id");
CREATE INDEX "idx_journal_entries_source" ON "journal_entries"("source_type", "source_id");
CREATE INDEX "idx_journal_entries_fy_id" ON "journal_entries"("financial_year_id");
ALTER TABLE "journal_entries"
  ADD CONSTRAINT "journal_entries_financial_year_id_fkey"
  FOREIGN KEY ("financial_year_id") REFERENCES "financial_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_entries"
  ADD CONSTRAINT "journal_entries_reverses_entry_id_fkey"
  FOREIGN KEY ("reverses_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_entries"
  ADD CONSTRAINT "journal_entries_posted_by_id_fkey"
  FOREIGN KEY ("posted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entry_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "party_id" UUID,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "narration" TEXT,
    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "journal_lines_line_no_check" CHECK ("line_no" >= 1),
    CONSTRAINT "journal_lines_side_check" CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0) <> ("credit" = 0))
);
CREATE UNIQUE INDEX "uq_journal_lines_entry_line_no" ON "journal_lines"("entry_id", "line_no");
CREATE INDEX "idx_journal_lines_account_entry" ON "journal_lines"("account_id", "entry_id", "id");
CREATE INDEX "idx_journal_lines_party_account_entry" ON "journal_lines"("party_id", "account_id", "entry_id");
ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_entry_id_fkey"
  FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
