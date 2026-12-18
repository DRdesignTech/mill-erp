# Backend Milestone M0 - Assumptions & Setup Log

## 1. Fixes Applied to the Existing `server/` Setup
1. **Renamed `prisma7.config.ts` -> `prisma.config.js`**: Prisma 7 looks for `prisma.config.ts` or `prisma.config.js` automatically; the unusually named `prisma7.config.ts` required `--config` on every command. Using `prisma.config.js` (CommonJS, matching `"type": "commonjs"`) lets `npx prisma ...` and all `npm run db:*` scripts work natively on Windows PowerShell without extra flags.
2. **Replaced Initial Prototype Schema & `db push` Workflow**: Removed the earlier ad-hoc `initDb` raw SQL table setup in favor of proper Prisma migrations (`prisma/migrations/`) with PostgreSQL extensions (`pgcrypto`, `pg_trgm`, `citext`), triggers, functions, and indexes.
3. **Updated `package.json` Scripts & Added `eslint.config.js`**: Added `db:migrate`, `db:deploy`, `db:reset`, and `test` (`node --test --test-concurrency=1 tests/*.test.js`). Kept `db:push` for reference while documenting `db:migrate` / `db:deploy` as the required migration workflow. Added `eslint.config.js` (ESLint 10 flat config) so `npm run lint` executes cleanly on `src/`, `prisma/seed.js`, and `tests/`.
4. **Recreated Empty `src/models/` Folder**: Maintained the empty `src/models/` directory per Section 3/4 convention (Prisma schema is the model layer; no files placed in `src/models/`).
5. **Updated `.env.example` & Startup Validation**: Added all required M0 environment variables (`PORT`, `NODE_ENV`, `CLIENT_ORIGIN`, `DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS`, `COOKIE_SECURE`, `STORAGE_DRIVER`, `LOCAL_UPLOAD_DIR`, `MAX_UPLOAD_MB`, `USER_CODE_PREFIX`, `LOCKOUT_MAX_ATTEMPTS`, `LOCKOUT_MINUTES`, `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`, `SEED_DEMO_USERS`, `DEMO_USER_PASSWORD`, `EMAIL_DRIVER`, `AWS_*`). Startup fails fast via Zod if required secrets/URLs are missing.

## 2. Packages Added in M0 (Section 3.8)
| Package | Type | Reason |
| --- | --- | --- |
| `swagger-ui-express` | dependency | Serves interactive OpenAPI 3.0 documentation at `/docs` |
| `supertest` | devDependency | HTTP integration tests with Node's built-in `node:test` runner |

## 3. Sensible Defaults & Design Decisions
1. **Role Codes Aligned to Frontend (`OW`, `AC`, `PM`, `PE`, `SM`, `SE`)**: Stored the frontend's 2-letter role codes in `roles.code` instead of `OWNER`/`ACCOUNTANT`/etc. Both `OW` and `OWNER` are explicitly blocked in `POST /api/v1/users` (returning `403 FORBIDDEN`) so Owners can only be created via seed.
2. **Role `idLetter` Mapping (Section 7A)**:
   - `OW` (Owner) = `O`
   - `AC` (Accountant) = `A`
   - `PM` (Purchase Manager) = `P`
   - `PE` (Purchase Executive) = `E` (avoids collision with `P` for Purchase Manager)
   - `SM` (Store Manager) = `S`
   - `SE` (Sales Executive) = `L` (avoids collision with `S` for Store Manager)
