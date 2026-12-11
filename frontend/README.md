# Demo Rice & Pulses Mill — ERP (Frontend & Backend Integration Guide)

A complete web ERP for a rice and pulses milling business covering vendor Excel extraction, purchase approval workflows, market pickup & weighbridge tracking, multi-warehouse inventory & milling production, GST sales invoicing, customer receipts with payment screenshots, double-entry accounting, bank reconciliation, and role-based analytics.

---

## 1. Tech Stack & Local Setup

- **Framework**: React 19 + Vite (`vite.config.js`, JavaScript `.jsx` / `.js`)
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`, `@theme` tokens in `src/index.css`)
- **State & Simulated API Layer**: Redux Toolkit (`@reduxjs/toolkit`, `react-redux`) with `localStorage` persistence + async service stubs in `src/services/` and cross-slice thunks in `src/store/thunks/appThunks.js`
- **Routing & Visualization**: `react-router` (`BrowserRouter`), `framer-motion`, `recharts`, `date-fns`, `react-icons/lu`
- **Deployment**: Configured for Vercel SPA routing via `vercel.json`

### Commands

```bash
npm install
npm run dev      # Start Vite dev server
npm run lint     # Run ESLint across project
npm run build    # Production build to dist/
npm run preview  # Preview production build
```

---

## 2. Core Engineering Rules for Backend Developers

Before implementing endpoints or database schemas, follow these core invariants enforced across the frontend:

1. **Monetary Precision (Integer Paise)**
   - All money fields are stored and computed in integer **paise** (`Math.round(amountInRupees * 100)`), e.g., `finalAmountPaise`, `grandTotalPaise`, `amountPaise`, `openingBalancePaise`, `ratePaise`, `debitPaise`, `creditPaise`.

2. **Inventory Precision (KG with 3 Decimals)**
   - Internal stock quantities are always normalized to **kilograms (`KG`)** rounded to 3 decimals (`Math.round(qty * 1000) / 1000`).
   - Unit conversions (`src/utils/constants.js`): `1 KG = 1 kg`, `1 Quintal = 100 kg`, `1 Ton = 1000 kg`, `1 Bag = companySettings.bagWeightKg` (default `50 kg`).

3. **String-Safe Identifiers & Tax Numbers**
   - `utr`, `rrn`, `chequeNumber`, `gstin`, `pan`, `ifsc`, `mobile`, `accountNumber`, and `voucherNumber` must always be stored as **strings** (never numbers) to preserve leading zeros and alphanumeric formatting.

4. **GST Calculation Rules (`src/utils/constants.js`, `ASSUMPTIONS.md`)**
   - Mill state code defaults to **`27` (Maharashtra)** (`companySettings.stateCode`).
   - If Customer `gstin` starts with `27` (or is empty / intra-state), split GST 50/50 into **`cgstPaise` + `sgstPaise`**.
   - If Customer `gstin` starts with any other state code, apply **`igstPaise`**.
   - Supported line GST rates: `0%`, `5%`, `12%`, `18%`.

5. **Voucher Numbering Series (`VOUCHER_PREFIXES`)**
   - Purchase: `PUR/26-27/XXXX`
   - Purchase Return: `PR/26-27/XXXX`
   - Pickup: `PKP/26-27/XXXX`
   - Sales Invoice: `INV/26-27/XXXX`
   - Sales Return: `SR/26-27/XXXX`
   - Credit Note / Debit Note: `CN/26-27/XXXX`, `DN/26-27/XXXX`
   - Customer Receipt: `RCT/26-27/XXXX`
   - Vendor Payment / Refund: `PAY/26-27/XXXX`
   - Expense: `EXP/26-27/XXXX`
   - Journal / Contra Voucher: `JV/26-27/XXXX`, `CNT/26-27/XXXX`
   - Production Batch: `MILL/26-27/XXXX`

6. **Validation Patterns (`src/utils/validators.js`)**
   - **GSTIN**: `/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/`
   - **PAN**: `/^[A-Z]{5}\d{4}[A-Z]$/`
   - **Mobile**: `/^[6-9]\d{9}$/`
   - **IFSC**: `/^[A-Z]{4}0[A-Z0-9]{6}$/`
   - **Email**: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`

<br/>

---

## 3. Authentication & Role-Based Access Control (RBAC)

### Demo Users & Roles (`src/utils/constants.js`)

Password for all demo accounts: `demo123`

| Role Name | Role Code | Demo Email | Default Landing Route |
| --- | --- | --- | --- |
| Super Admin / Owner | `OW` | `owner@demo.in` | `/dashboard` |
| Accountant | `AC` | `accounts@demo.in` | `/dashboard` |
| Purchase Manager | `PM` | `purchase.manager@demo.in` | `/dashboard` |
| Purchase Executive | `PE` | `purchase.exec@demo.in` | `/dashboard` |
| Store Manager | `SM` | `store@demo.in` | `/dashboard` |
| Sales Executive | `SE` | `sales@demo.in` | `/dashboard` |

<br/>

### Auth Contract (`src/services/authService.js`)

Backend should provide:

- `POST /api/auth/login` → verifies `email`, `password`, and `user.status === 'Active'`, returns `{ user, role, sessionToken }`.
- `POST /api/auth/forgot-password` → sends reset token (`{ sent: true, email }`).
- `POST /api/auth/reset-password` → validates token & minimum 6-character password.
- `GET /api/auth/me` → returns current user + active `rolePermissions` map.
- Every protected API endpoint should enforce **both JWT auth (`401`) and RBAC permission check (`403`)** matching `src/utils/permissions.js`.

