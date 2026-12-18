const path = require('path');
const { getTestDatabaseUrl } = require('./setupTestDb');

// Force isolated test environment variables BEFORE loading env/prisma/app
process.env.PORT = '5055';
process.env.NODE_ENV = 'test';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.JWT_ACCESS_SECRET = 'test_jwt_access_secret_at_least_32_chars';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_at_least_32_chars';
process.env.ACCESS_TOKEN_TTL = '15m';
process.env.REFRESH_TOKEN_TTL_DAYS = '7';
process.env.COOKIE_SECURE = 'false';
process.env.LOCKOUT_MAX_ATTEMPTS = '3';
process.env.LOCKOUT_MINUTES = '15';
process.env.USER_CODE_PREFIX = 'JME';
process.env.STORAGE_DRIVER = 'local';
process.env.LOCAL_UPLOAD_DIR = './storage_uploads_test';
process.env.MAX_UPLOAD_MB = '10';
process.env.SIGNED_URL_SECRET = 'test_signed_url_secret_at_least_32_chars';
process.env.SIGNED_URL_TTL_SECONDS = '60';
process.env.EMAIL_DRIVER = 'console';
process.env.MAIL_FROM = 'noreply@demomill.in';
process.env.OWNER_NAME = 'Mill Owner';
process.env.OWNER_EMAIL = 'owner@demo.in';
process.env.OWNER_PASSWORD = 'OwnerTest#123';
process.env.OWNER_MOBILE = '9822000001';
process.env.SEED_DEMO_USERS = 'false';
process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.IMPORT_MAX_UPLOAD_MB = '5';
process.env.IMPORT_MAX_ROWS = '5000';
process.env.SEED_SAMPLE_MASTERS = 'false';

const { prisma, disconnectDb, nextVoucherNumber } = require('../src/lib/prisma');
const { invalidateRolePermissionCache } = require('../src/middlewares/requirePermission');
const { seedDatabase } = require('../prisma/seed');
const app = require('../src/app');

const UPLOAD_TEST_DIR = path.resolve(__dirname, '..', 'storage_uploads_test');

async function resetAndSeedTestDb(options = {}) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('ALTER TABLE "journal_lines" DISABLE TRIGGER trg_journal_lines_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "journal_entries" DISABLE TRIGGER trg_journal_entries_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "approval_actions" DISABLE TRIGGER trg_approval_actions_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "purchase_import_row_edits" DISABLE TRIGGER trg_purchase_import_row_edits_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "stock_movements" DISABLE TRIGGER trg_stock_movements_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "pickup_status_history" DISABLE TRIGGER trg_pickup_status_history_no_truncate;');
    try {
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE
          "bank_match_events",
          "bank_party_aliases",
          "bank_match_lines",
          "bank_matches",
          "bank_statement_row_edits",
          "bank_statement_rows",
          "bank_statements",
          "bank_statement_templates",
          "stock_valuation_lines",
          "stock_valuations",
          "sales_return_lines",
          "sales_returns",
          "adjustment_notes",
          "expenses",
          "expense_categories",
          "payments",
          "receipts",
          "sales_invoice_share_links",
          "sales_invoice_lines",
          "sales_invoices",
          "settlements",
          "payment_mode_rules",
          "stock_alerts",
          "stock_thresholds",
          "stock_document_lines",
          "stock_documents",
          "pickup_status_history",
          "pickup_lines",
          "pickups",
          "stock_balances",
          "stock_movements",
          "background_jobs",
          "vendor_aliases",
          "product_aliases",
          "import_field_synonyms",
          "import_mapping_templates",
          "purchase_import_row_edits",
          "purchase_import_rows",
          "purchase_import_groups",
          "purchase_import_files",
          "purchase_import_batches",
          "domain_events",
          "approval_actions",
          "approval_steps",
          "approval_requests",
          "approval_policy_levels",
          "approval_policies",
          "purchase_return_lines",
          "purchase_returns",
          "purchase_charges",
          "purchase_lines",
          "purchases",
          "journal_lines",
          "journal_entries",
          "accounting_settings",
          "financial_years",
          "accounts",
          "account_groups",
          "party_import_rows",
          "party_import_batches",
          "party_vehicles",
          "party_bank_accounts",
          "parties",
          "company_bank_accounts",
          "warehouses",
          "products",
          "product_categories",
          "vendor_types",
          "idempotency_keys",
          "activity_log",
          "attachments",
          "password_reset_tokens",
          "refresh_tokens",
          "users",
          "role_permissions",
          "permissions",
          "roles",
          "number_series",
          "app_settings",
          "user_code_counters"
        RESTART IDENTITY CASCADE;
      `);
    } finally {
      await tx.$executeRawUnsafe('ALTER TABLE "pickup_status_history" ENABLE TRIGGER trg_pickup_status_history_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "stock_movements" ENABLE TRIGGER trg_stock_movements_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "purchase_import_row_edits" ENABLE TRIGGER trg_purchase_import_row_edits_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "approval_actions" ENABLE TRIGGER trg_approval_actions_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "journal_lines" ENABLE TRIGGER trg_journal_lines_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "journal_entries" ENABLE TRIGGER trg_journal_entries_no_truncate;');
    }
  }, { maxWait: 15000, timeout: 30000 });

  invalidateRolePermissionCache();

  return seedDatabase({
    ownerName: process.env.OWNER_NAME,
    ownerEmail: process.env.OWNER_EMAIL,
    ownerPassword: process.env.OWNER_PASSWORD,
    seedDemoUsers: Boolean(options.seedDemoUsers),
    demoPassword: options.demoPassword || 'DemoPass#123',
    seedSampleMasters: Boolean(options.seedSampleMasters),
    seedDemoJournals: Boolean(options.seedDemoJournals),
  });
}

module.exports = {
  app,
  prisma,
  disconnectDb,
  nextVoucherNumber,
  resetAndSeedTestDb,
  UPLOAD_TEST_DIR,
  OWNER_CREDENTIALS: {
    identifier: process.env.OWNER_EMAIL,
    password: process.env.OWNER_PASSWORD,
  },
};
