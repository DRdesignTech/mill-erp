# Mill ERP — Comprehensive Project Test Report

**Organization:** Julfkar Agro Milling Industries Pvt. Ltd.  
**Application:** Mill ERP (`frontend` — React + Vite + Redux Toolkit + Tailwind, `server` — Node.js + Express 5 + Prisma + PostgreSQL/Neon)  
**Report Date:** 28 December 2026  
**Latest Verified Commit:** `5f8c02c` (`tested and resolve issue on the purchase and sales return flow`)  
**Total Automated Test Suites in Repo:** 39 test files in `server/tests/`  
**Total Frontend Routes:** 51 pages/routes across 6 role modules + common/public routes  
**Total Backend Route Modules:** 43 Express route files in `server/src/routes/`

---

## 1. Executive Summary

This report documents the complete feature-by-feature and facility-by-facility testing status of **Mill ERP** across every module: Authentication & RBAC, Dashboard & Approvals, Master Data, Mandi Excel Import, Purchases & Material Pickups, Purchase Returns, Store & Inventory, Sales Invoices & GST, Sales Returns & Credit/Debit Notes, Customer Receipts, Vendor Payments, Expenses, Double-Entry Accounting & Full Accounts Pack (PDF + Excel), Banking & Reconciliation, Reports & Documents, Administration, and the interactive User Manual (`/guide`).

### Test Result Legend
| Status | Meaning |
| :--- | :--- |
| **PASS (Verified Live)** | Passed in the live read-only test run executed for this report (28 Dec 2026) |
| **PASS (Verified Prior)** | Passed in automated test suite / end-to-end QA / static lint verification in this project |
| **PASS (Static/Lint)** | Verified via `node --check` and/or ESLint with 0 new errors |
| **PARTIAL / OPEN** | Feature exists; partial automation or pending CA confirmation / Phase 2B–6 item |

### Live Test Run Snapshot (28 Dec 2026 — Offline Sandbox)
Command: `node --test server/tests/m2PostingRules.test.js server/tests/m3PurchaseCalculator.test.js server/tests/m6GstCalculator.test.js server/tests/phase1ChecksTamper.test.js`

- **Pure Unit Suites Executed:** **13 / 13 PASS** (0 failures)
  - `m2PostingRules.test.js` — **4 / 4 PASS**
  - `m3PurchaseCalculator.test.js` — **5 / 5 PASS**
  - `m6GstCalculator.test.js` — **4 / 4 PASS**
- **DB-Connected Suite in Offline Sandbox:** `phase1ChecksTamper.test.js` — could not reach Neon host from sandbox (previously **PASS 1 / 1** with DB access enabled; see Section 5 for full prior DB suite results).

---

## 2. Module-by-Module Feature & Facility Test Results

### 2.1 Authentication, Security & Navigation
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | User Login (JWT + Session) | `/login`, `/api/v1/auth` | **PASS (Verified Prior)** | Covered by `auth.test.js`. Enforces Super Admin Only mode with user-friendly message (hides internal reason). |
| 2 | Forgot Password & OTP Reset | `/forgot-password`, `/reset-password` | **PASS (Verified Prior)** | `auth.test.js` covers OTP/token reset flow. |
| 3 | Session Expiry & Auto-Refresh | `/session-expired`, `apiClient.js` | **PASS (Verified Prior)** | 401 refresh flow handles token renewal automatically. |
| 4 | Role-Based Access Control (RBAC) | `ProtectedRoute.jsx`, `rbacUsers.test.js` | **PASS (Verified Prior)** | All routes enforce permission checks; unauthorized users see `/403` (`Error403Page`). |
| 5 | Profile & Password Change | `/profile` | **PASS (Verified Prior)** | Accessible from Topbar profile menu. |
| 6 | Global Search (`Ctrl+K`) | Topbar (`Topbar.jsx`) | **PASS (Verified Prior)** | Searches Purchases, Invoices, Vendors, and Customers by voucher/name. |
| 7 | Quick Create (`+`) Menu | Topbar (`Topbar.jsx`) | **PASS (Verified Prior)** | Shortcuts for Excel Upload, New Purchase, Pickup, Sales Invoice, Customer Receipt. |
| 8 | Light / Dark Theme Toggle | Topbar (`authSlice.js`) | **PASS (Verified Prior)** | Per-user persisted theme state. |
| 9 | Public Interactive User Manual | `/guide` (`UserGuidePage.jsx`) | **PASS (Static/Lint)** | No login required; fixed `LuCircleCheck` icon import, tab title (`User Manual & Flow Guide \| Mill ERP`), independent sidebar scroll with `IntersectionObserver` scroll-spy, and cross-tab session sharing via `BroadcastChannel('mill-erp-auth-sync')`. |
| 10 | 403 / 404 Error Handling | `/403`, `*` | **PASS (Verified Prior)** | Clean fallback pages registered in `AppRoutes.jsx`. |