<br/>

### Permission Modules (`src/utils/permissions.js`)

- `admin`: `admin.users`, `admin.roles`, `admin.activity`, `admin.approvals`, `admin.settings`
- `vendors`: `vendors.view`, `vendors.create`, `vendors.edit`, `vendors.import`, `vendors.sensitive`
- `customers`: `customers.view`, `customers.create`, `customers.edit`, `customers.import`
- `imports`: `imports.view`, `imports.create`, `imports.edit`, `imports.approve`
- `purchases`: `purchases.view`, `purchases.create`, `purchases.edit`, `purchases.approve`, `purchases.cancel`, `purchases.export`
- `pickups`: `pickups.view`, `pickups.create`, `pickups.edit`
- `inventory`: `inventory.view`, `inventory.create`, `inventory.edit`, `production.view`, `production.edit`
- `sales`: `sales.view`, `sales.create`, `sales.edit`, `sales.cancel`, `sales.notes`, `sales.export`
- `receipts`: `receipts.view`, `receipts.create`, `receipts.edit`, `receipts.approve`, `receipts.cancel`, `receipts.screenshots`
- `payments`: `payments.view`, `payments.create`, `payments.edit`, `payments.approve`, `payments.cancel`, `expenses.view`, `expenses.create`, `expenses.approve`
- `accounting`: `accounting.view`, `accounting.create`, `accounting.edit`
- `bank`: `bank.view`, `bank.create`, `bank.approve`
- `reports`: `reports.view`, `reports.purchase`, `reports.sales`, `reports.pickup`, `reports.stock`, `reports.finance`, `reports.export`
- `documents`: `documents.view`, `documents.financial`

<br/>

---

<br/>

---

## 3.5 End-to-End Cross-Role Handoff & Approval Matrix

This table defines **who creates/uploads a record**, **whose queue/inbox receives it**, **who approves/rejects/cancels it**, and **what database side-effects & notifications fire**:

| Workflow | Created / Uploaded By | Lands In (Queue / Route) | Approved / Processed By | Threshold / Rule | Notifications & Side Effects |
| --- | --- | --- | --- | --- | --- |
| **Mandi Excel Upload** | `PE`, `PM`, `OW` | `/approvals` (`Excel Batches` tab) & `/purchase-imports` | `PM` or `OW` (`imports.approve`) | Only `status === 'Valid'` rows convert to purchases | Creates `Approved` purchases (`source: 'Excel'`), posts `buildPurchaseJournal`, notifies `OW, PM, AC, SM` |
| **Manual Purchase Entry** | `PE`, `PM`, `OW` | `/approvals` (`Purchases` tab) & `/purchases` | `PM` (up to ₹1,00,000), `AC` check, `OW` (above ₹1,00,000) | `SEED_APPROVAL_RULES`: `thresholdPaise = 10000000` | On `Approved`: posts `buildPurchaseJournal`. On `Rejected`: requires `rejectReason`. Cancel (`OW`): reverses ledger |
| **Market Pickup & Weighbridge** | `PE`, `PM`, `OW` | `/pickups` & `/pickups/:id` | `PE` / `PM` updates `Pending → Picked Up → In Transit → Delivered` | `actualWeightKg > 0` + optional `weighbridgeSlip` | On `Delivered`: adds `actualWeightKg` once to target `warehouseId`, notifies `OW, PM, PE, SM` |
| **Purchase Return** | `PM`, `OW` | `/purchase-returns` | `PM` / `OW` (`purchases.edit` / `purchases.approve`) | Linked to existing purchase & vendor | On `Approved`: deducts stock (`Purchase Return`), marks purchase `Returned`, posts `buildPurchaseReturnJournal` |
| **Milling Production Batch** | `SM`, `OW` | `/production` | `SM` / `OW` (`production.edit`) | Checks `rawInputKg <= availableStock` | Deducts `rawInputKg` from `warehouseId`; adds `finishedOutputKg` + `byProducts` KG |
| **GST Sales Invoice** | `SE`, `AC`, `OW` | `/sales/invoices` | `SE` / `AC` issues (`Draft` → `Issued`) | Checks `creditLimitPaise`; intra (`27`) = CGST+SGST else IGST | On `Issued`: deducts stock once + posts `buildInvoiceJournal`. Cancel (`OW`): reverses stock & ledger |
| **Customer Receipt + Screenshots** | `AC`, `OW` | `/approvals` (`Receipts` tab) & `/receipts` | `AC` (up to ₹2,50,000), `OW` review (above ₹2,50,000) | Screenshots NEVER auto-verify; `reconciled` stays `false` | On `Approved`: updates invoice `Paid` / `Partially Paid`, posts `buildReceiptJournal` |
| **Vendor Payment / Refund** | `AC`, `OW` | `/approvals` (`Payments` tab) & `/payments` | `AC` (up to ₹1,50,000), `OW` (above ₹1,50,000) | `thresholdPaise = 15000000` | On `Approved`: updates vendor balance / customer refund + posts `buildPaymentJournal` |
| **Mill / Operational Expense** | `AC`, `OW` | `/approvals` (`Expenses` tab) & `/expenses` | `AC` (up to ₹50,000), `OW` (above ₹50,000) | `thresholdPaise = 5000000` | On `Approved`: posts `buildExpenseJournal` to category expense head |
| **Bank Statement & Recon** | `AC`, `OW` | `/bank/statements` & `/bank/reconcile/:id` | `AC` / `OW` (`bank.approve`) | Auto-suggests matches by `utr`/`rrn` + amount + date | On Match: bank row `Matched` + linked Receipt/Payment `reconciled = true` |