3. **Permission Keys**: Used the exact 67 permission keys across the 14 modules from `frontend/src/utils/permissions.js` (e.g., `admin.users`, `admin.roles`, `admin.activity`, `admin.approvals`, `admin.settings`, `vendors.*`, `customers.*`, `documents.view`, `documents.financial`). `GET/POST/PATCH /users` checks `admin.users`; `/roles` & `/permissions` check `admin.roles`; `/activity` checks `admin.activity`; `/settings` checks `admin.settings`; `POST / GET /files` checks `documents.view`; `DELETE /files/:id` checks `documents.financial`.
4. **Refresh Token Rotation & Reuse Detection**: Refresh tokens are 48-byte random opaque tokens hashed with SHA-256 before persistence in `refresh_tokens` with a `family_id`. Reusing a previously rotated/revoked token revokes the entire `family_id` and returns `401 UNAUTHENTICATED`.
5. **Account Lockout**: Default `LOCKOUT_MAX_ATTEMPTS = 5` and `LOCKOUT_MINUTES = 15`. Failed logins increment `failed_attempts`; reaching the threshold sets `locked_until` and returns `429 RATE_LIMITED` (or `401` with lock notice—implemented as `429 RATE_LIMITED` with clear retry timestamp so automated checks distinguish lockout from bad password).
6. **File Storage & Virus Scan Hook**:
   - Local driver stores files in `LOCAL_UPLOAD_DIR` (resolved outside `src/` and never served statically) using random UUID keys (`YYYY/MM/<uuid>.<ext>`).
   - File validation verifies magic-byte signatures (`JPG`, `PNG`, `PDF`, `XLSX/ZIP`, `XLS/OLE2`) and UTF-8 text sanity for `CSV`, rather than trusting file extensions alone.
   - Download URLs (`/api/v1/files/:id/url`) issue HMAC-SHA256 signed tokens valid for 120 seconds, redeemed at `GET /api/v1/files/download/:token` (public signed endpoint without needing an Authorization header on `<img src>` or browser download links).
   - `scanFileBuffer(buffer, meta)` hook in `src/lib/virusScanner.js` defaults to a clean pass-through stub ready for ClamAV integration.
   - S3 storage driver (`src/lib/storage/s3Storage.js`) implements the full driver interface (`save`, `getSignedUrl`, `readStream`, `remove`) as a clearly documented stub when AWS credentials are not configured.
7. **Email Sender Stub**: `src/lib/mailer.js` implements a driver interface (`console` in development logs reset links to stdout without exposing secrets in production; SMTP/SES can be plugged in later).
8. **Optimistic Locking**: `PATCH /api/v1/users/:id` and `PUT /api/v1/settings` support an optional `version` integer field; if provided and mismatched, the service throws `409 CONFLICT`.
9. **Test Database Isolation**: Tests run against `TEST_DATABASE_URL` (default `mill_erp_test` on the same PostgreSQL instance) and never touch development data in `mill_erp`.
10. **Strict `.env` Configuration**: `src/configs/env.js` removes all hardcoded `.default(...)` values and HMAC fallback derivations; every setting (`PORT`, `NODE_ENV`, `CLIENT_ORIGIN`, `DATABASE_URL`, JWT secrets/TTLs, cookie/lockout/storage/email/owner vars) must come from `.env`, with legacy aliases supported (`JWT_SECRET`, `JWT_EXPIRES_IN`, `UPLOAD_DIR`).
11. **Standalone Owner Seed & Financial Year Rollover**: Extracted `prisma/seedOwner.js` (`npm run db:seed:owner`, shared by `prisma/seed.js`) to validate `.env` Owner credentials and check whether an Owner account or email already exists in DB. Added migration `202612110004_m0_auto_init_number_series` so `next_voucher_number` auto-initializes new financial years (`0001`) for allowed prefixes (`PUR`, `INV`, `RCT`, `PAY`, `EXP`, `PKP`, `JV`, `CN`, `DN`).
12. **Frontend Handoff Guide**: Added `server/API.README.md` mapping all 28 `/api/v1` endpoints to their exact routes, components, and services in `frontend/src/`.

---

## M1 — Master Data Assumptions & Design Decisions