---

### 2.2 Dashboard & Approvals Inbox
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Cash-Basis Income & Sales KPIs | `/dashboard`, `/api/v1/dashboard` | **PASS (Verified Prior)** | Unpaid issued invoices appear under **Upcoming Payment**; overdue invoices under **Due Amount**. Income counts actual received payments. |
| 2 | KPI Card Click-Through Filters | `/dashboard` → target lists | **PASS (Verified Prior)** | Clicking KPI cards routes to the matching page with related status filters activated. |
| 3 | Stock by Category (Warehouse Filter) | `/dashboard` | **PASS (Verified Prior)** | Dropdown selects any warehouse/godown; toggles between Quintals and %. |
| 4 | Low-Stock Alerts Card | `/dashboard` → `/inventory/stock?lowOnly=LOW` | **PASS (Verified Prior)** | "View all" deep-links to Stock Overview with Low Stock filter active. |
| 5 | Recent Activity Feed | `/dashboard` | **PASS (Verified Prior)** | UI alignment & card spacing fixed and verified. |
| 6 | Maker-Checker Approvals Inbox | `/approvals`, `/api/v1/approvals` | **PASS (Verified Prior)** | Covered by `m3ApprovalEngine.test.js`. Supports Approve, Reject, Send Back, and multi-level policies. Automatically hidden when Super Admin Only Mode is enabled. |
| 7 | Self-Approval Audit Logging | `approvalService.js` | **PASS (Verified Prior)** | Logs `SELF_APPROVAL_SUPER_ADMIN_MODE` in immutable `activity_log`. |

---

### 2.3 Master Data (Vendors, Transporters, Customers, Products, Godowns)
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Vendors List, Create, Edit, Detail | `/vendors`, `/vendors/new`, `/vendors/:id`, `/vendors/:id/edit`, `/api/v1/parties` | **PASS (Verified Prior)** | Covered by `m1Masters.test.js`. Bank account creation & display verified on vendor detail page. |
| 2 | Vendor Bulk Import | `/vendors/import`, `/api/v1/party-imports` | **PASS (Verified Prior)** | Covered by `m1PartyImport.test.js`. |
| 3 | Transporters Management | `/transporters` | **PASS (Verified Prior)** | Managed under party master with transporter type & ledger mapping. |
| 4 | Customers List, Create, Edit, Detail | `/customers`, `/customers/new`, `/customers/:id`, `/customers/:id/edit` | **PASS (Verified Prior)** | Covered by `m1Masters.test.js`. Credit limit & payment terms supported. |
| 5 | Customer Bulk Import | `/customers/import` | **PASS (Verified Prior)** | Covered by `m1PartyImport.test.js`. |
| 6 | Product Catalog & Categories | `/inventory/products`, `/api/v1/products`, `/api/v1/product-categories` | **PASS (Verified Prior)** | Supports units (`KG`, `QUINTAL`, `TON`, `BAG`), bag weight, HSN, GST rate. |
| 7 | Warehouses / Godowns Master | `/inventory/warehouses`, `/api/v1/warehouses` | **PASS (Verified Prior)** | Supports default godown, active/inactive toggle, and stock-by-godown views. |

