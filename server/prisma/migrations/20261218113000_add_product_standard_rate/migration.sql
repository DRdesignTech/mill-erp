-- Add standard_rate (₹ per default unit / quintal) to products master
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "standard_rate" DECIMAL(14,2);
