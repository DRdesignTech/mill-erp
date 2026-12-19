-- Milling & Production Batches table (SOW Module 6 + Report #8)
CREATE TABLE IF NOT EXISTS "production_batches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batch_number" VARCHAR(40) NOT NULL,
  "batch_date" DATE NOT NULL,
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE RESTRICT,
  "raw_product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  "raw_input_kg" DECIMAL(14,3) NOT NULL,
  "finished_product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT,
  "finished_output_kg" DECIMAL(14,3) NOT NULL,
  "by_products" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "wastage_kg" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "yield_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "status" VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
  "remarks" VARCHAR(500),
  "created_by_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "production_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "production_batches_batch_number_key" UNIQUE ("batch_number"),
  CONSTRAINT "chk_production_batches_raw_pos" CHECK ("raw_input_kg" > 0),
  CONSTRAINT "chk_production_batches_out_pos" CHECK ("finished_output_kg" > 0),
  CONSTRAINT "chk_production_batches_wastage_nn" CHECK ("wastage_kg" >= 0),
  CONSTRAINT "chk_production_batches_status" CHECK ("status" IN ('COMPLETED', 'PROCESSING', 'CANCELLED'))
);

CREATE INDEX IF NOT EXISTS "idx_production_batches_date" ON "production_batches"("batch_date");
CREATE INDEX IF NOT EXISTS "idx_production_batches_warehouse" ON "production_batches"("warehouse_id");