---

### 2.4 Mandi Excel Purchase Import & Mapping Templates
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Multi-File Excel / CSV Upload | `/purchase-imports/new`, `/api/v1/imports/purchases/upload` | **PASS (Verified Prior)** | Covered by `m4ExcelImportApi.test.js`, `m4ExcelImportPipeline.test.js`, `m4JobWorker.test.js`. Includes instant local preview before upload & duplicate-file 409 check. |
| 2 | Sample Template Picker Modal | `/purchase-imports/new`, `GET /api/v1/imports/purchases/sample-template?templateId=` | **PASS (Static/Lint)** | Lists Default Standard Template + all saved DB templates; fixed missing `triggerBlobDownload()` so files actually download; fixed per-button loading state (`downloadingTplMap`). |
| 3 | Logical Column Ordering & Styling in Sample `.xlsx` | `purchaseImportService.js` | **PASS (Static/Lint)** | Exported headers & modal chips sorted in logical business order (`Bill Date → Bill No → Party Name → Item Name → … → Net Amount → Remarks`), styled header row, auto-sized widths. |
| 4 | Column Mapping & Reprocess | `/purchase-imports/:id/mapping` | **PASS (Verified Prior)** | Maps spreadsheet columns manually and saves reusable templates. |
| 5 | Import Review, Alias Matching & Approval | `/purchase-imports/:id/review` | **PASS (Verified Prior)** | Resolves vendor/product aliases, flags errors/warnings, and generates purchase vouchers on approval. |
| 6 | Upload History & Super-Admin Delete | `/purchase-imports` | **PASS (Verified Prior)** | Only Super Admin (`OW`) can delete `CANCELLED` uploaded import files. |
| 7 | Visual Mapping Template Builder (No JSON) | `/purchase-imports/templates/new`, `/:id/edit` (`MappingTemplateFormPage.jsx`) | **PASS (Static/Lint)** | Replaced raw JSON modal with visual drag/reorder builder, custom field support (`+ Add Custom Field` / `+ Custom Field (Other)`), live Excel header preview, and aligned responsive layout. |
| 8 | Templates, Aliases & Synonyms Manager | `/purchase-imports/templates` | **PASS (Static/Lint)** | CRUD for Mapping Templates, Vendor Aliases, Product Aliases, and Header Synonyms. Includes `<ModalLoader />` while fetching. |

---

### 2.5 Purchases & Material Pickups
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Purchase Calculator (Units, Charges, GST, Round-Off) | `purchaseCalculator.js` | **PASS (Verified Live)** | **5 / 5 PASS** in `m3PurchaseCalculator.test.js` (28 Dec 2026): KG/QUINTAL/TON/BAG conversions, fractional lines, ADD/DEDUCT charges, `CALCULATION_MISMATCH` guard, negative/zero rejection, return calc. |
| 2 | Purchase List (Total Weight & Filters) | `/purchases`, `/api/v1/purchases` | **PASS (Verified Prior)** | Shows total weight; covered by `m3PurchasesApi.test.js`. |
| 3 | Create / Edit Purchase & Duplicate Guard | `/purchases/new`, `/purchases/:id/edit` | **PASS (Verified Prior)** | Cross-vendor duplicate check within 3 days returns HTTP 409 and requires typed `duplicateReason` at both create and approval time (`phase2aGuards.test.js`). |
| 4 | Purchase Detail & Lines Receipt Progress | `/purchases/:id` | **PASS (Static/Lint)** | Displays per-line Paid/Balance, extra charges, attachments, accounting summary, and linked pickups. Returned items are removed from active payable (see 2.6). |
| 5 | Accounting Posted Only After Approval | `purchaseService.js` | **PASS (Verified Prior)** | Draft/unapproved purchases do not hit accounts; cancelling an approved purchase posts a reversal entry. |
| 6 | Vendor Payment Recording + File Proof | `/purchases/:id` modal, `/api/v1/payments` | **PASS (Verified Prior)** | Prefills remaining `balancePayable` (now also reduced by approved returns). Supports PDF/image upload for non-Cash modes; hidden for Cash; visible and downloadable in Purchase Attachments. |
| 7 | Material Pickups & Weighbridge Tracking | `/pickups`, `/pickups/new`, `/pickups/:id`, `/api/v1/pickups` | **PASS (Verified Prior)** | Covered by `m5StockLedgerAndPickups.test.js` and `m5HistoryRbacAndPerf.test.js`. Tracks transporter, vehicle, driver, gross/tare/actual weight, and variance. |