<br/>

### Complete Role × Permission Matrix (`src/utils/permissions.js`)

| Module | `OW` | `AC` | `PM` | `PE` | `SM` | `SE` |
| --- | --- | --- | --- | --- | --- | --- |
| `admin` (`users`, `roles`, `activity`, `approvals`, `settings`) | All 5 | — | — | — | — | — |
| `vendors` (`view`, `create`, `edit`, `import`, `sensitive`) | All 5 | `view`, `sensitive` | All 5 | `view` | — | — |
| `customers` (`view`, `create`, `edit`, `import`) | All 4 | `view` | — | — | — | All 4 |
| `imports` (`view`, `create`, `edit`, `approve`) | All 4 | `view` | All 4 | `view`, `create`, `edit` | — | — |
| `purchases` (`view`, `create`, `edit`, `approve`, `cancel`, `export`) | All 6 | `view`, `approve`, `export` | `view`, `create`, `edit`, `approve`, `export` | `view`, `create`, `edit` | `view` | — |
| `pickups` (`view`, `create`, `edit`) | All 3 | `view` | All 3 | All 3 | `view` | — |
| `inventory` (`inventory.view/create/edit`, `production.view/edit`) | All 5 | `inventory.view` | `inventory.view` | — | All 5 | `inventory.view` |
| `sales` (`view`, `create`, `edit`, `cancel`, `notes`, `export`) | All 6 | `view`, `create`, `edit`, `notes`, `export` | — | — | `view` | `view`, `create`, `edit`, `export` |
| `receipts` (`view`, `create`, `edit`, `approve`, `cancel`, `screenshots`) | All 6 | `view`, `create`, `edit`, `approve`, `screenshots` | — | — | — | `view` |
| `payments` & `expenses` (`payments.*`, `expenses.*`) | All 8 | `payments.view/create/edit/approve`, `expenses.view/create/approve` | `payments.view` | — | — | — |
| `accounting` (`view`, `create`, `edit`) | All 3 | All 3 | — | — | — | — |
| `bank` (`view`, `create`, `approve`) | All 3 | All 3 | — | — | — | — |
| `reports` (`view`, `purchase`, `sales`, `pickup`, `stock`, `finance`, `export`) | All 7 | All 7 | `view`, `purchase`, `export` | `view`, `pickup` | `view`, `stock` | `view`, `sales` |
| `documents` (`view`, `financial`) | Both | Both | `view` | `view` | `view` | `view` |

<br/>

---

# 4. Role-by-Step Backend Implementation Guide

Below is the step-by-step breakdown of what each role does in the UI, which routes & permissions apply, and what backend endpoints, validations, and side effects are required.

<br/>

---

# ROLE 1 — Purchase Executive (`PE`)

> **Focus:** Mandi procurement entry, vendor Excel sheet upload & header mapping, and scheduling/updating market pickups.

- **Default Permissions:** `vendors.view`, `imports.*` (`view`, `create`, `edit`), `purchases.*` (`view`, `create`, `edit`), `pickups.*` (`view`, `create`, `edit`), `reports.view`, `reports.pickup`, `documents.view`

- **Routes Owned:** `/purchase-imports`, `/purchase-imports/new`, `/purchase-imports/:id/mapping`, `/purchases`, `/purchases/new`, `/purchases/:id`, `/purchases/:id/edit`, `/pickups`, `/pickups/new`, `/pickups/:id`

<br/>

### Step 1 — Upload Mandi Excel Sheet (`/purchase-imports/new`)

- **Endpoint:** `POST /api/purchase-imports/upload` (multipart `.xlsx` / `.xls`)

- **Backend Logic:**
  - Parse workbook headers and rows server-side (replacing `extractRowsFromSample` in `src/services/purchaseService.js`).
  - Auto-map column headers against `COLUMN_SYNONYMS` (`purchaseDate`, `vendorName`, `productName`, `quantity`, `unit`, `weightKg`, `rate`, `totalAmount`, `commission`, `transportation`, `otherExpenses`, `netAmount`).
  - Check if a saved vendor mapping template exists (`mappingTemplates` matched by `vendorId` or header signature).
  - Set batch status to `Ready for Review` if a template matched, otherwise `Needs Mapping`.

<br/>

### Step 2 — Map Excel Columns (`/purchase-imports/:id/mapping`)

- **Endpoint:** `PUT /api/purchase-imports/:id/mapping`

- **Backend Logic:**
  - Accept `{ vendorId, mapping, saveAsTemplate, templateName }`.
  - If `saveAsTemplate` is true, upsert into `mapping_templates` (`POST/PUT /api/mapping-templates`).
  - Re-extract and run row-level validation (`validateImportRow`):
    - Date format `YYYY-MM-DD`, vendor exists in `vendors`, product exists in `products`, `quantity > 0`, `rate > 0`.
    - Math check: `Math.abs(totalAmount - quantity * rate) <= 5` and `Math.abs(netAmount - (totalAmount + commission + transportation + otherExpenses)) <= 5`.
    - **Duplicate detection:** compute fingerprint `${purchaseDate}|${vendorName}|${productName}|${quantity}|${rate}` against both the current batch and existing `purchases`.
  - Assign each row `status`: `'Valid' | 'Error' | 'Duplicate'` + cell-level `errors` map; set batch status to `'Ready for Review'`.

<br/>

### Step 3 — Create / Edit Manual Purchase Entry (`/purchases/new`, `/purchases/:id/edit`)