1. **Non-Yearly Number Series (`financialYear = 'ALL'`)**: Master codes (`VND-0001`, `CUS-0001`, `TRN-0001`, `PRD-0001`, `WH-01`) use `number_series` with `financial_year = 'ALL'` and a hyphenated prefix (`VND-`, `CUS-`, `TRN-`, `PRD-`, `WH-`) so they increment atomically inside the caller's transaction via `next_voucher_number(code, 'ALL')` and never reset across financial years.
2. **AES-256-GCM Encryption (`DATA_ENCRYPTION_KEY`)**: Bank account numbers (`party_bank_accounts.account_number_enc` and `company_bank_accounts.account_number_enc`) are encrypted using Node's built-in `crypto` (`aes-256-gcm`) with a 12-byte random IV/nonce per encryption, stored as `<ivHex>:<tagHex>:<cipherHex>`. Startup validates `DATA_ENCRYPTION_KEY` (64-char hex = 32 bytes). **Backup Warning**: `DATA_ENCRYPTION_KEY` must be backed up securely in your secrets vault; losing or rotating it without re-encrypting existing rows makes stored bank account numbers permanently unrecoverable (`account_last4` remains readable for display).
3. **GSTIN State-Code Validation**: When both `gstin` and `state` are provided on a party, the first two digits of `gstin` are checked against the standard Indian GST state code table (`01`–`38`, e.g., `27` = Maharashtra, `23` = Madhya Pradesh, `22` = Chhattisgarh, `36` = Telangana, `24` = Gujarat); mismatches return `422 VALIDATION_ERROR`.
4. **Duplicate Party Detection (`DUPLICATE_SUSPECTED`)**: Same-type GSTIN conflicts always return `409 CONFLICT`. Same-type matching `(lower(name), mobile)` returns `409 DUPLICATE_SUSPECTED` with the matching record unless `allowDuplicate: true` is sent.
5. **Import Limits (`IMPORT_MAX_UPLOAD_MB`, `IMPORT_MAX_ROWS`)**: Configurable via `.env` (5 MB and 5000 rows in `.env.example`). Legacy `.xls` files are rejected with a `422 VALIDATION_ERROR` instructing the user to re-save as `.xlsx` or `.csv`. Formula cells are never evaluated (`cell.result` text used if cached, or flagged if missing). Exported `errors.csv` cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` to prevent CSV formula injection.
6. **Role Permission Mapping for M1**: Seeded `parties.vendors.*`, `parties.customers.*`, `parties.bank.view`, `products.view`, `products.edit`, `warehouses.view`, `warehouses.edit`, `banks.view`, `banks.edit`, `imports.parties`. For transporter endpoints, `parties.vendors.*` permissions govern access per Section 4.

---

## M2 — Accounting Core Assumptions & Proposals

1. **M1 `POST /api/v1/parties` Route Compatibility**: Restored `POST /api/v1/parties` alongside the existing `/vendor`, `/customer`, `/transporter` route aliases in `src/routes/party.routes.js` so M1 test suites and generic clients continue to work seamlessly.
2. **Bank Ledger Naming & Numbering**: Automatically created Bank ledger accounts start at code `1500` upward and are named `"${bank.bankName} - XXXX${bank.accountLast4}"`. The full bank account number never appears in the ledger name or logs.
3. **`allowManualPosting` Defaults on System Accounts**: Cash (`1001`), Bank accounts (`1500+`), Capital (`3001`), Retained Earnings (`3002`), Direct/Indirect Expenses (`5100..6006`), Other Income (`4100`), Other Payables (`2200`), and Round Off (`4200`, `6100`) default to `allowManualPosting = true` so accountants can create manual journal and contra vouchers. System/control accounts (`1100`, `1150`, `1200`, `1300..1303`, `2001`, `2050`, `2100..2103`, `3999`, `4001`, `4002`, `5001`, `5002`) default to `allowManualPosting = false`. Control accounts (`1100`, `2001`) are allowed in manual journals when the caller holds `accounting.journal.control` (Proposal — confirm with accountant).
4. **Split Round-Off Accounts (`4200` / `6100`)**: Pure posting rules route positive rounding differences (credit) to `4200 Round Off Gain` and negative rounding differences (debit) to `6100 Round Off Loss` (default `accounting_settings.roundOffAccountId` points to `6100`). Confirm with accountant whether split `4200/6100` or single `6100` is preferred.
5. **Control-Account Party Type Guard**: `1100 Sundry Debtors` accepts only `CUSTOMER` parties; `2001 Sundry Creditors` accepts `VENDOR` and `TRANSPORTER` parties. Unallocated customer/vendor advances in receipt/payment rules route to non-control accounts `2050` / `1150`.
6. **Permission Mapping Proposal (Section 9)**: Added 10 `accounting.*` permissions (`OW` has all 10; `AC` has 9 — excluding `accounting.periods.manage` for lock date & FY creation; operational roles `PM`, `PE`, `SM`, `SE` have none). All existing `accounting.view/create/edit` keys remain intact.
7. **Truncate Protection & Test Isolation**: `trg_journal_entries_no_truncate` and `trg_journal_lines_no_truncate` block `TRUNCATE` in normal SQL operation; `tests/testHelpers.js` disables/re-enables only the truncate triggers inside a transaction when resetting `mill_erp_test`.
8. **Optional Demo Journals in Dev**: `prisma/seed.js` seeds 2 sample manual journals when `SEED_DEMO_USERS=true` and `NODE_ENV !== 'production'` (and never during test runs unless `seedDemoJournals: true`), so dev reports have initial data while test suites start with zeroed ledgers.

---

## M3 — Purchases, Returns & Approval Engine Assumptions

1. **Rate & Quantity Precision**: M1 does not carry a rate precision, so M3 uses `Decimal(14,2)` for `rate` (matching M1/M2 money precision), `Decimal(14,3)` for `quantity`, `bagWeightKg`, and `weightKg`, `Decimal(5,2)` for `taxRate`, and `Decimal(14,2)` for all monetary subtotals/totals.
2. **Round-Off Handling**: `purchase.roundNetPayableToRupee` defaults to `true`, rounding `subtotal + taxTotal + chargesAdd - chargesDeduct` half-up to the nearest rupee and storing `roundOff = rounded - raw` (`[-0.50, +0.50]`). Negative `roundOff` routes to `4200 Round Off Gain` (`CREDIT`), positive `roundOff` routes to `6100 Round Off Loss` (`DEBIT`).
3. **Commission Direction & Charge Heads**: `purchase.commissionDirection` defaults to `'ADD'` (editable via `PUT /api/v1/settings`). Charge-to-account mappings default to `LOADING -> 5110`, `TRANSPORTATION -> 5100`, `LABOUR -> 5120`, `COMMISSION -> 5130`, `OTHER -> 6006`.
4. **Purchase Tax Split (CGST/SGST vs IGST)**: Line `taxRate`/`taxAmount` sums to `taxTotal`. On approval posting, if vendor GSTIN prefix or state matches company state (`app_settings.company`), `taxTotal` splits 50/50 into `1301 GST Input CGST` and `1302 GST Input SGST` (half-up with exact remainder on SGST); otherwise it posts 100% to `1303 GST Input IGST`.
5. **Cancellation Reversal Date**: When Owner cancels an `APPROVED` purchase or purchase return via `POST .../cancel`, `reversalDate` is optional and defaults to the document's `purchaseDate` / `returnDate` (so cancelling an entry in a locked period fails with `422 PERIOD_LOCKED` unless the Owner supplies an open `reversalDate`).
6. **Backward Compatibility for `purchases.edit`**: M0/M1 seeded `purchases.edit`, while M3 introduces `purchases.update`. Both are seeded for `PM` and `PE` (and `OW`) and `PATCH /purchases/:id` / attachment upload+delete accept either permission (`requireAnyPermission(['purchases.update', 'purchases.edit'])`).
7. **Purchase Return Number Series (`PRT`)**: Added migration `20261215062500_m3_prt_number_series` updating `next_voucher_number` to allow `'PRT'` (`PRT/26-27/0001`), assigned atomically on first submit.

---

## M4 — Excel Automation & Background Worker Assumptions

1. **ADR: Node.js (`exceljs` + `csv-parse`) vs Separate Python Service**: Chose Node.js inside the existing server/worker codebase (`exceljs` streaming `WorkbookReader` + `csv-parse`) rather than deploying a separate Python microservice. Reasons:
   - Single codebase & deployment target (`npm run start` + `npm run worker`), zero extra container/IPC hop.
   - Shares the exact `Prisma`, `Decimal.js`, M1 master caches, and M3 `purchaseCalculator` / `createPurchaseInTx` / `submitPurchaseInTx` functions inside one ACID PostgreSQL transaction on group approval.
   - Tradeoff: requires LibreOffice `soffice` only if legacy binary `.xls` files must be converted automatically.
2. **Legacy `.xls` Support on Current Host**: Checked host `PATH` and standard LibreOffice directories — `soffice` is **not installed** (`xlsSupported: false`). Consequently, `GET /imports/purchases/limits` reports `xlsSupported: false` and `.xls` uploads fail fast with `422 XLS_UNSUPPORTED` ("Please save the file as .xlsx and upload again"). Setting `LIBREOFFICE_PATH` or installing LibreOffice in the production container enables `.xls` conversion automatically.
3. **5,000-Row Performance Benchmark (Measured)**: `tests/m4ExcelImportPipeline.test.js` generated a realistic 5,000-row `.xlsx` file and executed full streaming parse, date/currency normalization, entity matching, duplicate indexing, validation, and PostgreSQL bulk staging in **`4647 ms`** (~4.65s, RSS delta `58.8 MB`, budget `< 60s`).
4. **Job Queue & Worker Topology**: Implemented `background_jobs` on PostgreSQL using `SELECT ... FOR UPDATE SKIP LOCKED`, heartbeats, stale lock reclaim (`import.workerStaleLockSeconds = 120`), and exponential backoff (max 3 attempts). Standalone process runs via `npm run worker` (`src/worker.js`); development convenience `WORKER_INLINE=true` triggers async processing on upload, while production runs `npm run worker` separately (`WORKER_INLINE=false` default when `NODE_ENV !== 'development'`).
5. **Security Protections**: Zero formula evaluation (reads cached results only; missing cached results yield `FORMULA_NO_VALUE`), OOXML ZIP Central Directory inspection blocking `vbaProject.bin`, executables, `.xlsm`/`.xlsb`, uncompressed > 200 MB or compression ratio > 100 (`MACRO_FILE_REJECTED`, `ZIP_BOMB_DETECTED`), and `'...` formula prefix escaping on exported error reports (`error-report.xlsx`).
6. **Calculation Mismatch & No Silent Mutation**: When a sheet line/net amount differs from `quantity × rate` or server totals beyond `import.calculationToleranceRupees` (`"1.00"`), M4 flags `CALCULATION_MISMATCH` without modifying money numbers and requires explicit reviewer choice (`useCalculated: true` or editing row fields) before approval.
7. **After-Approve Behavior**: Controlled by `app_settings.import.afterApprove` (default `'SUBMIT'`), creating the M3 purchase (`source='EXCEL_IMPORT'`) and submitting it into the M3 approval workflow inside the same per-group transaction. Set to `'DRAFT'` if imports should stop at Draft purchases instead.
8. **Vendor Excel Onboarding & Open Questions**:
   - Standard template downloadable from `GET /api/v1/imports/purchases/sample-template`.
   - Open for client confirmation: (a) whether to bundle LibreOffice (`libreoffice-calc`) in production for legacy `.xls` files; (b) confirm 163 seeded Hinglish column synonyms (`Bori`, `Bhav`, `Hamali`, `Jins`, `Rakam`, `Tarikh`); (c) confirm `import.requireDifferentApprover` (`false` default so PM can import & approve PE uploads, or `true` if dual-control is mandatory even on PM uploads).

