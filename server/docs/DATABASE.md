# Database Design & Migrations (Milestone M0)

Database engine: **PostgreSQL** managed via **Prisma 7** (`@prisma/adapter-pg` driver adapter).

## 1. Schema & Type Conventions

All subsequent milestones (`M1+`) MUST follow these conventions:
- **Primary keys**: `UUID` generated at the database layer via `gen_random_uuid()` (`@default(dbgenerated("gen_random_uuid()")) @db.Uuid`).
- **Timestamps**: `TIMESTAMPTZ(6)`, always stored in UTC; IST conversion happens at application boundaries (`src/utils/dates.js`).
- **Money**: `NUMERIC(14,2)` (`Decimal(14,2)` in Prisma, `decimal.js` in JavaScript). Never use binary floating point.
- **Weight**: `NUMERIC(14,3)` (`Decimal(14,3)` in Prisma, e.g., kg / quintal precision).
- **Naming**: `camelCase` in Prisma models / API JSON mapped via `@map` and `@@map` to `snake_case` tables and columns in PostgreSQL.
- **Soft deactivation / cancellation**: Business and administrative records are deactivated (`is_active = false`), soft-deleted (`deleted_at`), or cancelled—never hard-deleted.
- **Audit columns on mutable tables**: `created_at`, `created_by_id`, `updated_at`, `updated_by_id`.

## 2. Installed PostgreSQL Extensions

Created in migration `202612110001_m0_extensions_rbac_users`:
- `pgcrypto` — cryptographic helpers and UUID generation
- `pg_trgm` — trigram GIN indexing for fast `ILIKE` search (`idx_users_name_trgm`)
- `citext` — case-insensitive email handling alongside `uq_users_email_lower`

## 3. M0 Tables

| Table | Purpose | Key Constraints / Indexes |
| --- | --- | --- |
| `roles` | System RBAC roles (`OW`, `AC`, `PM`, `PE`, `SM`, `SE`) | Unique `code`, unique 1-char `id_letter` (`O,A,P,E,S,L`) |
| `permissions` | Fine-grained permission keys (`module.action`) | Unique `key` (67 keys seeded) |
| `role_permissions` | Many-to-many role-to-permission join | Composite PK `(role_id, permission_id)` |
| `users` | ERP user accounts | Unique `user_code` (immutable), `email` case-insensitive unique (`uq_users_email_lower`), `role_id` index, `idx_users_name_trgm` |
| `refresh_tokens` | Hashed JWT refresh tokens & family tracking | Unique `token_hash`, indexes on `user_id` & `family_id` |
| `password_reset_tokens` | Single-use hashed reset tokens | Unique `token_hash`, index on `user_id` |
| `activity_log` | Immutable audit trail | `BEFORE UPDATE OR DELETE` trigger rejects mutation; indexes on `(entity_type, entity_id)` & `created_at` |
| `attachments` | File metadata (no binary payloads in DB) | Unique `stored_key`, index on `(owner_type, owner_id)` |
| `number_series` | Voucher sequence counters per FY | Unique `(code, financial_year)`, `CHECK (last_number >= 0)` |
| `app_settings` | Company & operational JSON settings | Unique `key`, optimistic lock `version >= 1` |
| `user_code_counters` | Year + role-letter sequential counters | Unique `(year_code, role_letter)`, `CHECK (last_value >= -1)` |
| `idempotency_keys` | Cached POST responses by `(key, user_id)` | Unique `(key, user_id)` |

## 4. Database Functions & Triggers

- `prevent_activity_log_mutation()` + trigger `trg_activity_log_append_only` (`BEFORE UPDATE OR DELETE ON activity_log`): raises PostgreSQL exception `P0001` (`activity_log is append-only; UPDATE and DELETE are forbidden`).
- `financial_year_label(target_ts TIMESTAMPTZ, start_month INTEGER DEFAULT 4)`: computes Indian financial year label (e.g., `26-27`) in `Asia/Kolkata`.
- `next_voucher_number(p_code VARCHAR, p_fy VARCHAR)`: atomically upserts/locks `(p_code, p_fy)` inside the caller's transaction (`ON CONFLICT ... DO UPDATE SET last_number = last_number + 1`) and returns gap-free formatted voucher numbers like `INV/26-27/0001`.