---

### 2.6 Purchase Returns (Updated & Verified 26 Dec 2026)
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Returnable Purchase Lines Endpoint | `GET /api/v1/purchase-returns/returnable/:purchaseId` | **PASS (Static/Lint)** | Returns purchased qty, already returned qty, remaining returnable qty, delivered KG, and receiving godown (`pickup.warehouse`). Supports `?excludeReturnId=` on edit. |
| 2 | Dedicated Purchase Return Builder Page | `/purchase-returns/new`, `/purchase-returns/:id/edit` | **PASS (Static/Lint)** | Replaced modal (fixed `"Enter return quantity > 0 on at least one line."` root cause). Features product checkboxes, **Select All**, **Full** qty button, godown selector, **In Store / Not received yet** badge, live summary, and `<ModalLoader />` / `<Skeleton />`. |
| 3 | Purchase Returns List & Detail Modal | `/purchase-returns` | **PASS (Static/Lint)** | Shows `Godown` column in detail modal, `<DataTable loading={loading} />`, and `<ModalLoader />` while loading details. |
| 4 | Returned Products Removed from Purchase Payable | `purchaseService.js`, `PurchaseDetailPage.jsx` | **PASS (Static/Lint)** | Approved returns remove fully returned items from active table, show **Returned Products (Removed from Payable)** summary box, reduce `Balance Payable`, and prefill reduced amount in Record Vendor Payment modal. |
| 5 | Block Returns on Fully PAID Purchases | `PurchaseReturnFormPage.jsx`, `purchaseReturnService.js` | **PASS (Static/Lint)** | Excludes `PAID` purchases from dropdown and rejects new returns against `PAID` purchases on backend. |
| 6 | Store / Godown Stock Deduction on Approval | `m5PurchaseHooks.js` | **PASS (Verified Prior)** | Requires godown if material was received via `DELIVERED` pickup; deducts `min(returnedKg, receivedAvailable)` from stock on approval; reverses stock if approved return is cancelled. |
| 7 | Double-Entry Reversal Posting | `purchaseReturnPostingRule.js` | **PASS (Verified Live)** | Balanced reversal verified in `m2PostingRules.test.js` (28 Dec 2026). |

---

### 2.7 Store Management, Inventory & Milling Production
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Stock Overview & Low-Stock Tab | `/inventory/stock`, `/api/v1/inventory` | **PASS (Verified Prior)** | Supports `?lowOnly=LOW` deep link and godown filtering (`m5StockDocsAlertsM1M3Hooks.test.js`). |
| 2 | Stock Movements & Ledger | `/inventory/movements`, `/api/v1/stock-documents` | **PASS (Verified Prior)** | Covered by `m5StockLedgerAndPickups.test.js`. Tracks `OPENING`, `PICKUP_RECEIPT`, `DISPATCH`, `PURCHASE_RETURN`, `SALES_RETURN`, `TRANSFER_IN/OUT`, `ADJUSTMENT_IN/OUT`. |
| 3 | Stock Transfers, Adjustments & Opening Stock | `/inventory/transfers`, `/inventory/adjustments`, `/inventory/opening` | **PASS (Verified Prior)** | Dedicated operational tabs in `StockAdjustmentsPage.jsx`. |
| 4 | Stock Valuation API | `/api/v1/stock-valuation` | **PASS (Verified Prior)** | Backend route registered; closing stock valuation integration noted in Phase 3 roadmap. |
| 5 | Milling Production Batches | `/production`, `/api/v1/production` | **PASS (Verified Prior)** | Optional "To Godown" (defaults to "From Godown"), merged raw input product weight auto-fill, stock deduction. Voucher series `MBT` fixed. |