---

## M5 — Pickup & Inventory Assumptions & Open Questions

1. **Sequential Pickup State Machine (`PENDING -> PICKED_UP -> IN_TRANSIT -> DELIVERED`)**: Enforced strict sequential progression without skipping directly from `PENDING` to `IN_TRANSIT` or `DELIVERED`, and prevented cancelling a `DELIVERED` pickup (Owner must use `POST /pickups/:id/correct-receipt` to adjust erroneous delivered weights).
2. **Delivered Receipt Correction Sequencing**: `correctDeliveredReceipt` inserts replacement `PICKUP_RECEIPT` movements before `REVERSAL` movements inside one atomic transaction so reducing an earlier receipt (e.g. `1000kg -> 900kg` when `800kg` remains) succeeds cleanly whenever net post-correction stock is non-negative, while still failing with `409 INSUFFICIENT_STOCK_TO_REVERSE` if net stock would drop below zero.
3. **Synchronous + Queued Threshold Evaluation**: Outward & inward movements trigger threshold evaluation immediately inside the movement transaction via `stockService.registerPostMovementHook`, ensuring `OPEN`/`RESOLVED` alerts and domain events reflect immediately, while M4's `LOW_STOCK_CHECK` and `PICKUP_OVERDUE` background jobs also run periodically.
4. **Stock Adjustment Policy Units**: Reuses `approval_policies` (`entityType = 'STOCK_ADJUSTMENT'`) matching `totalWeightKg` (`<= 100` kg -> Level 1 `PM`; `> 100` kg -> `PM -> OW`), clamped to `100.01` when weights fall in `(100.000, 100.005]` so fractional excess over 100 kg always triggers Tier 2 escalation.
5. **Dual-Permission Compatibility**: Preserved M0/M1 keys (`pickups.edit`, `inventory.create`, `inventory.edit`, `production.view/edit`) alongside M5 granular keys (`pickups.update`, `pickups.receive`, `pickups.cancel`, `pickups.receipt.correct`, `pickups.history.view`, `pickups.view.all`, `inventory.ledger.view`, `inventory.dispatch`, `inventory.transfer`, `inventory.adjustment.*`, `inventory.document.reverse`, `inventory.openingstock.post`, `inventory.thresholds.manage`, `inventory.settings.manage`). Changing `inventory.allowNegativeStock` is restricted strictly to `OW` (Owner).
6. **Client Confirmation Items (M5)**:
   - Confirm variance flagging thresholds (`pickups.varianceFlagPercent = 2%`, `pickups.varianceFlagKg = 100 KG`) and weighbridge tolerance (`pickups.weighbridgeToleranceKg = 25 KG`).
   - Confirm single-active-vehicle constraint (`pickups.enforceVehicleSingleActive = true` across `PENDING`/`PICKED_UP`/`IN_TRANSIT`).
   - Confirm `overdueAfterDays = 2` default and whether `expectedDeliveryDate` is mandatory on pickup creation (currently optional).
   - Confirm adjustment approval threshold (`<= 100 kg` Purchase Manager only; `> 100 kg` Purchase Manager -> Owner).