- **Endpoints:** `POST /api/purchases`, `PUT /api/purchases/:id`

- **Backend Logic:**
  - Compute `linesTotalPaise`, `chargesTotalPaise = loadingPaise + transportPaise + labourPaise + commissionPaise + otherExpensesPaise`, and `finalAmountPaise = linesTotalPaise + chargesTotalPaise`.
  - Assign `voucherNumber` (`PUR/26-27/XXXX`), `source: 'Manual'`, `status: 'Draft' | 'Pending Approval'`, `paymentStatus: 'Unpaid'`.
  - Persist bill attachment metadata (`billAttachment`).
  - **Important:** Do **not** post accounting ledger entries or stock increases on purchase creation — ledger posts only on `Approved`, and stock increases only when pickup is `Delivered`.

<br/>

### Step 4 — Schedule & Track Market Pickup (`/pickups/new`, `/pickups/:id`)

- **Endpoints:** `POST /api/pickups`, `PATCH /api/pickups/:id`, `POST /api/pickups/:id/deliver`

- **Backend Logic:**
  - Link to an approved `purchaseId`, transporter (`transporterId`), `vehicleNumber`, `driverName`, `driverMobile`, `pickupPerson`, `pickupLocation`, `warehouseId`, and expected quantity/weight.
  - Enforce pickup status progression: `Pending` → `Picked Up` → `In Transit` → `Delivered`.
  - On transition to **`Delivered`**:
    - Require `actualWeightKg > 0` and optional `weighbridgeSlip` attachment.
    - Mark `deliveredAt` timestamp, create stock inward movement (`Purchase Inward` for `actualWeightKg` in target `warehouseId` — **idempotent, increase stock once**), emit activity log, and notify `OW`, `PM`, `PE`, `SM`.

<br/>

---

<br/>

# ROLE 2 — Purchase Manager (`PM`)

> **Focus:** Vendor & transporter master management, Excel review & row approvals, purchase approval/rejection, mapping templates, and purchase returns.

- **Default Permissions:** `vendors.*` (including `vendors.sensitive`, `vendors.import`), `imports.*` (including `imports.approve`), `purchases.view`, `purchases.create`, `purchases.edit`, `purchases.approve`, `purchases.export`, `pickups.*`, `inventory.view`, `payments.view`, `reports.view`, `reports.purchase`, `reports.export`, `documents.view`

- **Routes Owned:** `/vendors`, `/vendors/new`, `/vendors/import`, `/vendors/:id`, `/vendors/:id/edit`, `/transporters`, `/purchase-imports/:id/review`, `/purchase-imports/templates`, `/purchase-returns`, plus `/approvals`

<br/>

### Step 1 — Manage Vendor & Transporter Masters (`/vendors/*`, `/transporters`)

- **Endpoints:** `GET/POST/PUT /api/vendors`, `POST /api/vendors/import` (CSV bulk import), `GET/POST/PUT /api/transporters`

- **Backend Logic:**
  - Validate GSTIN, PAN, IFSC, mobile, email; guard sensitive bank/PAN fields behind `vendors.sensitive`.
  - Track vendor `openingBalancePaise` and `paymentTerms`.
  - Store transporter `vehicles` array (`{ vehicleNumber, type, capacityKg, driverName, driverMobile }`).

<br/>

### Step 2 — Review & Approve Excel Import Rows (`/purchase-imports/:id/review`)

- **Endpoints:** `PATCH /api/purchase-imports/:id/rows/:rowId` (inline edit/revalidate), `POST /api/purchase-imports/:id/approve`

- **Backend Logic (mirrors `approveImportRowsThunk`):**
  - Accept `{ rowIds }`; validate all selected rows currently have `status === 'Valid'`.
  - Inside a **DB transaction**, convert each selected row into an `Approved` purchase (`source: 'Excel'`, `uploadId`, `paymentStatus: 'Unpaid'`, auto-generated `PUR/26-27/XXXX`), mark row `status: 'Approved'`, and update batch status (`Completed` if no `Valid`/`Error`/`Duplicate` rows remain, else `Ready for Review`).
  - Post Purchase Journal entries to the ledger (`buildPurchaseJournal`), write activity log, and notify `OW`, `PM`, `AC`, `SM`.

<br/>

### Step 3 — Approve or Reject Manual Purchases (`/approvals`, `/purchases/:id`)

- **Endpoints:** `POST /api/purchases/:id/approve`, `POST /api/purchases/:id/reject`

- **Backend Logic:**
  - Check approval threshold from `approval_rules` (`Purchase` rule default threshold: **`₹1,00,000` / `10000000` paise**). Amounts above threshold require `OW` final approval.
  - On `Approved`: set `approvedBy`, `approvedAt`, post `buildPurchaseJournal` ledger lines, log activity.
  - On `Rejected`: require `rejectReason`, set `status: 'Rejected'`, log activity.

<br/>

### Step 4 — Manage Mapping Templates & Purchase Returns (`/purchase-imports/templates`, `/purchase-returns`)

- **Endpoints:** `GET/POST/PUT/DELETE /api/mapping-templates`, `GET/POST /api/purchase-returns`

- **Backend Logic:**
  - Purchase Return (`PR/26-27/XXXX`) when `Approved` updates return status, **reduces inventory** (`Purchase Return`), **reduces Vendor Payable**, and posts `buildPurchaseReturnJournal` (`Dr Accounts Payable`, `Cr Purchase Return`).

<br/>

---

<br/>

# ROLE 3 — Store Manager (`SM`)

> **Focus:** Product varieties, godowns/warehouses, opening stock, inward/outward/transfers/adjustments, and milling production batches.

