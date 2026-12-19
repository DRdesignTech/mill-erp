-- M8 Part B: report_exports tracking table for async streaming exports

CREATE TABLE IF NOT EXISTS "report_exports" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "report_key" VARCHAR(80) NOT NULL,
  "format" VARCHAR(16) NOT NULL,
  "filters" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
  "row_count" INTEGER,
  "file_key" VARCHAR(255),
  "file_name" VARCHAR(255),
  "size_bytes" INTEGER,
  "error" TEXT,
  "requested_by_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6),
  "download_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "report_exports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_report_exports_format" CHECK ("format" IN ('xlsx', 'csv', 'pdf')),
  CONSTRAINT "chk_report_exports_status" CHECK ("status" IN ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED'))
);

CREATE INDEX IF NOT EXISTS "idx_report_exports_user_req" ON "report_exports"("requested_by_id", "requested_at");
CREATE INDEX IF NOT EXISTS "idx_report_exports_status_exp" ON "report_exports"("status", "expires_at");