---

## M6 — Sales & Money Assumptions (Part A)

1. **Auto-Approve Approval Policies (`approval_policies.autoApprove`)**: Added `autoApprove: boolean` to M3 `approval_policies`. When a submitted entity matches an active zero-level `autoApprove` policy (`RECEIPT` `<= 50,000`, `PAYMENT` `<= 25,000`, `EXPENSE` `<= 10,000`; `SALES_INVOICE` `autoApprove = false` by default per approval workflow unless enabled), submission logs `AUTO_APPROVED` with `actorId = NULL` and executes the entity's `onApproved` hook inside the same DB transaction.
2. **Full Party Ledger Settlement Model (`1100` / `2001`)**: Updated `customerReceiptPostingRule` and `vendorPaymentPostingRule` so approved receipts credit `1100 Sundry Debtors` for the full `receivedAmount` (and payments debit `2001 Sundry Creditors` for the full `paidAmount`) directly against the `partyId`, allowing receipts/payments to be allocated or re-allocated across invoices/purchases via `settlements` without generating extra GL transfers between advance and control accounts.
3. **Strict Payment Reference Text Protection**: `transactionId`, `rrn`, and `utr` accept strings only (`typeof === 'number'` rejected with `422` to protect 12-to-22-digit IDs from precision loss) and emit `LOOKS_LIKE_SPREADSHEET_NUMBER` warnings when scientific notation / trailing `.00` is detected.
4. **Immutable Invoice PDF Caching**: Approved sales invoices cache their rendered PDF bytes in file storage (`pdfStorageKey` / `pdfSha256`) on first PDF request after approval so subsequent downloads and `GET /api/v1/public/invoices/:token` return identical bytes even if customer or company profile details change later.
5. **Dual Permission Aliases**: Preserved existing M0 permissions (`sales.*`, `receipts.*`, `documents.view`, `customers.view`) alongside granular M6 permissions (`sales.invoice.*`, `receipts.allocate`, `receipts.attachments.*`, `outstanding.view`, `finance.settings.manage`).

