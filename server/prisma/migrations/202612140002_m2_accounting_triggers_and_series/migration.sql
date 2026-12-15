-- M2 Step 2: Immutability triggers, deferred double-entry constraint triggers, control-party checks, and JRN/CV series

-- 1. Immutability: forbid UPDATE, DELETE, and TRUNCATE on journal_entries and journal_lines
CREATE OR REPLACE FUNCTION prevent_journal_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Journal entries and lines are immutable; post a reversing entry instead' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_immutable
BEFORE UPDATE OR DELETE ON "journal_entries"
FOR EACH ROW EXECUTE FUNCTION prevent_journal_mutation();

CREATE TRIGGER trg_journal_lines_immutable
BEFORE UPDATE OR DELETE ON "journal_lines"
FOR EACH ROW EXECUTE FUNCTION prevent_journal_mutation();

CREATE OR REPLACE FUNCTION prevent_journal_truncate()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE on % is forbidden; ledger tables are immutable', TG_TABLE_NAME USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_no_truncate
BEFORE TRUNCATE ON "journal_entries"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_journal_truncate();

CREATE TRIGGER trg_journal_lines_no_truncate
BEFORE TRUNCATE ON "journal_lines"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_journal_truncate();

-- 2. Journal entry pre-insert validation: FY date bounds, lock date, and non-chaining reversal check
CREATE OR REPLACE FUNCTION enforce_journal_entry_rules()
RETURNS trigger AS $$
DECLARE
  v_fy_start DATE;
  v_fy_end DATE;
  v_fy_closed BOOLEAN;
  v_lock_date DATE;
  v_target_rev UUID;
BEGIN
  SELECT "start_date", "end_date", "is_closed"
  INTO v_fy_start, v_fy_end, v_fy_closed
  FROM "financial_years"
  WHERE "id" = NEW."financial_year_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial year % does not exist', NEW."financial_year_id" USING ERRCODE = 'P0001';
  END IF;

  IF NEW."entry_date" < v_fy_start OR NEW."entry_date" > v_fy_end THEN
    RAISE EXCEPTION 'Entry date % falls outside financial year (% to %)', NEW."entry_date", v_fy_start, v_fy_end USING ERRCODE = 'P0001';
  END IF;

  IF v_fy_closed THEN
    RAISE EXCEPTION 'Financial year is closed' USING ERRCODE = 'P0001';
  END IF;

  SELECT "lock_date" INTO v_lock_date
  FROM "accounting_settings"
  WHERE "singleton_key" = 'DEFAULT';

  IF v_lock_date IS NOT NULL AND NEW."entry_date" <= v_lock_date THEN
    RAISE EXCEPTION 'PERIOD_LOCKED: entry_date % is on or before lock_date %', NEW."entry_date", v_lock_date USING ERRCODE = 'P0001';
  END IF;

  IF NEW."reverses_entry_id" IS NOT NULL THEN
    SELECT "reverses_entry_id" INTO v_target_rev
    FROM "journal_entries"
    WHERE "id" = NEW."reverses_entry_id";

    IF v_target_rev IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot reverse a reversal entry (%)' , NEW."reverses_entry_id" USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_rules
BEFORE INSERT ON "journal_entries"
FOR EACH ROW EXECUTE FUNCTION enforce_journal_entry_rules();

-- 3. Control-account party consistency on journal_lines BEFORE INSERT
CREATE OR REPLACE FUNCTION enforce_journal_line_control_party()
RETURNS trigger AS $$
DECLARE
  v_control_type VARCHAR;
BEGIN
  SELECT "control_type" INTO v_control_type
  FROM "accounts"
  WHERE "id" = NEW."account_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account % does not exist', NEW."account_id" USING ERRCODE = 'P0001';
  END IF;

  IF v_control_type IN ('DEBTORS', 'CREDITORS') AND NEW."party_id" IS NULL THEN
    RAISE EXCEPTION 'PARTY_REQUIRED: party_id is required on control account %', NEW."account_id" USING ERRCODE = 'P0001';
  END IF;

  IF v_control_type = 'NONE' AND NEW."party_id" IS NOT NULL THEN
    RAISE EXCEPTION 'PARTY_NOT_ALLOWED: party_id is only allowed on control accounts (account %)', NEW."account_id" USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_lines_control_party
BEFORE INSERT ON "journal_lines"
FOR EACH ROW EXECUTE FUNCTION enforce_journal_line_control_party();

-- 4. Deferred constraint trigger enforcing balanced entries (>= 2 lines, SUM(debit) = SUM(credit) = total_amount > 0)
CREATE OR REPLACE FUNCTION verify_journal_entry_balanced(p_entry_id UUID)
RETURNS VOID AS $$
DECLARE
  v_line_count INTEGER;
  v_total_debit NUMERIC(14,2);
  v_total_credit NUMERIC(14,2);
  v_header_total NUMERIC(14,2);
BEGIN
  SELECT "total_amount" INTO v_header_total
  FROM "journal_entries"
  WHERE "id" = p_entry_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COUNT(*), COALESCE(SUM("debit"), 0), COALESCE(SUM("credit"), 0)
  INTO v_line_count, v_total_debit, v_total_credit
  FROM "journal_lines"
  WHERE "entry_id" = p_entry_id;

  IF v_line_count < 2 THEN
    RAISE EXCEPTION 'UNBALANCED_ENTRY: Journal entry % must have at least 2 lines (found %)', p_entry_id, v_line_count USING ERRCODE = 'P0001';
  END IF;

  IF v_total_debit <= 0 OR v_total_debit <> v_total_credit THEN
    RAISE EXCEPTION 'UNBALANCED_ENTRY: Journal entry % debit (%) != credit (%)', p_entry_id, v_total_debit, v_total_credit USING ERRCODE = 'P0001';
  END IF;

  IF v_header_total <> v_total_debit THEN
    RAISE EXCEPTION 'UNBALANCED_ENTRY: Journal entry % total_amount (%) != line sum (%)', p_entry_id, v_header_total, v_total_debit USING ERRCODE = 'P0001';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_fn_check_entry_balanced_on_entry()
RETURNS trigger AS $$
BEGIN
  PERFORM verify_journal_entry_balanced(NEW."id");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_fn_check_entry_balanced_on_line()
RETURNS trigger AS $$
BEGIN
  PERFORM verify_journal_entry_balanced(NEW."entry_id");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_journal_entries_balanced_commit
AFTER INSERT ON "journal_entries"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_fn_check_entry_balanced_on_entry();

CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced_commit
AFTER INSERT ON "journal_lines"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_fn_check_entry_balanced_on_line();

-- 5. Extend next_voucher_number to include JRN and CV accounting series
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
  ELSIF p_code IN ('JRN', 'PUR', 'INV', 'RCT', 'PAY', 'EXP', 'PKP', 'JV', 'CV', 'CN', 'DN') THEN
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
