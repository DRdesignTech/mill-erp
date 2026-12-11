-- Migration 3: Number series (+ atomic next_voucher_number), app_settings, idempotency_keys
CREATE TABLE "number_series" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "financial_year" VARCHAR(10) NOT NULL,
    "prefix" VARCHAR(30) NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "padding" INTEGER NOT NULL DEFAULT 4,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "number_series_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "number_series_last_number_check" CHECK ("last_number" >= 0),
    CONSTRAINT "number_series_padding_check" CHECK ("padding" BETWEEN 1 AND 10)
);

CREATE TABLE "app_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "app_settings_version_check" CHECK ("version" >= 1)
);

CREATE TABLE "idempotency_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(128) NOT NULL,
    "user_id" UUID NOT NULL,
    "method" VARCHAR(10) NOT NULL,
    "path" VARCHAR(255) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_body" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uq_number_series_code_fy" ON "number_series"("code", "financial_year");
CREATE UNIQUE INDEX "app_settings_key_key" ON "app_settings"("key");
CREATE UNIQUE INDEX "uq_idempotency_key_user" ON "idempotency_keys"("key", "user_id");

ALTER TABLE "app_settings"
  ADD CONSTRAINT "app_settings_updated_by_id_fkey"
  FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "idempotency_keys"
  ADD CONSTRAINT "idempotency_keys_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Helper: returns Indian financial year label (April-March) in IST, e.g., '26-27'
CREATE OR REPLACE FUNCTION financial_year_label(p_ts TIMESTAMPTZ DEFAULT NOW())
RETURNS VARCHAR(10) AS $$
DECLARE
  v_ist TIMESTAMP;
  v_year INT;
  v_month INT;
  v_start_year INT;
BEGIN
  v_ist := p_ts AT TIME ZONE 'Asia/Kolkata';
  v_year := EXTRACT(YEAR FROM v_ist)::INT;
  v_month := EXTRACT(MONTH FROM v_ist)::INT;
  IF v_month >= 4 THEN
    v_start_year := v_year;
  ELSE
    v_start_year := v_year - 1;
  END IF;
  RETURN LPAD((v_start_year % 100)::TEXT, 2, '0') || '-' || LPAD(((v_start_year + 1) % 100)::TEXT, 2, '0');
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Concurrency-safe voucher number generator (must be called inside caller's transaction)
CREATE OR REPLACE FUNCTION next_voucher_number(p_code VARCHAR, p_financial_year VARCHAR)
RETURNS TEXT AS $$
DECLARE
  v_row "number_series"%ROWTYPE;
  v_next INT;
BEGIN
  SELECT * INTO v_row
  FROM "number_series"
  WHERE "code" = p_code AND "financial_year" = p_financial_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Number series not configured for code=% and financial_year=%', p_code, p_financial_year;
  END IF;

  v_next := v_row."last_number" + 1;

  UPDATE "number_series"
  SET "last_number" = v_next,
      "updated_at" = NOW()
  WHERE "id" = v_row."id";

  RETURN v_row."prefix" || LPAD(v_next::TEXT, v_row."padding", '0');
END;
$$ LANGUAGE plpgsql;
