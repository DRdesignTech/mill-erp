-- M1 Step 4: company_bank_accounts

CREATE TABLE "company_bank_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "label" VARCHAR(120) NOT NULL,
    "bank_name" VARCHAR(120) NOT NULL,
    "branch" VARCHAR(120),
    "account_number_enc" TEXT NOT NULL,
    "account_last4" VARCHAR(4) NOT NULL,
    "ifsc" VARCHAR(11) NOT NULL,
    "upi_id" VARCHAR(120),
    "account_type" VARCHAR(20) NOT NULL,
    "opening_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "opening_balance_side" VARCHAR(4),
    "opening_balance_date" TIMESTAMPTZ(6),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "company_bank_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "company_bank_accounts_ifsc_check" CHECK ("ifsc" ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
    CONSTRAINT "company_bank_accounts_last4_check" CHECK ("account_last4" ~ '^\d{4}$'),
    CONSTRAINT "company_bank_accounts_type_check" CHECK ("account_type" IN ('CURRENT', 'SAVINGS', 'CASH_CREDIT')),
    CONSTRAINT "company_bank_accounts_opening_balance_check" CHECK ("opening_balance" >= 0),
    CONSTRAINT "company_bank_accounts_opening_side_check" CHECK ("opening_balance" = 0 OR "opening_balance_side" IN ('DR', 'CR'))
);

CREATE UNIQUE INDEX "uq_company_bank_single_default" ON "company_bank_accounts"(("is_default")) WHERE "is_default" = true;