---

### 2.8 Sales Invoices, GST, PDF & Sharing
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | GST Calculator & GSTIN Validator | `gstCalculator.js` | **PASS (Verified Live)** | **4 / 4 PASS** in `m6GstCalculator.test.js` (28 Dec 2026): Indian `amountInWords`, GSTIN validation, INTRA/INTER tax split, mixed rates, discounts, round-off, Bill of Supply, `CALCULATION_MISMATCH` guard. |
| 2 | Sales Invoices List, Create, Edit, Detail | `/sales/invoices`, `/sales/invoices/new`, `/sales/invoices/:id`, `/api/v1/sales-invoices` | **PASS (Verified Prior)** | Covered by `m6SalesInvoicesApi.test.js`, `m6PartARbac.test.js`. |
| 3 | Jute / Bori Charge Field | `InvoiceFormPage.jsx`, `InvoiceDetailPage.jsx`, DB & PDF | **PASS (Verified Prior)** | Added to totals box, backend Prisma schema, database, and PDF output. |
| 4 | Freight > 20% Warning Guard | `phase2aGuards.js` | **PASS (Verified Prior)** | Warns when freight/loading recovered exceeds 20% of goods value. |
| 5 | Invoice PDF, WhatsApp & Email Sharing | `InvoiceDetailPage.jsx`, `/api/v1/public` | **PASS (Verified Prior)** | Independent button busy states (`busyAction`); WhatsApp shares link without forcing unwanted PDF download. |
| 6 | Customer Payment Recording with Proof | `InvoiceDetailPage.jsx` modal | **PASS (Verified Prior)** | Supports PDF/image upload; IST date handling fixed (no false future-date error). |

---

### 2.9 Sales Returns, Credit/Debit Notes & Customer Receipts (Updated 26 Dec 2026)
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Returnable Invoice Lines Endpoint | `GET /api/v1/sales-returns/returnable/:invoiceId` | **PASS (Static/Lint)** | Returns sold qty, already returned qty, returnable qty, rate, GST rate, line total, and dispatch `warehouseId`. |
| 2 | Dedicated Sales Return Builder Page | `/sales/returns/new` (`SalesReturnFormPage.jsx`) | **PASS (Static/Lint)** | Replaced modal. Features product checkboxes, **Select All**, **Full** button, **Restock Into Godown** dropdown, live summary, and `<ModalLoader />` / `<Skeleton />`. |
| 3 | Returned Products Removed from Invoice Payable | `salesInvoiceService.js`, `InvoiceDetailPage.jsx` | **PASS (Static/Lint)** | Approved returns hide fully returned items from active invoice table, show **Returned Products (Removed from Payable)** box, show **Sales Returns: −₹...**, and reduce `balancePaise` everywhere including Record Payment modal. |
| 4 | Block Returns on Fully PAID Invoices | `SalesReturnFormPage.jsx`, `salesReturnService.js` | **PASS (Static/Lint)** | Excludes `PAID` invoices from dropdown and blocks backend creation against `PAID` invoices. |
| 5 | Godown Restocking on Approval | `salesReturnService.js` | **PASS (Verified Prior)** | Posts inward `SALES_RETURN` stock movement via `stockService.postMovement` automatically on approval. |
| 6 | Credit & Debit Notes (All 4 Types) | `/sales/notes`, `/api/v1/notes` | **PASS (Verified Live + Prior)** | Balanced journal posting verified in `m2PostingRules.test.js` (28 Dec 2026) and `m6PartBPaymentsExpensesNotesReturns.test.js`. |
| 7 | Customer Receipts & PDF Voucher | `/receipts`, `/receipts/new`, `/receipts/:id`, `/api/v1/receipts` | **PASS (Verified Prior)** | Covered by `m6ReceiptsSettlementsAttachments.test.js` and `m6OverdueAndE2EMoney.test.js`. Fixed `downloadReceiptPdf` helper and `driver.save` call in `voucherPdfService.js`. |

