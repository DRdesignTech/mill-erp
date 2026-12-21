-- AlterTable
ALTER TABLE "purchase_return_lines" ADD COLUMN     "warehouse_id" UUID;

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "movement_date" DATE NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity_kg" DECIMAL(14,3) NOT NULL,
    "movement_type" VARCHAR(30) NOT NULL,
    "entered_quantity" DECIMAL(14,3) NOT NULL,
    "entered_unit" VARCHAR(20) NOT NULL,
    "source_type" VARCHAR(30) NOT NULL,
    "source_id" UUID NOT NULL,
    "source_line_id" UUID,
    "source_number" VARCHAR(40),
    "posting_key" VARCHAR(180) NOT NULL,
    "reverses_movement_id" UUID,
    "reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "warehouse_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity_kg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "last_movement_id" UUID,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("warehouse_id","product_id")
);

-- CreateTable
CREATE TABLE "pickups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "pickup_number" VARCHAR(40) NOT NULL,
    "purchase_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "pickup_date" DATE NOT NULL,
    "expected_delivery_date" DATE,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "pickup_person_name" VARCHAR(120) NOT NULL,
    "pickup_person_mobile" VARCHAR(20),
    "transporter_id" UUID,
    "vehicle_id" UUID,
    "vehicle_number" VARCHAR(30),
    "driver_name" VARCHAR(120),
    "driver_mobile" VARCHAR(20),
    "ordered_weight_kg" DECIMAL(14,3) NOT NULL,
    "actual_weight_kg" DECIMAL(14,3),
    "variance_kg" DECIMAL(14,3),
    "variance_percent" DECIMAL(6,2),
    "variance_flag" BOOLEAN NOT NULL DEFAULT false,
    "weighbridge_slip_number" VARCHAR(60),
    "gross_weight_kg" DECIMAL(14,3),
    "tare_weight_kg" DECIMAL(14,3),
    "remarks" TEXT,
    "picked_up_at" TIMESTAMPTZ(6),
    "in_transit_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "delivered_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancel_reason" TEXT,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pickups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pickup_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "pickup_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "purchase_line_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "ordered_quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "ordered_weight_kg" DECIMAL(14,3) NOT NULL,
    "actual_quantity" DECIMAL(14,3),
    "actual_weight_kg" DECIMAL(14,3),
    "variance_kg" DECIMAL(14,3),
    "variance_reason" TEXT,

    CONSTRAINT "pickup_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pickup_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "pickup_id" UUID NOT NULL,
    "from_status" VARCHAR(20),
    "to_status" VARCHAR(20) NOT NULL,
    "changed_by_id" UUID,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "pickup_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_number" VARCHAR(40),
    "type" VARCHAR(20) NOT NULL,
    "document_date" DATE NOT NULL,
    "warehouse_id" UUID,
    "from_warehouse_id" UUID,
    "to_warehouse_id" UUID,
    "direction" VARCHAR(10),
    "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    "reason" TEXT NOT NULL,
    "reference" VARCHAR(120),
    "total_weight_kg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "posted_at" TIMESTAMPTZ(6),
    "reversed_by_id" UUID,
    "reversed_at" TIMESTAMPTZ(6),
    "reverse_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_document_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "weight_kg" DECIMAL(14,3) NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "stock_document_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_thresholds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "warehouse_id" UUID,
    "product_id" UUID NOT NULL,
    "min_stock_kg" DECIMAL(14,3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_thresholds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_alerts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "warehouse_id" UUID,
    "product_id" UUID NOT NULL,
    "current_kg" DECIMAL(14,3) NOT NULL,
    "threshold_kg" DECIMAL(14,3) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "first_triggered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_by_id" UUID,
    "acknowledged_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_posting_key_key" ON "stock_movements"("posting_key");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_reverses_movement_id_key" ON "stock_movements"("reverses_movement_id");

-- CreateIndex
CREATE INDEX "idx_stock_movements_wh_prod_date_id" ON "stock_movements"("warehouse_id", "product_id", "movement_date", "id");

-- CreateIndex
CREATE INDEX "idx_stock_movements_prod_date" ON "stock_movements"("product_id", "movement_date");

-- CreateIndex
CREATE INDEX "idx_stock_movements_source" ON "stock_movements"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "idx_stock_balances_product_id" ON "stock_balances"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "pickups_pickup_number_key" ON "pickups"("pickup_number");

-- CreateIndex
CREATE INDEX "idx_pickups_purchase_status" ON "pickups"("purchase_id", "status");

-- CreateIndex
CREATE INDEX "idx_pickups_status_date" ON "pickups"("status", "pickup_date");

-- CreateIndex
CREATE INDEX "idx_pickups_vendor_date" ON "pickups"("vendor_id", "pickup_date");

-- CreateIndex
CREATE INDEX "idx_pickups_transporter" ON "pickups"("transporter_id");

-- CreateIndex
CREATE INDEX "idx_pickups_vehicle_number" ON "pickups"("vehicle_number");

-- CreateIndex
CREATE INDEX "idx_pickup_lines_purchase_line_id" ON "pickup_lines"("purchase_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_pickup_lines_pickup_line_no" ON "pickup_lines"("pickup_id", "line_no");

-- CreateIndex
CREATE INDEX "idx_pickup_status_history_pickup_at" ON "pickup_status_history"("pickup_id", "changed_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_documents_document_number_key" ON "stock_documents"("document_number");

-- CreateIndex
CREATE INDEX "idx_stock_documents_type_status_date" ON "stock_documents"("type", "status", "document_date");

-- CreateIndex
CREATE INDEX "idx_stock_documents_warehouse_id" ON "stock_documents"("warehouse_id");

-- CreateIndex
CREATE INDEX "idx_stock_documents_from_warehouse_id" ON "stock_documents"("from_warehouse_id");

-- CreateIndex
CREATE INDEX "idx_stock_documents_to_warehouse_id" ON "stock_documents"("to_warehouse_id");

-- CreateIndex
CREATE INDEX "idx_stock_document_lines_product_id" ON "stock_document_lines"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_stock_document_lines_line_no" ON "stock_document_lines"("document_id", "line_no");

-- CreateIndex
CREATE INDEX "idx_stock_thresholds_product_id" ON "stock_thresholds"("product_id");

-- CreateIndex
CREATE INDEX "idx_stock_alerts_status_product" ON "stock_alerts"("status", "product_id");

-- CreateIndex
CREATE INDEX "idx_purchase_return_lines_warehouse_id" ON "purchase_return_lines"("warehouse_id");

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_movement_id_fkey" FOREIGN KEY ("reverses_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_last_movement_id_fkey" FOREIGN KEY ("last_movement_id") REFERENCES "stock_movements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_transporter_id_fkey" FOREIGN KEY ("transporter_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "party_vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_delivered_by_id_fkey" FOREIGN KEY ("delivered_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickups" ADD CONSTRAINT "pickups_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_lines" ADD CONSTRAINT "pickup_lines_pickup_id_fkey" FOREIGN KEY ("pickup_id") REFERENCES "pickups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_lines" ADD CONSTRAINT "pickup_lines_purchase_line_id_fkey" FOREIGN KEY ("purchase_line_id") REFERENCES "purchase_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_lines" ADD CONSTRAINT "pickup_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_status_history" ADD CONSTRAINT "pickup_status_history_pickup_id_fkey" FOREIGN KEY ("pickup_id") REFERENCES "pickups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_status_history" ADD CONSTRAINT "pickup_status_history_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_from_warehouse_id_fkey" FOREIGN KEY ("from_warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_to_warehouse_id_fkey" FOREIGN KEY ("to_warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_documents" ADD CONSTRAINT "stock_documents_reversed_by_id_fkey" FOREIGN KEY ("reversed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_document_lines" ADD CONSTRAINT "stock_document_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "stock_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_document_lines" ADD CONSTRAINT "stock_document_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_thresholds" ADD CONSTRAINT "stock_thresholds_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_thresholds" ADD CONSTRAINT "stock_thresholds_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_thresholds" ADD CONSTRAINT "stock_thresholds_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_acknowledged_by_id_fkey" FOREIGN KEY ("acknowledged_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================================
-- M5 Hand-Written Constraints, Triggers, Partial Unique Indexes & Series
-- ============================================================================

-- 1. Stock Movements Check Constraints
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_nonzero_qty" CHECK ("quantity_kg" <> 0),
  ADD CONSTRAINT "chk_stock_movements_entered_pos" CHECK ("entered_quantity" > 0),
  ADD CONSTRAINT "chk_stock_movements_unit" CHECK ("entered_unit" IN ('KG', 'QUINTAL', 'TON', 'BAG')),
  ADD CONSTRAINT "chk_stock_movements_type" CHECK ("movement_type" IN (
    'OPENING', 'PICKUP_RECEIPT', 'PURCHASE_RETURN', 'DISPATCH',
    'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'REVERSAL'
  )),
  ADD CONSTRAINT "chk_stock_movements_source_type" CHECK ("source_type" IN (
    'PICKUP', 'PURCHASE_RETURN', 'PURCHASE_CANCEL', 'STOCK_DOCUMENT', 'REVERSAL'
  )),
  ADD CONSTRAINT "chk_stock_movements_direction" CHECK (
    ("movement_type" IN ('OPENING', 'PICKUP_RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN') AND "quantity_kg" > 0)
    OR ("movement_type" IN ('PURCHASE_RETURN', 'DISPATCH', 'TRANSFER_OUT', 'ADJUSTMENT_OUT') AND "quantity_kg" < 0)
    OR ("movement_type" = 'REVERSAL' AND "quantity_kg" <> 0 AND "reverses_movement_id" IS NOT NULL)
  );

-- 2. Stock Movements Immutability Triggers (Append-Only Ledger)
CREATE OR REPLACE FUNCTION prevent_stock_movement_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only; UPDATE and DELETE are forbidden' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_stock_movement_truncate()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements cannot be truncated' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_stock_movements_immutable
BEFORE UPDATE OR DELETE ON "stock_movements"
FOR EACH ROW EXECUTE FUNCTION prevent_stock_movement_mutation();

CREATE TRIGGER trg_stock_movements_no_truncate
BEFORE TRUNCATE ON "stock_movements"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_stock_movement_truncate();

-- 3. Stock Balances Maintenance + Negative Stock Guard Triggers
CREATE OR REPLACE FUNCTION sync_stock_balance_on_movement()
RETURNS TRIGGER AS $$
DECLARE
  v_new_qty DECIMAL(14, 3);
  v_allow_negative TEXT;
BEGIN
  INSERT INTO "stock_balances" ("warehouse_id", "product_id", "quantity_kg", "updated_at", "last_movement_id")
  VALUES (NEW."warehouse_id", NEW."product_id", NEW."quantity_kg", NOW(), NEW."id")
  ON CONFLICT ("warehouse_id", "product_id")
  DO UPDATE SET
    "quantity_kg" = "stock_balances"."quantity_kg" + EXCLUDED."quantity_kg",
    "updated_at" = NOW(),
    "last_movement_id" = EXCLUDED."last_movement_id"
  RETURNING "quantity_kg" INTO v_new_qty;

  v_allow_negative := COALESCE(current_setting('app.allow_negative_stock', true), 'off');
  IF v_new_qty < 0 AND v_allow_negative <> 'on' THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: warehouse=% product=% resulting_balance=%', NEW."warehouse_id", NEW."product_id", v_new_qty
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_stock_movements_sync_balance
AFTER INSERT ON "stock_movements"
FOR EACH ROW EXECUTE FUNCTION sync_stock_balance_on_movement();

CREATE OR REPLACE FUNCTION enforce_stock_balance_non_negative()
RETURNS TRIGGER AS $$
DECLARE
  v_allow_negative TEXT;
BEGIN
  v_allow_negative := COALESCE(current_setting('app.allow_negative_stock', true), 'off');
  IF NEW."quantity_kg" < 0 AND v_allow_negative <> 'on' THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: warehouse=% product=% balance=%', NEW."warehouse_id", NEW."product_id", NEW."quantity_kg"
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_stock_balances_non_negative
BEFORE INSERT OR UPDATE ON "stock_balances"
FOR EACH ROW EXECUTE FUNCTION enforce_stock_balance_non_negative();

-- 4. Pickups, Pickup Lines & Status History Constraints & Triggers
ALTER TABLE "pickups"
  ADD CONSTRAINT "chk_pickups_status" CHECK ("status" IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED')),
  ADD CONSTRAINT "chk_pickups_ordered_pos" CHECK ("ordered_weight_kg" > 0),
  ADD CONSTRAINT "chk_pickups_actual_nonneg" CHECK ("actual_weight_kg" IS NULL OR "actual_weight_kg" >= 0),
  ADD CONSTRAINT "chk_pickups_gross_nonneg" CHECK ("gross_weight_kg" IS NULL OR "gross_weight_kg" >= 0),
  ADD CONSTRAINT "chk_pickups_tare_nonneg" CHECK ("tare_weight_kg" IS NULL OR "tare_weight_kg" >= 0);

ALTER TABLE "pickup_lines"
  ADD CONSTRAINT "chk_pickup_lines_ordered_pos" CHECK ("ordered_quantity" > 0 AND "ordered_weight_kg" > 0),
  ADD CONSTRAINT "chk_pickup_lines_actual_nonneg" CHECK (
    ("actual_quantity" IS NULL OR "actual_quantity" >= 0)
    AND ("actual_weight_kg" IS NULL OR "actual_weight_kg" >= 0)
  );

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

  v_norm_vehicle := UPPER(REGEXP_REPLACE(COALESCE(btrim(NEW."vehicle_number"), ''), '\s+', '', 'g'));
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
        AND UPPER(REGEXP_REPLACE(COALESCE(btrim(p."vehicle_number"), ''), '\s+', '', 'g')) = v_norm_vehicle
    ) THEN
      RAISE EXCEPTION 'VEHICLE_ALREADY_ON_ACTIVE_PICKUP: vehicle=%', NEW."vehicle_number"
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pickups_unique_active_vehicle
BEFORE INSERT OR UPDATE ON "pickups"
FOR EACH ROW EXECUTE FUNCTION enforce_pickup_active_vehicle_uniqueness();

CREATE OR REPLACE FUNCTION prevent_pickup_status_history_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'pickup_status_history is append-only' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_pickup_status_history_truncate()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'pickup_status_history cannot be truncated' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pickup_status_history_immutable
BEFORE UPDATE OR DELETE ON "pickup_status_history"
FOR EACH ROW EXECUTE FUNCTION prevent_pickup_status_history_mutation();

CREATE TRIGGER trg_pickup_status_history_no_truncate
BEFORE TRUNCATE ON "pickup_status_history"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_pickup_status_history_truncate();

-- 5. Stock Documents & Lines Check Constraints
ALTER TABLE "stock_documents"
  ADD CONSTRAINT "chk_stock_documents_type" CHECK ("type" IN ('DISPATCH', 'TRANSFER', 'ADJUSTMENT', 'OPENING_STOCK')),
  ADD CONSTRAINT "chk_stock_documents_status" CHECK ("status" IN (
    'DRAFT', 'PENDING_APPROVAL', 'POSTED', 'REJECTED', 'RETURNED', 'REVERSED', 'CANCELLED'
  )),
  ADD CONSTRAINT "chk_stock_documents_direction" CHECK ("direction" IS NULL OR "direction" IN ('IN', 'OUT')),
  ADD CONSTRAINT "chk_stock_documents_transfer_warehouses" CHECK (
    "type" <> 'TRANSFER' OR (
      "from_warehouse_id" IS NOT NULL
      AND "to_warehouse_id" IS NOT NULL
      AND "from_warehouse_id" <> "to_warehouse_id"
    )
  );

ALTER TABLE "stock_document_lines"
  ADD CONSTRAINT "chk_stock_document_lines_pos" CHECK ("quantity" > 0 AND "weight_kg" > 0),
  ADD CONSTRAINT "chk_stock_document_lines_unit" CHECK ("unit" IN ('KG', 'QUINTAL', 'TON', 'BAG'));

-- 6. Stock Thresholds & Alerts Partial Unique Indexes & Constraints
ALTER TABLE "stock_thresholds"
  ADD CONSTRAINT "chk_stock_thresholds_min_nonneg" CHECK ("min_stock_kg" >= 0);

CREATE UNIQUE INDEX "uq_stock_thresholds_global_prod"
  ON "stock_thresholds" ("product_id")
  WHERE "warehouse_id" IS NULL;

CREATE UNIQUE INDEX "uq_stock_thresholds_wh_prod"
  ON "stock_thresholds" ("warehouse_id", "product_id")
  WHERE "warehouse_id" IS NOT NULL;

ALTER TABLE "stock_alerts"
  ADD CONSTRAINT "chk_stock_alerts_status" CHECK ("status" IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED'));

CREATE UNIQUE INDEX "uq_stock_alerts_active_global"
  ON "stock_alerts" ("product_id")
  WHERE "warehouse_id" IS NULL AND "status" IN ('OPEN', 'ACKNOWLEDGED');

CREATE UNIQUE INDEX "uq_stock_alerts_active_wh"
  ON "stock_alerts" ("warehouse_id", "product_id")
  WHERE "warehouse_id" IS NOT NULL AND "status" IN ('OPEN', 'ACKNOWLEDGED');

-- 7. Extend next_voucher_number allowlist with M5 series (DSP, TRF, ADJ, OPS)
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
    'DSP', 'TRF', 'ADJ', 'OPS',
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

  RETURN v_prefix || lpad(v_num::text, v_pad, '0');
END;
$$ LANGUAGE plpgsql;