---

## M6 — Sales & Money Assumptions & Client Questions (Part B)

6. **Seeded M6 Default Policies & Rules (Client Confirmation Required)**:
   - Default `autoApprove` thresholds seeded: `RECEIPT <= ₹1,00,000`, `PAYMENT <= ₹25,000`, `EXPENSE <= ₹10,000` (above these limits require Owner `OW`). `SALES_INVOICE` (`<= ₹1,00,000` AC, `> ₹1,00,000` AC -> OW), `SALES_RETURN` & `CREDIT_NOTE` (`<= ₹50,000` AC, `> ₹50,000` AC -> OW) require explicit approval (`autoApprove = false`).
   - Confirm whether `paymentModeRules` (`CHEQUE` requires `instrumentNumber`; `UPI` recommends `transactionId`/`rrn`; `NEFT`/`RTGS`/`BANK_TRANSFER` recommend `utr`; `IMPS` recommends `rrn`) should become `REQUIRED` instead of `RECOMMENDED` after staff onboarding.
7. **Sales Charges Taxability & Round-Off Defaults**:
   - `sales.chargesTaxable` defaults to `false` (freight/loading/other added after line GST), `sales.roundGrandTotalToRupee` defaults to `true`, and `sales.stockCheck` defaults to `'BLOCK'` (`'WARN'` skips dispatch cleanly when `allowNegativeStock = false`).