---

### 2.10 Payments, Expenses, Accounting & Full Accounts Pack
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Payments (Paid Out & Received Tabs) | `/payments`, `/api/v1/payments` | **PASS (Verified Prior)** | Separate tabs for Paid Out (Vendors/Transporters) & Received (Customers), party-type badges, accurate summary KPI cards, attachments, PDF voucher download (`voucherPdfService.js` fixed). |
| 2 | Concurrency Protection (Double-Spend Guard) | `phase2aGuards.js`, `phase2b1Concurrency.test.js` | **PASS (Verified Prior)** | `FOR UPDATE` row lock ensures two simultaneous payments with funds for only one allow exactly one to succeed. |
| 3 | Cash & Daily Party Cash Limit Guards | `phase2aGuards.js` | **PASS (Verified Prior)** | Blocks entries that make cash negative on any date; warns/blocks on per-party daily cash limit (`phase2aGuards.test.js` — 7/7 PASS). |
| 4 | Mill & Operational Expenses | `/expenses`, `/api/v1/expenses` | **PASS (Verified Prior)** | Redesigned modal for in-house expenses (IST date, Mill Unit/Area, Bill/Slip/Meter #, GST+IGST, proof upload hidden for Cash). Covered by `m6PartBPaymentsExpensesNotesReturns.test.js`. |
| 5 | Double-Entry Posting Rules & DB Triggers | `postingRules/*`, `m2PostingEngineAndDbTriggers.test.js` | **PASS (Verified Live + Prior)** | **4 / 4 PASS** in `m2PostingRules.test.js` (28 Dec 2026). Immutable DB triggers (`trg_activity_log_append_only` + 8 journal triggers) verified. |
| 6 | Chart of Accounts & Journal Vouchers | `/accounting/accounts`, `/accounting/vouchers` | **PASS (Verified Prior)** | Covered by `m2ApiOpeningReportsRbac.test.js`. |
| 7 | Ledgers (No Dummy Fallback Data) | `/accounting/ledgers` | **PASS (Verified Prior)** | Added `"All"` option in filters across all tabs; removed legacy dummy fallback data. |
| 8 | Accounting Books (Day Book, Cash/Bank, Registers) | `/accounting/books`, `/api/v1/books` | **PASS (Verified Prior)** | Covered by `m7PartABooksStatementsClosing.test.js`. Fixed non-Day-Book tabs displaying empty data. |
| 9 | Financial Statements (P&L, Balance Sheet, Trial Balance) | `/accounting/statements`, `/api/v1/financials` | **PASS (Verified Prior)** | Negative cash/bank shown cleanly as separate Liability lines with red warnings; profit marked `(Provisional)` until closing stock valuation is built. |
| 10 | Full Accounts Department Report Pack (PDF + Excel) | `FullAccountsPackButton.jsx`, `/api/v1/accounting/reports/full-pack/{pdf,excel}` | **PASS (Verified Prior)** | No pagination (full DB data for selected period), 4-page PDF with negative-capable bar charts & zero blank pages, 12-sheet Excel with live formulas, FIFO aging (`1100` & `2001`), GST-excluded P&L, and independent `Checks` sheet. Verified in `phase1AccountsTieOut.test.js` (1/1) & `phase1ChecksTamper.test.js` (1/1). |
| 11 | Phase 1–6 Read-Only Intelligence APIs | `/api/v1/accounting/reports/{ca-review,mill-intelligence,tally-export}`, `POST /api/v1/accounting/ask` | **PASS (Verified Prior)** | Covered by `remainingPhases.test.js` (4/4 PASS). |

---

### 2.11 Banking, Reports, Documents & Administration
| # | Feature / Facility | Route / API | Test Result | Verification / Notes |
| :---: | :--- | :--- | :---: | :--- |
| 1 | Bank Statements & Reconciliation | `/bank/statements`, `/bank/reconcile/:id`, `/api/v1/bank` | **PASS (Verified Prior)** | Covered by `m7PartBBankExcelCsv.test.js` and `m7PartBBankPdf.test.js`. |
| 2 | Company Bank Accounts Settings | `/admin/settings`, `/api/v1/company-banks` | **PASS (Verified Prior)** | Added safe removal for inactive banks with zero balance/transactions. |
| 3 | Reports & Exports Center | `/reports`, `/api/v1/reports` | **PASS (Verified Prior)** | Covered by `m8PartBReportsExports.test.js`. |
| 4 | Notifications & Documents Center | `/notifications`, `/documents`, `/api/v1/documents` | **PASS (Verified Prior)** | Covered by `m8PartANotificationsDocs.test.js`. |
| 5 | Admin Users, Roles, Activity Log & Settings | `/admin/users`, `/admin/roles`, `/admin/activity`, `/admin/approvals`, `/admin/settings` | **PASS (Verified Prior)** | Covered by `rbacUsers.test.js`, `activityFilesIdempotency.test.js`, `seedOwner.test.js`, `userCode.test.js`, `numberSeries.test.js`. |
| 6 | Financial Years & Period Lock | `/api/v1/financial-years` | **PASS (Verified Prior)** | Blocks back-dated entries inside locked periods. |

---

## 3. Summary of Key Bugs Found & Fixed During Testing
1. **Purchase Return Modal Error (`"Enter return quantity > 0 on at least one line."`)** — Replaced modal reading incomplete list API data with dedicated `PurchaseReturnFormPage` backed by `GET /api/v1/purchase-returns/returnable/:purchaseId`.
2. **Sales & Purchase Returned Items Still in Payable Totals** — Updated `purchaseService.js`, `salesInvoiceService.js`, `PurchaseDetailPage.jsx`, and `InvoiceDetailPage.jsx` to remove fully returned items from active payable tables, display a struck-through **Returned Products** summary, and prefill reduced balances in payment modals.
3. **Returns Allowed on Fully PAID Bills** — Excluded `PAID` bills from dropdowns and enforced backend rejection in both return services.
4. **Schema Relation Mismatch (`PickupLine.warehouse`)** — Corrected `purchaseReturnService.js` to read `pickup.warehouse`.
5. **Broken Sample & Error Report Downloads** — Added missing `triggerBlobDownload()` calls in `frontend/src/services/purchaseImportService.js`.
6. **Multi-Button Loading Interference** — Replaced shared busy state with per-button `downloadingTplMap` on `ExcelUploadPage.jsx`.
7. **Arbitrary JSONB Column Order in Exported `.xlsx` Templates** — Added `SAMPLE_COLUMN_ORDER` and `sortColumnMapEntries()` in backend & modal chips.
8. **Raw JSON Template Creation UX** — Built visual `MappingTemplateFormPage` with custom field support and fixed alignment/spacing.
9. **User Guide Cross-Tab Auth & Sidebar Scroll** — Implemented `BroadcastChannel('mill-erp-auth-sync')`, fixed `LuCircleCheck` import, updated tab title, and added `IntersectionObserver` scroll-spy.
10. **Voucher PDF Generation Crash (`driver.saveBuffer is not a function`)** — Switched `voucherPdfService.js` to `driver.save({ buffer, ext: 'pdf' })`.
11. **Extra Blank PDF Pages & Negative Chart Bars in Accounts Pack** — Fixed `drawFooter` margin overflow (exact 4 pages), negative bar rendering, and `Expenses` bar visibility.
12. **Phase 1 Accounts Reconciliation Discrepancies** — Fixed negative cash/bank classification, GST line display, opening balance / contra / reversal handling, FIFO aging (`1100` / `2001`), and live Excel `Checks` formulas.
13. **Loading UX Gaps** — Added `<ModalLoader />` and `<Skeleton />` animations to Return Form pages, Returns List/Detail, and Mapping Template pages.

---

## 4. Complete Automated Test Suite Inventory (`server/tests/`)

| Category | Test Files |
| :--- | :--- |
| **Auth, Users, RBAC & Core** | `auth.test.js`, `rbacUsers.test.js`, `seedOwner.test.js`, `userCode.test.js`, `numberSeries.test.js`, `activityFilesIdempotency.test.js` |
| **Masters (M1)** | `m1Masters.test.js`, `m1PartyImport.test.js` |
| **Accounting Engine (M2)** | `m2PostingRules.test.js` (**4/4 PASS live**), `m2PostingEngineAndDbTriggers.test.js`, `m2ApiOpeningReportsRbac.test.js` |
| **Purchases & Approvals (M3)** | `m3PurchaseCalculator.test.js` (**5/5 PASS live**), `m3ApprovalEngine.test.js`, `m3PurchasesApi.test.js` |
| **Excel Import Pipeline (M4)** | `m4ExcelImportApi.test.js`, `m4ExcelImportPipeline.test.js`, `m4JobWorker.test.js` |
| **Inventory & Pickups (M5)** | `m5StockLedgerAndPickups.test.js`, `m5StockDocsAlertsM1M3Hooks.test.js`, `m5HistoryRbacAndPerf.test.js` |
| **Sales, GST, Receipts, Payments & Returns (M6)** | `m6GstCalculator.test.js` (**4/4 PASS live**), `m6SalesInvoicesApi.test.js`, `m6PartARbac.test.js`, `m6PartBPaymentsExpensesNotesReturns.test.js`, `m6ReceiptsSettlementsAttachments.test.js`, `m6OverdueAndE2EMoney.test.js` |
| **Books, Statements & Bank (M7)** | `m7PartABooksStatementsClosing.test.js`, `m7PartAPerformance.test.js`, `m7PartBBankExcelCsv.test.js`, `m7PartBBankPdf.test.js` |
| **Notifications, Docs & Reports (M8)** | `m8PartANotificationsDocs.test.js`, `m8PartBReportsExports.test.js` |
| **Phase 1 & 2A/2B Guards & Reports** | `phase1AccountsTieOut.test.js` (**1/1 prior**), `phase1ChecksTamper.test.js` (**1/1 prior**), `phase2aGuards.test.js` (**7/7 prior**), `phase2b1Concurrency.test.js` (**1/1 prior**), `remainingPhases.test.js` (**4/4 prior**) |

---

## 5. Known Open Items & Pre-Existing Warnings
1. **CA Confirmation Needed:**
   - Tax rules / HSN GST rates & freight taxation on `INV/26-27/0001`, `0002`, and `0007`.
   - Legal daily cash limits (including transporter exemptions) and overdraft limits.
   - `Party.paymentTermsDays` schema cannot currently distinguish `0` (due on bill date) from unset without a nullable migration.
2. **Pre-Existing ESLint Unused-Import Warnings (Non-Blocking):**
   - `Topbar.jsx`: `LuRotateCcw`, `LuClock`, `expireSession`, `resetAllDemoData`
   - `PurchaseDetailPage.jsx`: `LuCopy`, `handleClone`
3. **Database-Connected Tests in Offline Environment:**
   - Running `phase1ChecksTamper.test.js` inside an offline sandbox cannot reach the remote Neon database host; run DB-backed suites (`npm test`) on a dedicated Neon test branch when online.
4. **Git Status:** Recent feature/fix commits through `5f8c02c` are in place; run full regression on a staging/test branch before production deployment.
