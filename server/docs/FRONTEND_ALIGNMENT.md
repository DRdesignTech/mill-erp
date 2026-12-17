# Frontend Alignment Report

Read-only inspection performed on `frontend/` (`src/utils/permissions.js`, `src/utils/constants.js`, `src/routes/`, `src/dummyData/`, `src/services/`, `src/store/`, `package.json`, `vite.config.js`). Nothing outside `server/` was modified.

---

## 1. Matches
- **Six Roles**: Both frontend and backend model the same six roles: Owner (`OW`), Accountant (`AC`), Purchase Manager (`PM`), Purchase Executive (`PE`), Store Manager (`SM`), and Sales Executive (`SE`).
- **CORS Origin**: Frontend runs on Vite dev server (`http://localhost:5173`, configured via `CLIENT_ORIGIN` in `server/.env` with `credentials: true` for httpOnly refresh cookies).
- **JSON Field Naming**: Frontend uses `camelCase` across Redux state and service payloads (`roleCode`, `createdAt`, `lastLogin`, `bagWeightKg`, `financialYear`, `voucherNumber`). Backend M0 follows `camelCase` JSON envelopes (`{ data, meta }` / `{ error }`).
- **Voucher Number Series**: Frontend `VOUCHER_PREFIXES` (`PUR/26-27/`, `INV/26-27/`, `RCT/26-27/`, `PAY/26-27/`, `EXP/26-27/`, `PKP/26-27/`, `JV/26-27/`, `CN/26-27/`, `DN/26-27/`) matches M0 `number_series` and `next_voucher_number(code, financial_year)` for FY April–March (`26-27`).
- **Company & Mill Defaults**: `bagWeightKg: 50`, `financialYear: "2026-27"`, financial year start month `4` (April), and maker-checker rule match frontend `SEED_COMPANY_SETTINGS` and `ASSUMPTIONS.md`.
- **Financial & Weight Precision**: Frontend stores money in integer paise (`Decimal(14,2)` in DB) and weight with 3 decimal places (`Decimal(14,3)` in DB).
- **File Extensions**: Frontend `FileUploader` and `ExcelUploadPage` accept `.jpg`, `.jpeg`, `.png`, `.pdf`, `.xlsx`, `.xls`, `.csv`, matching M0 storage validation.
- **Demo Users**: Frontend `SEED_USERS` lists the 6 role emails (`owner@demo.in`, `accounts@demo.in`, `purchase.manager@demo.in`, `purchase.exec@demo.in`, `store@demo.in`, `sales@demo.in`).

---

## 2. Differences (Backend Aligned to Frontend per Section 1)
1. **Role Codes (`OW` vs `OWNER`, etc.)**:
   - *Spec Section 5/6*: Uses `OWNER`, `ACCOUNTANT`, `PURCHASE_MANAGER`, `PURCHASE_EXECUTIVE`, `STORE_MANAGER`, `SALES_EXECUTIVE`.
   - *Frontend (`src/utils/constants.js`, `src/utils/permissions.js`)*: Uses short 2-letter codes `OW`, `AC`, `PM`, `PE`, `SM`, `SE`.
   - *Backend Decision*: Stored `OW`, `AC`, `PM`, `PE`, `SM`, `SE` in `roles.code` so `/auth/login`, `/me`, and `/roles` match the frontend directly. `idLetter` values remain `O`, `A`, `P`, `E`, `S`, `L` as specified in Section 7A.
2. **Permission Keys**:
   - *Spec Section 6/7*: Suggests `users.view/.create/.edit`, `roles.view/.edit`, `activity.view`, `settings.view/.edit`, `parties.vendors.*`, `parties.customers.*`, `documents.*`.
   - *Frontend (`src/utils/permissions.js`)*: Uses `admin.users`, `admin.roles`, `admin.activity`, `admin.approvals`, `admin.settings`, `vendors.view/.create/.edit/.import/.sensitive`, `customers.view/.create/.edit/.import`, `imports.*`, `purchases.*`, `pickups.*`, `inventory.*`, `production.*`, `sales.*`, `receipts.*`, `payments.*`, `expenses.*`, `accounting.*`, `bank.*`, `reports.*`, `documents.view`, `documents.financial`.
   - *Backend Decision*: Seeded **all frontend permission keys** (56 keys across 14 modules) and mapped M0 endpoints to them (`admin.users`, `admin.roles`, `admin.activity`, `admin.settings`, `documents.view`, `documents.financial`).