- **Default Permissions:** `purchases.view`, `pickups.view`, `inventory.*` (`view`, `create`, `edit`), `production.*` (`view`, `edit`), `sales.view`, `reports.view`, `reports.stock`, `documents.view`

- **Routes Owned:** `/inventory/products`, `/inventory/warehouses`, `/inventory/stock`, `/inventory/movements`, `/inventory/transfers`, `/inventory/adjustments`, `/inventory/opening`, `/production`

<br/>

### Step 1 — Maintain Product Catalog & Warehouses (`/inventory/products`, `/inventory/warehouses`)

- **Endpoints:** `GET/POST/PUT /api/products`, `GET/POST/PUT /api/warehouses`

- **Backend Logic:**
  - Products carry `category` (`PRODUCT_CATEGORIES`: Paddy, Raw Rice, Basmati Rice, Non-Basmati Rice, Wheat, Chana Dal, Moong Dal, Masoor Dal, Toor Dal, Urad Dal, By-Product), `minStockKg` (reorder threshold), `hsnCode`, default `gstRate`, and unit cost/sale rates.

<br/>

### Step 2 — Set Opening Stock (`/inventory/opening`)

- **Endpoint:** `PUT /api/inventory/opening-stock`

- **Backend Logic:**
  - Upsert unique per `(productId, warehouseId)` with `qtyKg` (converted via `convertToKg`).

<br/>

### Step 3 — Compute Live Stock & Movements (`/inventory/stock`, `/inventory/movements`, `/inventory/transfers`, `/inventory/adjustments`)

- **Endpoints:** `GET /api/inventory/stock`, `POST /api/inventory/movements`

- **Stock Balance Formula (`src/utils/stock.js`):**
  Stock per `(productId, warehouseId)` in KG is strictly derived from:
  - `+` Opening Stock
  - `+` Delivered Pickups (`status === 'Delivered'`, using `actualWeightKg`)
  - `+` Manual `Inward` movements
  - `-` Issued/Partially Paid/Paid Sales Invoices (skipping `Draft` and `Cancelled`)
  - `-` Manual `Outward` / `Dispatch` movements
  - `- / +` Warehouse `Transfer` (`fromWarehouseId` → `toWarehouseId`)
  - `+/-` Stock `Adjustment` (`direction === 'Decrease' ? -kg : +kg`)
  - `-` Approved `Purchase Return`
  - `+` Approved `Sales Return`
  - `- / +` `Production Batch` (`-` raw input KG, `+` finished output KG & by-products KG)

- **Validation:** Prevent negative stock dispatches/transfers unless explicitly permitted by adjustment. Flag low-stock alerts whenever `totalQtyKg < product.minStockKg`.

<br/>

### Step 4 — Log Milling Production Batches (`/production`)

- **Endpoints:** `GET/POST /api/production-batches`

- **Backend Logic:**
  - Assign `batchNumber` (`MILL/26-27/XXXX`).
  - Validate raw material input (`rawProductId`, `warehouseId`, `rawInputKg`) against available warehouse stock.
  - Record finished output (`finishedProductId`, `finishedOutputKg`), optional `byProducts` (`[{ productId, name, qtyKg }]`), and `wastageKg` inside a single transaction; calculate `yieldPercent` (`(finishedOutputKg / rawInputKg) * 100`).

<br/>

---

<br/>

# ROLE 4 — Sales Executive (`SE`)

> **Focus:** Customer master, CSV customer import, GST sales invoices, A4 print/share, and tracking receivables.

- **Default Permissions:** `customers.*` (`view`, `create`, `edit`, `import`), `inventory.view`, `sales.view`, `sales.create`, `sales.edit`, `sales.export`, `receipts.view`, `reports.view`, `reports.sales`, `documents.view`

- **Routes Owned:** `/customers`, `/customers/new`, `/customers/import`, `/customers/:id`, `/customers/:id/edit`, `/sales/invoices`, `/sales/invoices/new`, `/sales/invoices/:id`, `/sales/invoices/:id/edit`

<br/>

### Step 1 — Customer Master & Bulk CSV Import (`/customers/*`)

- **Endpoints:** `GET/POST/PUT /api/customers`, `POST /api/customers/import`

- **Backend Logic:**
  - Store `gstin`, `stateCode` (derived from first 2 digits of GSTIN), `creditLimitPaise`, `openingBalancePaise`, `paymentTerms`, and contact info.
  - Customer Balance Formula (`selectCustomerBalances`): `openingBalancePaise + sum(non-Draft/non-Cancelled invoices) + sum(Customer Refunds) + sum(Customer Debit Notes) - sum(Approved Receipts) - sum(Approved Sales Returns / Credit Notes)`.

<br/>

### Step 2 — Create & Issue GST Sales Invoice (`/sales/invoices/new`, `/sales/invoices/:id/edit`)

- **Endpoints:** `POST /api/sales/invoices`, `PUT /api/sales/invoices/:id`

- **Backend Logic:**
  - Check customer `creditLimitPaise` vs `(currentOutstanding + grandTotalPaise)` and return warning/flag if exceeded.
  - Calculate per-line taxable amount + GST (`0/5/12/18%`) + `transportChargesPaise` + `loadingChargesPaise` → `cgstPaise` & `sgstPaise` (intra-state `27`) OR `igstPaise` (inter-state).
  - Assign `invoiceNumber` (`INV/26-27/XXXX`), `dueDate`, and optional payment reference fields (`mode`, `rrn`/`utr` as strings).