## 5. Manual Migration Rollbacks

Prisma does not execute automatic `down` migrations. To manually roll back in reverse order:

### Rollback `202612110004_m0_auto_init_number_series`
Restore strict pre-provisioned lookup in `next_voucher_number(p_code, p_fy)` and delete the migration record:
```sql
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612110004_m0_auto_init_number_series';
```

### Rollback `202612110003_m0_series_settings_idempotency`
```sql
DROP FUNCTION IF EXISTS next_voucher_number(VARCHAR, VARCHAR);
DROP FUNCTION IF EXISTS financial_year_label(TIMESTAMPTZ, INTEGER);
DROP TABLE IF EXISTS "idempotency_keys";
DROP TABLE IF EXISTS "app_settings";
DROP TABLE IF EXISTS "number_series";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612110003_m0_series_settings_idempotency';
```

### Rollback `202612110002_m0_tokens_activity_attachments`
```sql
DROP TRIGGER IF EXISTS "trg_activity_log_append_only" ON "activity_log";
DROP FUNCTION IF EXISTS prevent_activity_log_mutation();
DROP TABLE IF EXISTS "attachments";
DROP TABLE IF EXISTS "activity_log";
DROP TABLE IF EXISTS "password_reset_tokens";
DROP TABLE IF EXISTS "refresh_tokens";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612110002_m0_tokens_activity_attachments';
```

### Rollback `202612110001_m0_extensions_rbac_users`
```sql
DROP TABLE IF EXISTS "user_code_counters";
DROP TABLE IF EXISTS "users";
DROP TABLE IF EXISTS "role_permissions";
DROP TABLE IF EXISTS "permissions";
DROP TABLE IF EXISTS "roles";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612110001_m0_extensions_rbac_users';
```

---

## 6. Milestone M1 — Master Data Tables & Rules

### M1 Tables
| Table | Purpose | Key Constraints / Indexes |
| --- | --- | --- |
| `vendor_types` | Vendor classifications (`Market Vendor`, `Supplier`, `Farmer`, `Other`) | Unique `name` |
| `product_categories` | Grain/pulse categories (10 seeded) | Unique `code`, `name` |
| `products` | Varieties / SKUs (`PRD-0001`) | Unique `code`, unique `(category_id, name)`, GIN trigram on `name`, `unit IN ('KG','QUINTAL','TON','BAG')`, `min_stock >= 0` |
| `warehouses` | Godowns (`WH-01`) | Unique `code`, `name`, partial unique index `uq_warehouses_single_default` (`WHERE is_default = true`) |
| `parties` | Vendors (`VND-0001`), Customers (`CUS-0001`), Transporters (`TRN-0001`) | Partial unique `uq_parties_gstin_type` on `(gstin, type) WHERE gstin IS NOT NULL`; non-unique index on `pan`; GIN trigram on `name`; CHECKs on mobile, pincode, GSTIN, PAN, credit limit, opening balance/side |
| `party_bank_accounts` | Encrypted party bank accounts | AES-256-GCM ciphertext in `account_number_enc` + `account_last4`; partial unique `uq_party_bank_single_primary` |
| `party_vehicles` | Transporter fleet vehicles | Unique `(party_id, vehicle_number)` |
| `company_bank_accounts` | Company bank accounts (`CURRENT`, `SAVINGS`, `CASH_CREDIT`) | AES-256-GCM `account_number_enc`; partial unique `uq_company_bank_single_default` |
| `party_import_batches` | Bulk party Excel/CSV import batches | Status `UPLOADED | VALIDATED | COMMITTED | FAILED` |
| `party_import_rows` | Row-level import staging & errors | Unique `(batch_id, row_number)`, status `VALID | ERROR | DUPLICATE | COMMITTED` |