3. **Landing Pages**:
   - *Prompt Summary Table*: Listed role-specific landing pages (`/receipts`, `/approvals`, `/pickups`, `/inventory/stock`, `/sales/invoices`).
   - *Actual Frontend (`frontend/src/utils/constants.js`)*: Currently sets `landing: '/dashboard'` for all six roles (`ROLES`), and `AppRoutes.jsx` redirects `/` to `/login`.
4. **Auth Login Identifier & User Shape**:
   - Frontend `LoginPage.jsx` currently sends `{ email, password }`; backend `POST /api/v1/auth/login` accepts `{ identifier, password }` (and also accepts `email` as an alias for `identifier` for smooth compatibility) where `identifier` matches either case-insensitive `email` or uppercase `userCode` (`JME26OAAA000`).
   - Frontend `authSlice.js` expects `currentUser` with `id`, `name`, `email`, `mobile`, `roleCode`, `designation`, `status` (`'Active' | 'Inactive'`), `lastLogin`, `createdAt`. Backend returns all of those plus `userCode`, `isActive`, `mustChangePassword`, `lastLoginAt`, `roleId`, and top-level `{ user, roleCode, permissions, accessToken }` on `/auth/login` and `/me`.
5. **Project Directory Layout**:
   - Frontend lives inside `frontend/` (`C:\DDPL\Work\mill-erp\frontend`) while backend lives inside `server/` (`C:\DDPL\Work\mill-erp\server`), rather than frontend being at the root folder.

---

## 3. Suggestions for Later (Do Not Apply to Frontend in M0)
1. **Wire Real Auth & `/me` Hydrated Permissions**: Replace `frontend/src/services/authService.js` simulated delay with `fetch` (`credentials: 'include'`) targeting `/api/v1/auth/login`, `/api/v1/auth/refresh`, `/api/v1/auth/logout`, `/api/v1/me`, and store `permissions` from `/me` into Redux `adminSlice.rolePermissions[roleCode]` on login/refresh.
2. **Add `identifier` Label on Login Form**: Update the login email label/input in `frontend/src/pages/common/LoginPage.jsx` to "Email or User ID (`JME...`)" and display `user.userCode` in the user table, topbar user menu, and activity log.
3. **Force Password Change Flow**: When `user.mustChangePassword === true` on login, redirect the user to `/profile` or a change-password modal calling `POST /api/v1/auth/change-password`.
4. **Granular Users/Roles/Settings Permissions (Optional)**: Currently `admin.users` governs view, create, edit, and deactivate together. If non-Owner roles ever need read-only user lookup, split `admin.users` into `users.view`, `users.create`, `users.edit`.
5. **Update `vite.config.js` Proxy (Optional)**: Add a `/api` dev proxy to `http://localhost:5000` in `frontend/vite.config.js` or configure `VITE_API_URL=http://localhost:5000/api/v1`.

---

## 4. Questions for Future Milestones
1. Should `frontend/src/utils/constants.js` keep `/dashboard` as the landing route for all 6 roles, or restore role-specific landing routes (`/receipts`, `/approvals`, `/pickups`, `/inventory/stock`, `/sales/invoices`)?
2. For M1+ vendor/customer endpoints, should `vendors.sensitive` also control field-level API masking of `pan` and `bankAccount` on the server (so API responses mask them for roles without `vendors.sensitive`), matching the frontend UI masking?
3. When `SEED_DEMO_USERS=true` is used in development, does the frontend's "Switch Role (Demo Only)" menu need an explicit demo endpoint or should it be removed once real JWT auth is wired?

---

## M1 — Master Data Alignment (Read-Only Inspection)

Inspected `frontend/src/dummyData/` (`vendors.js`, `customers.js`, `transporters.js`, `products.js`, `warehouses.js`, `company.js`), `frontend/src/services/masterService.js`, and `frontend/src/components/shared/PartyImport.jsx`.

