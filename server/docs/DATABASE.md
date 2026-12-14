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
