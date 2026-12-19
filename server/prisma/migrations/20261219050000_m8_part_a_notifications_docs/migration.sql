-- M8 Part A: Attachments document_type backfill, DomainEvent retry fields, Notifications & Approval Reminders

-- 1. Add document_type column to attachments and backfill by owner_type
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "document_type" VARCHAR(40);

UPDATE "attachments"
SET "document_type" = CASE UPPER("owner_type")
  WHEN 'PURCHASE' THEN 'VENDOR_BILL'
  WHEN 'PURCHASE_RETURN' THEN 'VENDOR_BILL'
  WHEN 'PICKUP' THEN 'WEIGHBRIDGE_SLIP'
  WHEN 'RECEIPT' THEN
    CASE WHEN "kind" = 'receipt_voucher' THEN 'RECEIPT_VOUCHER' ELSE 'PAYMENT_SCREENSHOT' END
  WHEN 'PAYMENT' THEN
    CASE WHEN "kind" = 'payment_voucher' THEN 'PAYMENT_VOUCHER' ELSE 'PAYMENT_SCREENSHOT' END
  WHEN 'SALES_INVOICE' THEN 'SALES_INVOICE'
  WHEN 'PURCHASE_IMPORT' THEN 'EXCEL_SHEET'
  WHEN 'VENDOR_IMPORT' THEN 'EXCEL_SHEET'
  WHEN 'BANK_STATEMENT' THEN 'BANK_STATEMENT'
  WHEN 'EXPENSE' THEN 'OTHER'
  ELSE 'OTHER'
END
WHERE "document_type" IS NULL;

CREATE INDEX IF NOT EXISTS "idx_attachments_doc_type" ON "attachments"("document_type");

-- 2. Add attempts & last_error to domain_events for poison-event handling
ALTER TABLE "domain_events" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "domain_events" ADD COLUMN IF NOT EXISTS "last_error" TEXT;

-- 3. Notifications table
CREATE TABLE IF NOT EXISTS "notifications" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "event_id" UUID,
  "category" VARCHAR(30) NOT NULL,
  "severity" VARCHAR(20) NOT NULL DEFAULT 'INFO',
  "title" VARCHAR(200) NOT NULL,
  "body" TEXT NOT NULL,
  "entity_type" VARCHAR(60),
  "entity_id" VARCHAR(80),
  "entity_number" VARCHAR(80),
  "group_key" VARCHAR(160),
  "count" INTEGER NOT NULL DEFAULT 1,
  "read_at" TIMESTAMPTZ(6),
  "dismissed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_notifications_severity" CHECK ("severity" IN ('INFO', 'WARNING', 'CRITICAL')),
  CONSTRAINT "chk_notifications_category" CHECK ("category" IN ('IMPORT', 'APPROVAL', 'PURCHASE', 'PICKUP', 'STOCK', 'PAYMENT', 'SALES', 'BANK', 'SYSTEM'))
);

CREATE INDEX IF NOT EXISTS "idx_notifications_user_read_created" ON "notifications"("user_id", "read_at", "created_at");
CREATE INDEX IF NOT EXISTS "idx_notifications_user_group" ON "notifications"("user_id", "group_key");
CREATE INDEX IF NOT EXISTS "idx_notifications_user_cat_created" ON "notifications"("user_id", "category", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_notifications_event_user" ON "notifications"("event_id", "user_id") WHERE "event_id" IS NOT NULL;

-- 4. Notification rules table
CREATE TABLE IF NOT EXISTS "notification_rules" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "event_type" VARCHAR(80) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "category" VARCHAR(30) NOT NULL,
  "severity" VARCHAR(20) NOT NULL DEFAULT 'INFO',
  "title_template" VARCHAR(200) NOT NULL,
  "body_template" TEXT NOT NULL,
  "recipient_spec" JSONB NOT NULL,
  "required_permission" VARCHAR(80),
  "group_window_minutes" INTEGER,
  "reminder_hours" INTEGER,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_rules_event_type_key" UNIQUE ("event_type"),
  CONSTRAINT "chk_notification_rules_severity" CHECK ("severity" IN ('INFO', 'WARNING', 'CRITICAL'))
);

-- 5. Notification preferences table
CREATE TABLE IF NOT EXISTS "notification_preferences" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "category" VARCHAR(30) NOT NULL,
  "in_app" BOOLEAN NOT NULL DEFAULT true,
  "email" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uq_notification_preferences_user_cat" UNIQUE ("user_id", "category")
);

-- 6. Approval reminder log table (idempotent reminder & escalation tracking)
CREATE TABLE IF NOT EXISTS "approval_reminder_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "request_id" UUID NOT NULL REFERENCES "approval_requests"("id") ON DELETE CASCADE,
  "level_no" INTEGER NOT NULL,
  "kind" VARCHAR(20) NOT NULL,
  "interval_index" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "approval_reminder_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uq_approval_reminder_log" UNIQUE ("request_id", "level_no", "kind", "interval_index"),
  CONSTRAINT "chk_approval_reminder_kind" CHECK ("kind" IN ('REMINDER', 'ESCALATED'))
);

CREATE INDEX IF NOT EXISTS "idx_approval_reminder_log_request" ON "approval_reminder_logs"("request_id");