### M1 Matches
- **Role Codes**: `OW`, `AC`, `PM`, `PE`, `SM`, `SE` match M0.
- **10 Starter Product Categories**: `Paddy`, `Raw Rice`, `Basmati Rice`, `Non-Basmati Rice`, `Wheat`, `Chana Dal`, `Moong Dal`, `Masoor Dal`, `Toor Dal`, `Urad Dal` (frontend also includes `By-Product`, which can be created via `POST /product-categories`).
- **Product Units & Tax**: `KG`, `QUINTAL`, `TON`, `BAG`, `hsnCode`, `gstRate`, `minStock` align cleanly.
- **Indian Validation Formats**: 10-digit mobile (`^[6-9]\d{9}$`), 15-char GSTIN, 10-char PAN, 11-char IFSC.

### M1 Differences & Backend Choices
1. **Master Code Formats**: Frontend uses `VND-001`, `CUST-001`, `PRD-SKU`, `GDN-A`; M1 backend generates `VND-0001`, `CUS-0001`, `TRN-0001`, `PRD-0001`, `WH-01` using `number_series` with `financialYear = 'ALL'` (non-yearly).
2. **Money Precision**: Frontend dummy data uses integer paise (`creditLimitPaise`, `openingBalancePaise`); M1 backend uses `Decimal(14,2)` rupees (`creditLimit`, `openingBalance`) per M0/M1 DB conventions.
3. **Status Representation**: Frontend uses `'Active' | 'Inactive'`; backend uses `isActive: boolean`.
4. **Permissions**: M1 adds `parties.vendors.view/create/edit`, `parties.customers.view/create/edit`, `parties.bank.view`, `products.view`, `products.edit`, `warehouses.view`, `warehouses.edit`, `banks.view`, `banks.edit`, `imports.parties` alongside M0 keys (`vendors.*`, `customers.*`) without breaking M0.
5. **Bank Account Security**: Backend encrypts account numbers (`accountNumberEnc` via AES-256-GCM), stores `accountLast4`, and masks numbers (`XXXXXX1234`) + hides `upiId` when the caller lacks `parties.bank.view`.

---

## M2 — Accounting Core Alignment (Read-Only Inspection)

Inspected `frontend/src/pages/accountant/accounting/` (`ChartOfAccountsPage.jsx`, `LedgersPage.jsx`, `JournalVouchersPage.jsx`, `FinancialStatementsPage.jsx`).

### M2 Matches
- **Voucher Types & Prefixes**: Manual journal uses `JV/26-27/...` and contra uses `CV/26-27/...`, while system entries get sequential `JRN/26-27/...`.
- **Financial Year Convention**: Indian April–March FY (`2026-27` / short `26-27`), matching frontend reporting subtitles.
- **Control Accounts**: Frontend `LedgersPage.jsx` already separates Vendor Ledger (`2001 Sundry Creditors`) and Customer Ledger (`1100 Sundry Debtors`) using `partyId` + control account.

### M2 Differences & Notes for Frontend Integration
1. **Money Representation in JSON**: Backend M2 returns all money amounts strictly as 2-decimal strings (`"12500.00"`), plus structured balances `{ "amount": "12500.00", "side": "DR" | "CR", "signed": "12500.00" }`. Frontend currently formats `paise` integers (`formatINR(paise)`). When wiring M2 pages (`ChartOfAccountsPage`, `JournalVouchersPage`, `LedgersPage`, `FinancialStatementsPage`), convert string rupees to `paise` cleanly at the service normalizer boundary (`Math.round(Number(str) * 100)` in UI display only).
2. **Account Identifiers**: Backend uses UUIDs for `accountId` / `groupId` / `partyId` rather than `acc-cash` / `vnd-1`. Lookups from `/api/v1/accounting/accounts` include `code` (`"1001"`, `"1100"`, `"2001"`, `"1500"`+) and `controlType`.
3. **Granular Accounting Permissions**: Added the 10 M2 permissions (`accounting.accounts.view/manage`, `accounting.journal.view/create/control/reverse`, `accounting.periods.view/manage`, `accounting.openingbalances.post`, `accounting.reports.view`) alongside existing `accounting.view/create/edit`. Wait until frontend RBAC matrix UI adds M2 columns or maps them smoothly.
4. **No Deletion of Posted Entries**: Use `POST /api/v1/accounting/journal-entries/:id/reverse` with `{ reversalDate, reason }`. Ledger and party statements display both the original entry (`isReversed: true`) and its reversal (`isReversal: true`).

---

## M3 — Purchases & Approvals Alignment (Read-Only Inspection)

