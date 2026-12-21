-- Fix 1: Ensure trg_stock_balances_non_negative executes AFTER INSERT OR UPDATE
-- so UPSERT (INSERT ... ON CONFLICT DO UPDATE) resolves the final persisted balance before validation.
DROP TRIGGER IF EXISTS "trg_stock_balances_non_negative" ON "stock_balances";

CREATE TRIGGER "trg_stock_balances_non_negative"
AFTER INSERT OR UPDATE ON "stock_balances"
FOR EACH ROW EXECUTE FUNCTION enforce_stock_balance_non_negative();

-- Fix 2: Normalize both whitespace AND hyphens when comparing active vehicle numbers.
CREATE OR REPLACE FUNCTION enforce_pickup_active_vehicle_uniqueness()
RETURNS TRIGGER AS $$
DECLARE
  v_norm_vehicle TEXT;
  v_enforce BOOLEAN := true;
  v_setting JSONB;
BEGIN
  IF NEW."status" NOT IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT') THEN
    RETURN NEW;
  END IF;

  v_norm_vehicle := UPPER(REGEXP_REPLACE(COALESCE(btrim(NEW."vehicle_number"), ''), '[\s-]+', '', 'g'));
  IF v_norm_vehicle = '' THEN
    RETURN NEW;
  END IF;

  SELECT "value" INTO v_setting FROM "app_settings" WHERE "key" = 'pickups';
  IF v_setting IS NOT NULL AND (v_setting ? 'enforceVehicleSingleActive') THEN
    v_enforce := COALESCE((v_setting ->> 'enforceVehicleSingleActive')::BOOLEAN, true);
  END IF;

  IF v_enforce THEN
    PERFORM pg_advisory_xact_lock(hashtext('pickup_vehicle_' || v_norm_vehicle));
    IF EXISTS (
      SELECT 1 FROM "pickups" p
      WHERE p."id" <> NEW."id"
        AND p."status" IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT')
        AND UPPER(REGEXP_REPLACE(COALESCE(btrim(p."vehicle_number"), ''), '[\s-]+', '', 'g')) = v_norm_vehicle
    ) THEN
      RAISE EXCEPTION 'VEHICLE_ALREADY_ON_ACTIVE_PICKUP: vehicle=%', NEW."vehicle_number"
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
