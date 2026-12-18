-- Add capacity_kg and manager_name columns to warehouses master
ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "capacity_kg" DECIMAL(14,3);
ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "manager_name" VARCHAR(120);