Inspected `frontend/src/dummyData/purchases.js`, `PurchaseFormPage.jsx`, `PurchaseDetailPage.jsx`, `PurchaseReturnsPage.jsx`, `ApprovalsInboxPage.jsx`, and `ApprovalSettingsPage.jsx`. Nothing outside `server/` was modified.

### M3 Matches
- **Purchase Charges**: Both frontend and backend model the same 5 charge heads: `LOADING`, `TRANSPORTATION`, `LABOUR`, `COMMISSION`, and `OTHER`.
- **BAG Conversion & Weights**: Both convert `KG`, `QUINTAL` (`x 100`), `TON` (`x 1000`), and `BAG` (`x bagWeightKg`), tracking `weightKg` per line.
- **Status Concepts**: Both cover `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `RETURNED` (sent back for changes), `REJECTED`, and `CANCELLED` (plus `UNPAID` / `PARTIAL` / `PAID` payment statuses).

### M3 Differences & Backend Conventions
1. **Enum Casing**: Frontend dummy data uses `'Draft'`, `'Pending Approval'`, `'Quintal'`, `'Manual'`; M3 API uses canonical uppercase enums (`DRAFT`, `PENDING_APPROVAL`, `QUINTAL`, `MANUAL`).
2. **Charges Payload Structure**: Frontend stores separate fields (`loadingPaise`, `transportPaise`, `labourPaise`, `commissionPaise`, `otherExpensesPaise`). M3 API takes `charges: [{ chargeType, amount, direction?, remarks? }]` so charges support both `ADD` and `DEDUCT` directions cleanly.
3. **Money & Totals**: M3 API rejects mismatched `clientTotals` with `422 CALCULATION_MISMATCH`. Frontend should call `POST /api/v1/purchases/calculate` for live dry-run previews and send decimal rupee strings (e.g. `"25100.00"`).
4. **Approval Policies & Inbox**: Frontend `ApprovalSettingsPage.jsx` currently models single-threshold escalation (`thresholdPaise`), whereas M3 backend implements full multi-tier non-overlapping `approval_policies` (`minAmount`, `maxAmount`, ordered `levels`) across `PURCHASE` and `PURCHASE_RETURN`, plus unified `GET /api/v1/approvals/inbox` & `/inbox/count`.
5. **Purchase Returns Workflow**: Frontend `PurchaseReturnsPage.jsx` currently saves returns straight to `Approved`. Backend enforces `DRAFT -> PENDING_APPROVAL -> APPROVED` via `/api/v1/purchase-returns` with quantity limits (`RETURN_QTY_EXCEEDED`).

### M3 Suggestions for Later (Frontend Wiring)
1. Wire `PurchaseFormPage` -> `POST /purchases/calculate`, `POST /purchases`, `PATCH /purchases/:id`, `POST /purchases/:id/attachments`, `POST /purchases/:id/submit`, and surface the `DUPLICATE_SUSPECTED` prompt with `confirmDuplicate: true`.
2. Wire `PurchaseDetailPage` -> `GET /purchases/:id` (with `approvalHistory`, `journalEntry`, signed attachments, `returns`, `paymentsSummary`) and action buttons (`approve`, `reject`, `return`, `cancel`, `clone`).
3. Wire `ApprovalsInboxPage` -> `GET /approvals/inbox`, `GET /approvals/inbox/count`, `GET /approvals/history`.
4. Wire `ApprovalSettingsPage` -> `/api/v1/approvals/policies` CRUD.
5. Wire `PurchaseReturnsPage` -> `/api/v1/purchase-returns` full approval lifecycle.

---

## M4 — Excel Automation Alignment (Read-Only Inspection)

Inspected `frontend/src/dummyData/excelImports.js`, `ExcelUploadPage.jsx`, `ColumnMappingPage.jsx`, `ImportReviewPage.jsx`, `MappingTemplatesPage.jsx`, and `UploadHistoryPage.jsx`. Nothing outside `server/` was modified.

### M4 Matches
- **Screen Workflow**: Both frontend pages and backend API model the exact 5-part flow: Upload Batch (`IMP/...`) -> Needs Mapping Preview/Column Mapping -> Staged Groups/Rows Review & Match -> Templates & Aliases Management -> Upload History & Error Report Downloads.
- **Role Split**: `PE` uploads and views/reviews own imports; `PM` and `OW` review, match aliases, manage templates, and approve/bulk-approve into Purchases.

### M4 Differences & Integration Notes
1. **Batch + File Status Lifecycle**: Upload (`POST /api/v1/imports/purchases/upload`) returns `202 Accepted` immediately while files run in background (`QUEUED -> PROCESSING -> NEEDS_MAPPING | READY_FOR_REVIEW | PARTIALLY_APPROVED | COMPLETED | FAILED`). Frontend `ExcelUploadPage` / `UploadHistoryPage` should poll `GET /batches/:id` or `GET /files/:id` every ~2 seconds until processing completes.
2. **Capabilities & Client Check**: Call `GET /api/v1/imports/purchases/limits` on page load to display max upload limits and disable `.xls` in the file picker notice when `xlsSupported === false`.
3. **Approval Confirmation Flags**: `POST /groups/:groupId/approve` returns structured `422` errors when `CALCULATION_MISMATCH` (`useCalculated: true` needed) or warning flags (`acknowledgeWarnings: true` / `confirmDuplicate: true`) require explicit confirmation checkboxes in `ImportReviewPage`.
4. **Provenance Attachment**: Approved purchases (`source='EXCEL_IMPORT'`) expose the original uploaded spreadsheet directly in `PurchaseDetailPage`'s attachments list (`kind: 'excel_import_source'`).

---

## M5 — Pickup & Inventory Alignment (Read-Only Inspection)

Inspected (read-only) `frontend/src/dummyData/pickups.js`, `frontend/src/dummyData/inventoryOps.js`, `PickupListPage.jsx`, `PickupDetailPage.jsx`, `StockOverviewPage.jsx`, `StockMovementsPage.jsx`, and `StockAdjustmentsPage.jsx`. Nothing outside `server/` was modified.

### M5 Matches
- **Pickup Lifecycle Concepts**: Frontend `PICKUP_STATUSES` and backend both model `Pending -> Picked Up -> In Transit -> Delivered` (plus `Cancelled`), pickup person, transporter/vehicle details, destination warehouse, weighbridge slip attachment, and ordered vs actual weight difference.
- **Inventory Operations**: Frontend screens cover Stock Overview (with KG, Quintal, and low-stock indicators), Stock Movements Ledger, Transfers, Adjustments, and Opening Stock matching `/api/v1/stock`, `/stock/ledger`, `/stock/transfers`, `/stock/adjustments`, and `/stock/opening-stock`.

### M5 Differences & Integration Notes
1. **Enum & Weight Serialization**: Frontend uses Title Case statuses (`'Pending'`, `'In Transit'`, `'Delivered'`, `'Quintal'`) and floating numbers for `qtyKg`; M5 backend uses canonical UPPERCASE enums (`PENDING`, `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `CANCELLED`, `QUINTAL`, `TRANSFER_IN`, etc.) and strict 3-decimal strings (`"5800.000"`).
2. **Multi-Line Pickups**: Frontend dummy data stores single aggregated weights on the pickup header, whereas M5 API models line-level `PickupLine[]` linked to `purchaseLineId` (supporting multi-product purchases, partial pickups, and per-line `actualQuantity` / `varianceReason`).
3. **Sequential Transitions & RBAC**: Frontend `PickupDetailPage` / `PickupListPage` must use `POST /pickups/:id/mark-picked-up`, `mark-in-transit`, and `POST /pickups/:id/deliver` (Store Manager / `pickups.receive` only); Purchase Executive (`PE`) cannot call `deliver`, and only Owner (`OW`) can call `POST /pickups/:id/correct-receipt`.
4. **Stock Adjustments Approval**: Frontend `StockAdjustmentsPage` currently posts adjustments directly, whereas M5 routes `STOCK_ADJUSTMENT` through M3 approvals (`<= 100 kg` PM; `> 100 kg` PM -> OW) and stock moves only when `POSTED`.
5. **Reversals instead of Deletes**: Any posted `StockDocument` must be undone via `POST /api/v1/stock/documents/:id/reverse` with a `reason`.
6. **Transporter Vehicles Lookup**: Added `GET /api/v1/lookups/vehicles?transporterId=...` to populate pickup vehicle dropdowns cleanly.

### Questions for Frontend / Client Confirmation
- Should `PickupListPage` show both active-vehicle conflicts and overdue badges using backend `isOverdue` and `varianceFlag` booleans directly?
- Confirm unit display preference on `StockOverviewPage` (KG + Quintal + Bag equivalents are all returned as strings by `GET /api/v1/stock`).