- **Side Effects when `status === 'Issued'` (not `Draft`):**
  - Deduct each line's `weightKg` from `warehouseId` inventory once.
  - Post `buildInvoiceJournal` (`Dr Accounts Receivable`, `Cr Sales Revenue`, `Cr Output CGST/SGST/IGST`).
  - Recompute `isOverdue`: `status` not in `['Paid', 'Draft', 'Cancelled']` AND `balancePaise > 0` AND `dueDate < TODAY_ISO`.

<br/>

---

<br/>

# ROLE 5 — Accountant (`AC`)

> **Focus:** Customer receipts with payment screenshots, vendor payments & mill expenses, credit/debit notes & sales returns, double-entry accounting books/statements, and bank reconciliation.

- **Default Permissions:** `vendors.view`, `vendors.sensitive`, `customers.view`, `imports.view`, `purchases.view`, `purchases.approve`, `purchases.export`, `pickups.view`, `inventory.view`, `sales.view`, `sales.create`, `sales.edit`, `sales.notes`, `sales.export`, `receipts.*` (`view`, `create`, `edit`, `approve`, `screenshots`), `payments.*` (`view`, `create`, `edit`, `approve`), `expenses.*` (`view`, `create`, `approve`), `accounting.*`, `bank.*`, `reports.*`, `documents.*`

- **Routes Owned:** `/receipts`, `/receipts/new`, `/receipts/:id`, `/payments`, `/expenses`, `/sales/returns`, `/sales/notes`, `/accounting/accounts`, `/accounting/vouchers`, `/accounting/ledgers`, `/accounting/books`, `/accounting/statements`, `/bank/statements`, `/bank/reconcile/:id`

<br/>

### Step 1 — Record & Approve Customer Receipts (`/receipts/new`, `/receipts/:id`)

- **Endpoints:** `POST /api/receipts`, `POST /api/receipts/:id/approve`, `POST /api/receipts/:id/cancel`

- **Critical Business Rule:**
  - **Uploading payment screenshots (`JPG`/`PNG`/`PDF`) NEVER marks a receipt as reconciled/verified!** Newly created receipts must have `reconciled: false` (`"Not reconciled"` badge) until explicitly matched against an uploaded bank statement row.
  - Store `mode` (`PAYMENT_MODES`), `bankAccountId`, `utr`/`rrn` (strings), `amountPaise`, `invoiceId`, and `screenshots` array (`{ id, name, size, type, url, uploadedAt }`).
  - On **`Approved`**: recompute linked invoice `status` (`Paid` if `sum(approvedReceipts) >= grandTotalPaise`, `Partially Paid` if `> 0`, else `Issued`), and post `buildReceiptJournal` (`Dr Cash/Bank`, `Cr Accounts Receivable`).

<br/>

### Step 2 — Vendor Payments, Customer Refunds & Operational Expenses (`/payments`, `/expenses`)

- **Endpoints:** `GET/POST /api/payments`, `POST /api/payments/:id/approve`, `POST /api/payments/:id/cancel`, `GET/POST /api/expenses`, `POST /api/expenses/:id/approve`, `POST /api/expenses/:id/cancel`

- **Backend Logic:**
  - Enforce approval thresholds (`Payment`: `₹1,50,000` / `15000000` paise; `Expense`: `₹50,000` / `5000000` paise).
  - Payments (`PAY/26-27/XXXX`): `paymentType` `'Vendor Payment'` (`Dr Accounts Payable`, `Cr Cash/Bank`) or `'Customer Refund'` (`Dr Accounts Receivable`, `Cr Cash/Bank`).
  - Expenses (`EXP/26-27/XXXX`): map `category` (`EXPENSE_CATEGORIES`) via `getExpenseAccountId` (`Dr Expense Account`, `Cr Cash/Bank`).

<br/>

### Step 3 — Sales Returns, Credit Notes & Debit Notes (`/sales/returns`, `/sales/notes`)

- **Endpoints:** `GET/POST /api/sales-notes`, `PATCH /api/sales-notes/:id/status`

- **Backend Logic:**
  - Prefix by `noteType`: `SR/26-27/` (Sales Return), `CN/26-27/` (Credit Note), `DN/26-27/` (Debit Note).
  - Sales Return adds returned `weightKg` back to stock (`computeStockBalances`) and posts `Dr Sales Return & Allowances`, `Cr Accounts Receivable`.
  - Vendor Debit Note posts `Dr Accounts Payable`, `Cr Purchase Return`; Customer Debit Note posts `Dr Accounts Receivable`, `Cr Sales Revenue`.

<br/>

### Step 4 — Chart of Accounts, Journal/Contra Vouchers, Ledgers & Statements (`/accounting/*`)

- **Endpoints:** `GET/POST/PUT /api/accounting/accounts`, `GET/POST /api/accounting/vouchers`, `GET /api/accounting/ledgers`, `GET /api/accounting/books`, `GET /api/accounting/statements`

- **Backend Logic:**
  - **Manual Journal / Contra (`JV/26-27/`, `CNT/26-27/`):** Validate `sum(debitPaise) === sum(creditPaise)` and `> 0` before saving.
  - **Derived Double-Entry Ledger:** Combine all `Approved` Purchases, `Issued`/`Partially Paid`/`Paid` Invoices, `Approved` Receipts, `Approved` Payments, `Approved` Expenses, `Approved` Purchase Returns, `Approved` Sales Notes, and `Approved` Manual Journal/Contra Vouchers.
  - Compute **Trial Balance** (`isBalanced: totalDebit === totalCredit`), **Profit & Loss**, and **Balance Sheet** dynamically (or via atomic ledger table).