8. **Customer Excess Credit Refunds**:
   - Customer refunds (`POST /payments` with `payeeType: 'CUSTOMER'`) require `payments.refund.create` (Owner & Accountant only), validate refundable credit directly from locked `1100 Sundry Debtors` ledger balance (`credit - debit - pending refunds`) inside the transaction, and block over-refunds with `422 REFUND_EXCEEDS_CREDIT`.
9. **Negative Cash Guard (`finance.blockNegativeCash`)**:
   - Defaults to `false` (returns `NEGATIVE_CASH_WARNING` / `BANK_OVERDRAFT_WARNING` without blocking cash/bank payments or expenses); setting to `true` blocks negative `1001 Cash In Hand` balances with `422 NEGATIVE_CASH_BLOCKED`.
10. **Daily Overdue Job Cadence & Stages**:
    - `FINANCE_OVERDUE_CHECK` runs on M4's `background_jobs` queue (daily 1440-minute recurrence + `POST /finance/overdue-check`), emitting idempotent stage-keyed `CUSTOMER_PAYMENT_OVERDUE` (default days `1, 7, 30`) and `VENDOR_PAYMENT_DUE` (days `0, 1, 7, 30`) events under PostgreSQL advisory lock `pg_advisory_xact_lock`.


---

## M7 — Books & Reporting Assumptions (Part A)

1. **Closing Entry Visibility Rule (`closingVisibilitySql`)**: All M2/M7 financial reports (`reportService`, Day/Cash/Bank Book, General Ledger, Account Statements, Profit & Loss, Balance Sheet, GST Ledger Tie-Out) default to `includeClosing = false`, excluding any `CLOSING` entry (and any `REVERSAL` of a `CLOSING` entry, guarded with `COALESCE(..., '')`) whenever `fy_je.end_date >= toDate`. Reporting in subsequent financial years (`toDate > prior_fy.end_date`) naturally includes prior-year closing entries in opening balances so Income/Expense start at `0.00` and Retained Earnings/Closing Stock carry forward accurately.
2. **Stock Valuation & Year-End Continuity**: Year-end closing transfers all `INCOME` and `EXPENSE` balances AND adjusts `1200 Stock in Hand` to match the finalized year-end `stock_valuations` snapshot against `3002 Retained Earnings`. As a result, closed-year Retained Earnings equal the audited P&L Net Profit and the next FY opens cleanly with `Opening Stock == Prior Closing Stock Valuation`.
3. **Weighted-Average Stock Valuation Cost Basis**: `GET /stock-valuation/suggest` derives point-in-time KG quantities strictly from append-only `stock_movements` (`<= asOn`) and computes weighted-average cost/kg from `APPROVED`/`RETURNED` `purchase_lines` (`SUM(amount) / SUM(weight_kg)`, excluding GST ITC). Items with stock > 0 and zero approved purchases receive `rateSource: "NO_RATE"` for manual entry.
4. **Dual `/financial-years` & `/accounting/financial-years` Mounts**: Year close (`POST /:id/close`) and reopen (`POST /:id/reopen`) are mounted on both `/api/v1/financial-years` and `/api/v1/accounting/financial-years` to preserve M2 compatibility while matching M7 routes.
5. **Cash Expense Reconciliation Default**: Created/updated cash expenses (`paymentMode === 'CASH'`) record `reconciliationStatus = 'NOT_APPLICABLE'` (added via `chk_expenses_reconciliation_status` CHECK update) so cash expenses never pollute bank reconciliation queues.