### Non-Yearly Master Number Series
Master entity codes (`VND-0001`, `CUS-0001`, `TRN-0001`, `PRD-0001`, `WH-01`) reuse `next_voucher_number(code, 'ALL')` with fixed marker `financial_year = 'ALL'` so codes increment sequentially inside the caller's transaction and never reset across financial years.

### Bank Account Encryption (`DATA_ENCRYPTION_KEY`)
`account_number_enc` uses Node `crypto` AES-256-GCM with a random 12-byte IV per record (`<ivHex>:<tagHex>:<cipherHex>`). Back up `DATA_ENCRYPTION_KEY` securely—losing it renders encrypted account numbers permanently unrecoverable (`account_last4` remains unencrypted for display).

### Note for M2 (Ledger Lock on Opening Balances)
`parties.opening_balance`, `opening_balance_side`, and `company_bank_accounts.opening_balance` are editable in M1 while no ledger transactions exist. **Milestone M2 must reject edits to opening balance once any voucher/ledger entry references that party or bank account.**

### Manual Rollbacks (M1)

#### Rollback `202612120003_m1_company_bank_accounts`
```sql
DROP TABLE IF EXISTS "company_bank_accounts";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612120003_m1_company_bank_accounts';
```

#### Rollback `202612120002_m1_parties_banks_vehicles_imports`
```sql
DROP TABLE IF EXISTS "party_import_rows";
DROP TABLE IF EXISTS "party_import_batches";
DROP TABLE IF EXISTS "party_vehicles";
DROP TABLE IF EXISTS "party_bank_accounts";
DROP TABLE IF EXISTS "parties";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612120002_m1_parties_banks_vehicles_imports';
```

#### Rollback `202612120001_m1_products_warehouses_vendor_types`
```sql
DROP TABLE IF EXISTS "warehouses";
DROP TABLE IF EXISTS "products";
DROP TABLE IF EXISTS "product_categories";
DROP TABLE IF EXISTS "vendor_types";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612120001_m1_products_warehouses_vendor_types';
```

---

## 7. Milestone M2 — Accounting Core Tables, Triggers & Design Decisions

### M2 Tables
| Table | Purpose | Key Constraints / Indexes |
| --- | --- | --- |
| `account_groups` | Chart of accounts groups (`ASSET`, `LIABILITY`, `EQUITY`, `INCOME`, `EXPENSE`) | Unique `code`, unique `name`, nature CHECK constraint |
| `accounts` | General & control ledger accounts (`1001`, `1100`, `2001`, `1500+`, etc.) | Unique `code`, unique nullable `company_bank_account_id`, GIN trigram on `name`, `control_type IN ('NONE','DEBTORS','CREDITORS')`, `normal_side IN ('DEBIT','CREDIT')` |
| `financial_years` | Accounting periods (April–March, e.g. `2026-27`) | Unique `label`, `CHECK (start_date < end_date)` |
| `accounting_settings` | Singleton (`DEFAULT`) period lock & system account pointers | Unique `singleton_key`, `lock_date` (`DATE`), FK to `opening_balance_account_id` (`3999`) and `round_off_account_id` (`6100`), `opening_balances_posted_at` |
| `journal_entries` | Immutable accounting headers (`JRN/26-27/0001`) | Unique `entry_number`, unique `posting_key`, unique nullable `reverses_entry_id`, `total_amount > 0`, indexes on `(entry_date, id)`, `(source_type, source_id)`, `(financial_year_id)` |
| `journal_lines` | Immutable debit/credit lines (`Decimal(14,2)`) | Unique `(entry_id, line_no)`, `CHECK (debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0))`, indexes on `(account_id, entry_id, id)`, `(party_id, account_id, entry_id)` |

