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
