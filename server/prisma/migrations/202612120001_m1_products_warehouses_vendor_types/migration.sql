-- M1 Step 2: vendor_types, product_categories, products, warehouses & non-yearly master series support

CREATE TABLE "vendor_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "vendor_types_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "vendor_types_name_key" ON "vendor_types"("name");

CREATE TABLE "product_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_categories_code_key" ON "product_categories"("code");
CREATE UNIQUE INDEX "product_categories_name_key" ON "product_categories"("name");

CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(30) NOT NULL,
    "category_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "unit" VARCHAR(20) NOT NULL,
    "bag_weight_kg" DECIMAL(14,3),
    "hsn_code" VARCHAR(16),
    "gst_rate" DECIMAL(5,2),
    "min_stock" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "products_unit_check" CHECK ("unit" IN ('KG', 'QUINTAL', 'TON', 'BAG')),
    CONSTRAINT "products_min_stock_check" CHECK ("min_stock" >= 0),
    CONSTRAINT "products_bag_weight_check" CHECK ("bag_weight_kg" IS NULL OR "bag_weight_kg" > 0),
    CONSTRAINT "products_gst_rate_check" CHECK ("gst_rate" IS NULL OR ("gst_rate" >= 0 AND "gst_rate" <= 100))
);
CREATE UNIQUE INDEX "products_code_key" ON "products"("code");
CREATE UNIQUE INDEX "uq_products_category_name" ON "products"("category_id", "name");
CREATE INDEX "idx_products_category_id" ON "products"("category_id");
CREATE INDEX "idx_products_name_trgm" ON "products" USING gin ("name" gin_trgm_ops);
ALTER TABLE "products"
  ADD CONSTRAINT "products_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "warehouses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "address" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,
    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");
CREATE UNIQUE INDEX "warehouses_name_key" ON "warehouses"("name");
CREATE UNIQUE INDEX "uq_warehouses_single_default" ON "warehouses"(("is_default")) WHERE "is_default" = true;

-- Extend next_voucher_number to support non-yearly M1 master series ('ALL') as well as yearly vouchers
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
  ELSIF p_code IN ('PUR', 'INV', 'RCT', 'PAY', 'EXP', 'PKP', 'JV', 'CN', 'DN') THEN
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