### Database Integrity Triggers (`202612140002_m2_accounting_triggers_and_series`)
- **Immutability**: `trg_journal_entries_immutable` & `trg_journal_lines_immutable` (`BEFORE UPDATE OR DELETE`) and `trg_journal_entries_no_truncate` & `trg_journal_lines_no_truncate` (`BEFORE TRUNCATE`) raise PostgreSQL exception `P0001`. Corrections require posting a `REVERSAL` entry.
- **Deferred Balance Check**: `trg_journal_entries_balanced_commit` & `trg_journal_lines_balanced_commit` (`CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED`) verify at commit that every entry has `>= 2` lines and `SUM(debit) = SUM(credit) = total_amount > 0`.
- **Control Account <-> Party Enforcement**: `trg_journal_lines_control_party` (`BEFORE INSERT`) raises `PARTY_REQUIRED` if `party_id IS NULL` on `DEBTORS`/`CREDITORS`, and `PARTY_NOT_ALLOWED` if `party_id IS NOT NULL` on normal (`NONE`) accounts.
- **Period & Reversal Guards**: `trg_journal_entries_rules` (`BEFORE INSERT`) enforces `entry_date` inside an open `financial_years` range, `entry_date > lock_date`, and prevents reversing a reversal entry (`reverses_entry_id` target must have `reverses_entry_id IS NULL`).
- **Voucher Series Extension**: `next_voucher_number` now supports `'JRN'` and `'CV'` (and continues `'JV'`, `'PUR'`, `'INV'`, `'RCT'`, `'PAY'`, `'EXP'`, `'PKP'`, `'CN'`, `'DN'`).

### Party-as-Line Control Account Architecture
Vendors/Transporters (`2001 Sundry Creditors`) and Customers (`1100 Sundry Debtors`) do **not** get individual chart accounts; instead, `journal_lines.party_id` tags every control-account line. This keeps the chart concise, scales to thousands of parties, and preserves separate balances for firms registered as both vendor and customer (two `parties` rows per M1).

### Inventory Accounting Method
M2 uses **periodic inventory accounting** (purchases in `5001`, sales in `4001`, closing stock valued at period end). Perpetual stock ledger automation (`1200 Stock in Hand`) is deferred to a later inventory/costing milestone decision.

### Opening Balance Lock
Once `POST /api/v1/accounting/opening-balances/post` sets `accounting_settings.opening_balances_posted_at`, both M1 `PATCH /parties/:id` and `PATCH /company-bank-accounts/:id` reject edits to `openingBalance`, `openingBalanceSide`, and `openingBalanceDate` with `409 OPENING_BALANCE_LOCKED`. Post an adjusting manual journal to modify opening figures afterward.

### Manual Rollbacks (M2)

#### Rollback `202612140003_m2_backfill_bank_ledger_accounts`
```sql
DELETE FROM "accounts" WHERE "company_bank_account_id" IS NOT NULL;
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612140003_m2_backfill_bank_ledger_accounts';
```

#### Rollback `202612140002_m2_accounting_triggers_and_series`
```sql
DROP CONSTRAINT TRIGGER IF EXISTS "trg_journal_lines_balanced_commit" ON "journal_lines";
DROP CONSTRAINT TRIGGER IF EXISTS "trg_journal_entries_balanced_commit" ON "journal_entries";
DROP TRIGGER IF EXISTS "trg_journal_lines_control_party" ON "journal_lines";
DROP TRIGGER IF EXISTS "trg_journal_entries_rules" ON "journal_entries";
DROP TRIGGER IF EXISTS "trg_journal_lines_no_truncate" ON "journal_lines";
DROP TRIGGER IF EXISTS "trg_journal_entries_no_truncate" ON "journal_entries";
DROP TRIGGER IF EXISTS "trg_journal_lines_immutable" ON "journal_lines";
DROP TRIGGER IF EXISTS "trg_journal_entries_immutable" ON "journal_entries";
DROP FUNCTION IF EXISTS trg_fn_check_entry_balanced_on_line();
DROP FUNCTION IF EXISTS trg_fn_check_entry_balanced_on_entry();
DROP FUNCTION IF EXISTS verify_journal_entry_balanced(UUID);
DROP FUNCTION IF EXISTS enforce_journal_line_control_party();
DROP FUNCTION IF EXISTS enforce_journal_entry_rules();
DROP FUNCTION IF EXISTS prevent_journal_truncate();
DROP FUNCTION IF EXISTS prevent_journal_mutation();
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612140002_m2_accounting_triggers_and_series';
```