---

## M7 — Bank Reconciliation Assumptions, Month-End Checklist & Client Questions (Part B)

### Technical & Accounting Assumptions (Part B)
6. **Exclusive Reconciliation Path**: An approved `bank_matches` record (`status = 'APPROVED'`) is the **only** mechanism that updates M6 `receipts`, `payments`, and `expenses` to `reconciliationStatus = 'RECONCILED'`, backed by partial unique indexes on `bank_match_lines` (`WHERE is_approved = true`) to guarantee 1-to-1 / many-to-many exclusivity under concurrency.
7. **Auto-Detection Precedence Over Saved Account Templates**: During statement parsing, `bankImportService` tries standard column-header synonym auto-detection first before falling back to saved `bank_statement_templates` (unless `templateId` was explicitly chosen or `NEEDS_MAPPING` triggered), preventing a custom CSV template on one account from breaking standard Excel statements on the same account.
8. **Digital PDF Policy & Privacy Rules**: `bank.pdfEnabled` defaults to `false`; when enabled, `pdfStatementParser` uses `pdf-parse` (`PDFParse`) to extract text and rejects scanned/image PDFs (`422 PDF_SCANNED_UNSUPPORTED`). PDF passwords stay in short-lived volatile memory during extraction only and are never stored or logged; bank account numbers are masked (`****1234`) across APIs and logs.
9. **Reconciliation Date Window & Auto-Approve Defaults**: `bank.dateWindowDays = 3`, `bank.maxStatementRows = 20000`, `bank.autoApproveHighConfidence = false`, `bank.segregationOfDuties = false`, and `bank.unmatchedAlertDays = 7`.

### Accountant Month-End & Year-End Closing Checklist
1. Ensure all `DRAFT` / `PENDING_APPROVAL` vouchers and `PENDING`/`IN_TRANSIT` pickups for the month are completed or cancelled.
2. Upload bank statements (`POST /api/v1/bank/statements`), review suggestions (`POST /api/v1/bank/statements/:id/match`), create vouchers for bank charges/interest (`POST /api/v1/bank/rows/:id/create-voucher`), approve matches, and confirm `GET /api/v1/bank/reconciliation` shows `difference = "0.00"`.
3. Inspect `GET /api/v1/books/cash-book` for any `negativeBalanceDates` warnings.
4. Reconcile GST Output (`2101`–`2103`) and Input ITC (`1301`–`1303`) using `GET /api/v1/gst/summary` (`ledgerTieOut.isMatched === true`).
5. Record Closing Stock Valuation (`GET /api/v1/stock-valuation/suggest` -> `POST /api/v1/stock-valuation`).
6. Verify `GET /api/v1/accounting/reports/trial-balance` (`isBalanced === true`, `3999` warning cleared) and review `profit-and-loss` + `balance-sheet` (`difference === "0.00"`).
7. Set period lock date (`PUT /api/v1/accounting/settings/lock-date`) on or after period/year end, then close the Financial Year (`POST /api/v1/financial-years/:id/close`).

### Questions for Client Confirmation (M7)
- Should `bank.segregationOfDuties` (preventing the matcher from approving their own match) and `bank.autoApproveHighConfidence` (auto-approving 100%-confidence UTR/RRN matches) be enabled at go-live?
- Should `books.showAdvancesSeparately` (reclassifying negative `1100`/`2001` party balances to Customer/Vendor Advances on the Balance Sheet) remain `true` by default for CA statutory presentation?
- Will internet banking downloads include `.pdf` statements directly (enable `bank.pdfEnabled = true`) or strictly Excel/CSV exports?
- Confirm `bank.chargeKeywords` and `bank.interestKeywords` lists to customize bank fee and interest auto-suggestions for Gondia local banks.