<br/>

### Step 5 — Bank Statement Import & Reconciliation (`/bank/statements`, `/bank/reconcile/:id`)

- **Endpoints:** `POST /api/bank/statements` (CSV upload), `POST /api/bank/statements/:id/rows/:rowId/match`, `POST /api/bank/statements/:id/rows/:rowId/unmatch`

- **Backend Logic:**
  - Parse bank statement rows (`date`, `description`, `utr`, `creditPaise`, `debitPaise`, `balancePaise`).
  - Auto-suggest matches (`status: 'Suggested'`) against unreconciled `Approved` Receipts & Payments using **exact/partial `utr`/`rrn` match + amount match + date proximity**, exposing `matchReason` and `suggestedMatchId`.
  - Detect duplicate bank rows (`status: 'Duplicate'`).
  - On **Approve Match** (`approveBankMatchThunk`): mark bank row `status: 'Matched'` (`matchedReceiptId` or `matchedPaymentId`) AND flip the linked Receipt/Payment `reconciled = true` inside one transaction!

<br/>

---

<br/>

# ROLE 6 — Super Admin / Owner (`OW`)

> **Focus:** Executive KPIs & charts, final high-value approvals, user & RBAC permission management, approval rule thresholds, company settings, audit logs, and global reports/documents.

- **Default Permissions:** `ALL_PERMISSIONS` (full access across all 14 modules)

- **Routes Owned:** `/admin/users`, `/admin/roles`, `/admin/activity`, `/admin/approvals`, `/admin/settings`, plus shared `/dashboard`, `/approvals`, `/reports/*`, `/notifications`, `/documents`, `/profile`

<br/>

### Step 1 — Executive Dashboard & Analytics (`/dashboard`)

- **Endpoint:** `GET /api/dashboard/metrics?from=&to=`

- **Returns:**
  - Total Purchases, Total Sales, Customer Outstanding, Vendor Outstanding
  - Today's Purchases/Sales & Today's Cash/Bank
  - Stock Available (KG & value), Pending Pickups & Pending Approvals count
  - Monthly income vs expenses series, sales/purchase trend, stock by category (Quintals), low-stock alerts, and recent activity logs.

<br/>

### Step 2 — High-Value Approvals & Voucher Cancellations (`/approvals`)

- **Endpoints:**
  - `POST /api/purchases/:id/cancel` (reverses purchase ledger impact; requires `cancelReason`)
  - `POST /api/sales/invoices/:id/cancel` (reverses stock deduction + invoice ledger impact)
  - `POST /api/receipts/:id/cancel` (recomputes linked invoice payment status + reverses ledger)
  - `POST /api/payments/:id/cancel` & `POST /api/expenses/:id/cancel`

- **Rule:** Never hard-delete approved financial vouchers; preserve immutable status `'Cancelled'` with `cancelReason`, actor, and timestamp.

<br/>

### Step 3 — User & Live RBAC Matrix Management (`/admin/users`, `/admin/roles`)

- **Endpoints:** `GET/POST/PUT /api/admin/users`, `PATCH /api/admin/users/:id/status`, `GET/PUT /api/admin/roles/:roleCode/permissions`

- **Backend Logic:**
  - Creating/editing users sets `roleCode`, `status` (`Active` / `Inactive`). Deactivating a user immediately blocks login (`401`/`403`) and active tokens.
  - Updating a role's permission array persists to DB so sidebar menus, route guards, and API middleware enforce changes immediately.

<br/>

### Step 4 — Configurable Approval Rules & Company Settings (`/admin/approvals`, `/admin/settings`)

- **Endpoints:** `GET/PUT /api/admin/approval-rules`, `GET/PUT /api/admin/company-settings`

- **Settings Managed:** Company legal name, GSTIN, PAN, state & `stateCode`, `bagWeightKg` (default `50`), `financialYear`, bank accounts (`HDFC`, `SBI`, UPI IDs), voucher `numberSeries` prefixes, and backup health metadata.

<br/>

### Step 5 — Audit Activity Log, Notifications, Document Centre & Reports (`/admin/activity`, `/notifications`, `/documents`, `/reports/*`)

- **Endpoints:**
  - `GET /api/admin/activity-logs` — immutable audit trail (`userId`, `userName`, `roleCode`, `module`, `action`, `details`, `timestamp`) appended on every create/approve/reject/cancel/deliver/match action.
  - `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all` — role-targeted notifications (`roles: ['OW', 'PM', ...]`).
  - `GET /api/documents` — unified index of uploaded `Vendor Bill`, `Excel Sheet`, `Payment Screenshot`, `Receipt Voucher`, `Sales Invoice`, `Weighbridge Slip`, `Transport Document`, and `Bank Statement` files (restricted financial docs require `documents.financial`).
  - `GET /api/reports/:type` — server-filtered reporting (`purchase`, `sales`, `vendor-ledger`, `customer-ledger`, `pickup`, `transportation`, `stock`, `production`, `payment`, `receipt`, `expense`, `outstanding`, `bank-reconciliation`, `profit-loss`) with CSV / Excel-compatible UTF-8 BOM CSV export (`reports.export`).

<br/>

---

## 5. Summary of Frontend Service → Backend API Mapping