#### Rollback `202612140001_m2_accounting_core_schema`
```sql
DROP TABLE IF EXISTS "journal_lines";
DROP TABLE IF EXISTS "journal_entries";
DROP TABLE IF EXISTS "accounting_settings";
DROP TABLE IF EXISTS "financial_years";
DROP TABLE IF EXISTS "accounts";
DROP TABLE IF EXISTS "account_groups";
DELETE FROM "_prisma_migrations" WHERE migration_name = '202612140001_m2_accounting_core_schema';
```

---

## M3 — Purchases, Purchase Returns, Approvals & Outbox (`20261215061413`, `20261215062500`)

### M3 Tables

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `purchases` | Purchase headers (`PUR/26-27/0001` on submit) | Unique `voucher_number`, unique `journal_entry_id`, `CHECK` on statuses/amounts/`round_off`, partial index `idx_purchases_vendor_bill_number` |
| `purchase_lines` | Product lines (`Decimal(14,3)` qty/wt, `Decimal(14,2)` rate/amount) | Unique `(purchase_id, line_no)`, `CHECK` on `unit`, positive qty/weight/rate, `bag_weight_kg` required for `BAG` |
| `purchase_charges` | Additional / deductible mandi charges | Unique `(purchase_id, line_no)`, `CHECK` on `charge_type`, `direction` (`ADD`/`DEDUCT`), `amount > 0` |
| `purchase_returns` | Return headers (`PRT/26-27/0001` on submit) | Unique `voucher_number`, unique `journal_entry_id`, FK to `purchases`, `parties`, `journal_entries` |
| `purchase_return_lines` | Line-level returned quantities & tax | Unique `(purchase_return_id, line_no)`, FK to `purchase_lines` & `products` |
| `approval_policies` | Configurable amount-ranged approval rules | `CHECK (min_amount >= 0 AND (max_amount IS NULL OR max_amount > min_amount))` |
| `approval_policy_levels` | Ordered approver roles per policy | Unique `(policy_id, level_no)`, FK to `roles` |
| `approval_requests` | In-flight/completed approval instances | Unique `(entity_type, entity_id, round_no)`, partial unique index `uq_approval_requests_one_pending_per_entity` (`WHERE status = 'PENDING'`) |
| `approval_steps` | Immutable level snapshot for each request | Unique `(request_id, level_no)`, partial unique index `uq_approval_steps_one_pending_per_request` (`WHERE status = 'PENDING'`) |
| `approval_actions` | Append-only audit trail of SUBMIT/APPROVE/REJECT/RETURN/CANCEL | Protected by `trg_approval_actions_append_only` (`BEFORE UPDATE OR DELETE`) and `trg_approval_actions_no_truncate` (`BEFORE TRUNCATE`) |
| `domain_events` | Transactional outbox for M8 notifications | Indexed on `(processed_at, created_at)` and `(entity_type, entity_id)` |

### Manual Rollbacks (M3)

#### Rollback `20261215062500_m3_prt_number_series`
Restore the previous M2 `next_voucher_number` definition from `202612140002_m2_accounting_triggers_and_series/migration.sql` and run:
```sql
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261215062500_m3_prt_number_series';
```

#### Rollback `20261215061413_m3_purchases_and_approvals`
```sql
DROP TRIGGER IF EXISTS "trg_approval_actions_no_truncate" ON "approval_actions";
DROP TRIGGER IF EXISTS "trg_approval_actions_append_only" ON "approval_actions";
DROP FUNCTION IF EXISTS prevent_approval_actions_truncate();
DROP FUNCTION IF EXISTS prevent_approval_actions_mutation();
DROP TABLE IF EXISTS "domain_events";
DROP TABLE IF EXISTS "approval_actions";
DROP TABLE IF EXISTS "approval_steps";
DROP TABLE IF EXISTS "approval_requests";
DROP TABLE IF EXISTS "approval_policy_levels";
DROP TABLE IF EXISTS "approval_policies";
DROP TABLE IF EXISTS "purchase_return_lines";
DROP TABLE IF EXISTS "purchase_returns";
DROP TABLE IF EXISTS "purchase_charges";
DROP TABLE IF EXISTS "purchase_lines";
DROP TABLE IF EXISTS "purchases";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261215061413_m3_purchases_and_approvals';
```

