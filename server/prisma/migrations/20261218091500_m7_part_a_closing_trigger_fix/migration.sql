-- Allow CLOSING entries (and REVERSAL of CLOSING entries when reopening) to post on or before lock_date
-- while continuing to reject all regular vouchers on locked dates.
CREATE OR REPLACE FUNCTION enforce_journal_entry_rules()
RETURNS trigger AS $$
DECLARE
  v_fy_start DATE;
  v_fy_end DATE;
  v_fy_closed BOOLEAN;
  v_lock_date DATE;
  v_target_rev UUID;
  v_target_voucher_type VARCHAR(30);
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
    IF NEW."voucher_type" <> 'CLOSING' THEN
      IF NEW."voucher_type" = 'REVERSAL' AND NEW."reverses_entry_id" IS NOT NULL THEN
        SELECT "voucher_type" INTO v_target_voucher_type
        FROM "journal_entries"
        WHERE "id" = NEW."reverses_entry_id";
      END IF;

      IF v_target_voucher_type IS DISTINCT FROM 'CLOSING' THEN
        RAISE EXCEPTION 'PERIOD_LOCKED: entry_date % is on or before lock_date %', NEW."entry_date", v_lock_date USING ERRCODE = 'P0001';
      END IF;
    END IF;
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