| Frontend Module | Existing Stub / Thunk | Recommended Backend Base Route |
| --- | --- | --- |
| Auth & Profile | `src/services/authService.js` | `/api/auth/*`, `/api/profile` |
| Masters (Vendors, Customers, Transporters, Products, Warehouses) | `src/services/masterService.js` | `/api/vendors/*`, `/api/customers/*`, `/api/transporters/*`, `/api/products/*`, `/api/warehouses/*` |
| Purchases & Excel Imports | `src/services/purchaseService.js`, `src/store/thunks/appThunks.js` | `/api/purchases/*`, `/api/purchase-imports/*`, `/api/mapping-templates/*`, `/api/purchase-returns/*` |
| Pickups & Weighbridge | `src/services/pickupService.js`, `markPickupDeliveredThunk` | `/api/pickups/*` |
| Inventory & Milling | `src/services/inventoryService.js`, `src/utils/stock.js` | `/api/inventory/*`, `/api/production-batches/*` |
| Sales, Receipts, Payments, Expenses | `src/services/salesFinanceService.js`, `src/store/thunks/appThunks.js` | `/api/sales/invoices/*`, `/api/sales-notes/*`, `/api/receipts/*`, `/api/payments/*`, `/api/expenses/*` |
| Accounting & Bank Recon | `src/services/accountingService.js`, `src/utils/accounting.js`, `approveBankMatchThunk` | `/api/accounting/*`, `/api/bank/statements/*` |
| Admin, RBAC, Audit & Settings | `src/services/adminService.js`, `src/utils/permissions.js` | `/api/admin/*`, `/api/notifications/*`, `/api/documents/*`, `/api/reports/*` |

<br/>

---

## 6. Double-Entry Ledger Rules, Status Enums & Core DB Entities

### Automated Double-Entry Postings (`src/utils/accounting.js`)

| Transaction Type | Trigger Status | Debit Account(s) | Credit Account(s) |
| --- | --- | --- | --- |
| Purchase (`buildPurchaseJournal`) | `Approved` / `Returned` | `Purchases Account` (`linesTotalPaise`), `Freight, Mandi & Loading Charges` (`chargesTotalPaise`) | `Accounts Payable` (`finalAmountPaise`) |
| Purchase Return (`buildPurchaseReturnJournal`) | `Approved` | `Accounts Payable` | `Purchase Return` |
| Sales Invoice (`buildInvoiceJournal`) | `Issued` / `Partially Paid` / `Paid` | `Accounts Receivable` (`grandTotalPaise`) | `Sales Revenue` (`taxable + freight`), `Output CGST` / `Output SGST` / `Output IGST` |
| Customer Receipt (`buildReceiptJournal`) | `Approved` | `Cash-in-Hand` (`acc-cash`) or `Bank Account` (`bankAccountId`) | `Accounts Receivable` |
| Vendor Payment (`buildPaymentJournal`) | `Approved` | `Accounts Payable` | `Cash-in-Hand` or `Bank Account` |
| Customer Refund (`buildPaymentJournal`) | `Approved` | `Accounts Receivable` | `Cash-in-Hand` or `Bank Account` |
| Operational Expense (`buildExpenseJournal`) | `Approved` | Category Expense Head (`getExpenseAccountId`) | `Cash-in-Hand` or `Bank Account` |
| Sales Return / Credit Note (`buildSalesNoteJournal`) | `Approved` | `Sales Return & Allowances` | `Accounts Receivable` |
| Debit Note (`buildSalesNoteJournal`) | `Approved` | `Accounts Payable` (vendor) / `Accounts Receivable` (customer) | `Purchase Return` (vendor) / `Sales Revenue` (customer) |

<br/>

### Allowed Status Enums (`src/utils/constants.js`)

- **Excel Batch (`UPLOAD_STATUSES`):** `Uploaded`, `Processing`, `Needs Mapping`, `Ready for Review`, `Completed`, `Failed`
- **Excel Row (`IMPORT_ROW_STATUSES`):** `Valid`, `Error`, `Duplicate`, `Approved`, `Rejected`
- **Purchase (`PURCHASE_STATUSES`):** `Draft`, `Pending Approval`, `Approved`, `Rejected`, `Cancelled`, `Returned`
- **Payment Status (`PAYMENT_STATUSES`):** `Unpaid`, `Partially Paid`, `Paid`, `Overdue`
- **Pickup (`PICKUP_STATUSES`):** `Pending`, `Picked Up`, `In Transit`, `Delivered`
- **Invoice (`INVOICE_STATUSES`):** `Draft`, `Issued`, `Partially Paid`, `Paid`, `Cancelled`
- **Receipt / Payment / Expense / Journal (`VOUCHER_STATUSES`):** `Draft`, `Pending Approval`, `Approved`, `Cancelled`
- **Bank Statement Row (`BANK_ROW_STATUSES`):** `Unmatched`, `Suggested`, `Matched`, `Duplicate`
- **User (`USER_STATUSES`):** `Active`, `Inactive`

<br/>

### Recommended Core Database Tables

- **Auth & Admin:** `users`, `role_permissions`, `approval_rules`, `company_settings`, `activity_logs`, `notifications`
- **Masters:** `vendors`, `customers`, `transporters` (with `vehicles` JSON/child table), `products`, `warehouses`
- **Procurement & Logistics:** `excel_imports`, `excel_import_rows`, `mapping_templates`, `purchases`, `purchase_lines`, `purchase_returns`, `pickups`
- **Inventory & Milling:** `opening_stock`, `stock_movements`, `production_batches`, `production_by_products`
- **Sales & Finance:** `invoices`, `invoice_lines`, `sales_notes`, `receipts`, `payments`, `expenses`, `documents` (polymorphic attachment metadata)
- **Accounting & Banking:** `accounts`, `journal_vouchers`, `journal_lines`, `bank_statements`, `bank_statement_rows`