---

## M4 — Excel Automation & Background Worker Tables (`20261215104650_m4_excel_automation`)

| Table | Purpose | Key Constraints, Triggers & Indexes |
| --- | --- | --- |
| `purchase_import_batches` | Batch header per upload (`IMP/26-27/0001`) | Unique `batch_number`, `CHECK` on `file_count >= 1` and `status` |
| `purchase_import_files` | File metadata, SHA-256 checksum, progress & counts | `CHECK` on `size_bytes > 0`, `format`, `progress_percent`, `status`; indexes on `sha256`, `batch_id`, `status` |
| `purchase_import_groups` | Staged purchase voucher (`PER_ROW`, `BY_BILL_NUMBER`, `BY_VENDOR_DATE`) | Unique `purchase_id` (prevents double import), `CHECK` on `status` and non-negative totals/`round_off` |
| `purchase_import_rows` | Staged spreadsheet rows (`raw_data` + editable `mapped_data`) | Unique `(file_id, sheet_name, row_number)`, trigger `trg_purchase_import_rows_raw_immutable` prevents `raw_data` mutation |
| `purchase_import_row_edits` | Immutable audit log of field edits during review | Protected by `trg_purchase_import_row_edits_append_only` (`UPDATE`/`DELETE`) and `trg_purchase_import_row_edits_no_truncate` |
| `import_mapping_templates` | Reusable per-vendor / sheet header templates | `CHECK` on `grouping_mode` and `vendor_source`; indexed on `(vendor_id, is_active)` |
| `import_field_synonyms` | Built-in EN/Hinglish & custom column synonyms | Unique `(field_key, synonym)`, indexed on `synonym` |
| `vendor_aliases` | Learned vendor raw-name mappings | Unique `alias`, FK `party_id -> parties` |
| `product_aliases` | Learned product raw-name mappings | Unique `alias`, FK `product_id -> products` |
| `background_jobs` | PostgreSQL job queue (`SELECT ... FOR UPDATE SKIP LOCKED`) | `CHECK` on `status` (`QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`); indexed on `(status, run_after)` |

### Manual Rollback (`20261215104650_m4_excel_automation`)
```sql
DROP TRIGGER IF EXISTS "trg_purchase_import_row_edits_no_truncate" ON "purchase_import_row_edits";
DROP TRIGGER IF EXISTS "trg_purchase_import_row_edits_append_only" ON "purchase_import_row_edits";
DROP TRIGGER IF EXISTS "trg_purchase_import_rows_raw_immutable" ON "purchase_import_rows";
DROP FUNCTION IF EXISTS prevent_import_row_edits_truncate();
DROP FUNCTION IF EXISTS prevent_import_row_edits_mutation();
DROP FUNCTION IF EXISTS prevent_import_row_raw_data_mutation();
DROP TABLE IF EXISTS "background_jobs";
DROP TABLE IF EXISTS "product_aliases";
DROP TABLE IF EXISTS "vendor_aliases";
DROP TABLE IF EXISTS "import_field_synonyms";
DROP TABLE IF EXISTS "import_mapping_templates";
DROP TABLE IF EXISTS "purchase_import_row_edits";
DROP TABLE IF EXISTS "purchase_import_rows";
DROP TABLE IF EXISTS "purchase_import_groups";
DROP TABLE IF EXISTS "purchase_import_files";
DROP TABLE IF EXISTS "purchase_import_batches";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261215104650_m4_excel_automation';
```
*(Restore `next_voucher_number` from `20261215062500_m3_prt_number_series/migration.sql` if removing `'IMP'`.)*

---

## M5 — Pickup & Inventory Tables (`20261217115850_m5_pickup_and_inventory`)

| Table | Purpose | Key Constraints, Triggers & Indexes |
| --- | --- | --- |
| `stock_movements` | Append-only KG stock ledger (`Decimal(14,3)`) | Unique `posting_key`, unique `reverses_movement_id`, `CHECK` on nonzero qty / direction / units / types, triggers `trg_stock_movements_immutable` (`UPDATE`/`DELETE`), `trg_stock_movements_no_truncate`, `trg_stock_movements_sync_balance`; indexes `(warehouse_id, product_id, movement_date, id)`, `(product_id, movement_date)`, `(source_type, source_id)` |
| `stock_balances` | Transactional cache per `(warehouse_id, product_id)` | Composite PK `(warehouse_id, product_id)`, trigger `trg_stock_balances_non_negative` blocks negative balance unless `app.allow_negative_stock = 'on'` |
| `pickups` | Planned/executed vendor pickups (`PKP/26-27/XXXX`) | Unique `pickup_number`, `CHECK` on statuses/weights, trigger `trg_pickups_unique_active_vehicle` enforces single active pickup per normalized vehicle when setting enabled |
| `pickup_lines` | Line-level ordered vs actual weights | Unique `(pickup_id, line_no)`, `CHECK` on positive ordered & non-negative actuals |
| `pickup_status_history` | Append-only status transition audit | Protected by `trg_pickup_status_history_immutable` & `trg_pickup_status_history_no_truncate` |
| `stock_documents` | Header for `DISPATCH`, `TRANSFER`, `ADJUSTMENT`, `OPENING_STOCK` | Unique `document_number` (`DSP`/`TRF`/`ADJ`/`OPS`), `CHECK` on type/status/direction & `from_warehouse_id <> to_warehouse_id` |
| `stock_document_lines` | Line weights & units for stock documents | Unique `(document_id, line_no)`, `CHECK` on positive qty/weight |
| `stock_thresholds` | Global (`warehouse_id IS NULL`) & per-godown minimums | Partial unique indexes `uq_stock_thresholds_global_prod` and `uq_stock_thresholds_wh_prod` |
| `stock_alerts` | Active (`OPEN`/`ACKNOWLEDGED`) & `RESOLVED` low-stock alerts | Partial unique indexes `uq_stock_alerts_active_global` & `uq_stock_alerts_active_wh` prevent duplicate active alerts |
| `purchase_return_lines` *(altered)* | Added nullable `warehouse_id` FK -> `warehouses` | Required on submit when inventory enabled and purchase line already has received stock |

### Manual Rollback (`20261217115850_m5_pickup_and_inventory`)
```sql
DROP TRIGGER IF EXISTS "trg_pickup_status_history_no_truncate" ON "pickup_status_history";
DROP TRIGGER IF EXISTS "trg_pickup_status_history_immutable" ON "pickup_status_history";
DROP TRIGGER IF EXISTS "trg_pickups_unique_active_vehicle" ON "pickups";
DROP TRIGGER IF EXISTS "trg_stock_balances_non_negative" ON "stock_balances";
DROP TRIGGER IF EXISTS "trg_stock_movements_sync_balance" ON "stock_movements";
DROP TRIGGER IF EXISTS "trg_stock_movements_no_truncate" ON "stock_movements";
DROP TRIGGER IF EXISTS "trg_stock_movements_immutable" ON "stock_movements";
DROP TABLE IF EXISTS "stock_alerts";
DROP TABLE IF EXISTS "stock_thresholds";
DROP TABLE IF EXISTS "stock_document_lines";
DROP TABLE IF EXISTS "stock_documents";
DROP TABLE IF EXISTS "pickup_status_history";
DROP TABLE IF EXISTS "pickup_lines";
DROP TABLE IF EXISTS "pickups";
DROP TABLE IF EXISTS "stock_balances";
DROP TABLE IF EXISTS "stock_movements";
ALTER TABLE "purchase_return_lines" DROP COLUMN IF EXISTS "warehouse_id";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20261217122000_m5_fix_balance_and_vehicle_triggers', '20261217115850_m5_pickup_and_inventory');
```
*(Restore `next_voucher_number` from `20261215104650_m4_excel_automation/migration.sql` if removing `'DSP'`, `'TRF'`, `'ADJ'`, `'OPS'`.)*
