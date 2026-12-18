# Mill ERP API Reference (Milestone M0)

Base URL: `/api/v1`  
Interactive OpenAPI / Swagger UI: `GET /docs` (`GET /docs.json` for raw OpenAPI 3.0.3 JSON).

## 1. Response Envelope & Conventions

### Success
```json
{
  "data": {},
  "meta": {
    "page": 1,
    "pageSize": 25,
    "total": 120
  }
}
```
(`meta` is included on paginated endpoints.)

### Error
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "fields": [
      { "field": "email", "message": "Valid email is required" }
    ],
    "requestId": "6e75b5f2-..."
  }
}
```

### Error Codes
| Code | HTTP Status |
| --- | --- |
| `UNAUTHENTICATED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `CONFLICT` | 409 |
| `PAYLOAD_TOO_LARGE` | 413 |
| `VALIDATION_ERROR` | 422 |
| `RATE_LIMITED` | 429 |
| `INTERNAL` | 500 |

### Headers
- `Authorization: Bearer <accessToken>`
- `Idempotency-Key: <unique-key>` (supported on `POST /users`; replays prior `2xx` result for matching payload, or returns `409 CONFLICT` on payload mismatch)
- `X-Request-Id`: echoed on responses and included in `error.requestId`

## 2. Endpoints

### Health (Public)
- `GET /api/v1/health` — Liveness probe (`200 OK`)
- `GET /api/v1/health/ready` — Database readiness probe (`200 OK` / `500 INTERNAL`)

### Auth & Session
- `POST /api/v1/auth/login` — Body: `{ "identifier": "owner@demo.in" | "JME26OAAA000", "password": "..." }`. Sets `httpOnly` refresh cookie `mill_erp_refresh` (`sameSite: lax`) and returns `{ accessToken, user, roleCode, permissions }`. Locks account after `LOCKOUT_MAX_ATTEMPTS` failures (`429 RATE_LIMITED`).
- `POST /api/v1/auth/refresh` — Uses `mill_erp_refresh` cookie, rotates token in DB, returns fresh `accessToken`. Reuse of any previously rotated token revokes the entire token family (`401`).
- `POST /api/v1/auth/logout` — Revokes token family and clears refresh cookie.
- `POST /api/v1/auth/forgot-password` — Body: `{ "email": "..." }`. Prints 6-digit OTP + reset link to console (`EMAIL_DRIVER=console`); always returns generic `200`.
- `POST /api/v1/auth/verify-reset-otp` — Body: `{ "email": "...", "otp": "123456" }`. Verifies OTP and returns `{ verified: true, resetToken }`.
- `POST /api/v1/auth/reset-password` — Body: `{ "email": "...", "otp": "123456", "newPassword": "..." }` OR `{ "token": "<resetToken>", "newPassword": "..." }`.
- `POST /api/v1/auth/change-password` — Requires `Bearer` token. Body: `{ "currentPassword": "...", "newPassword": "..." }`.
- `GET /api/v1/me` — Requires `Bearer` token. Returns `{ user, roleCode, permissions }`.

### Users (`admin.users`)
- `GET /api/v1/users?page=1&pageSize=25&sort=-createdAt&q=&roleCode=&isActive=`
- `POST /api/v1/users` — Creates non-Owner user, generates sequential `userCode` (`JME{YY}{R}{LLL}{DDD}`), sets `mustChangePassword = true`. Rejects `roleCode: "OW"` with `403 FORBIDDEN`. If `password` is omitted, generates a temporary password and returns it once in `data.generatedPassword`.
- `GET /api/v1/users/:id`
- `PATCH /api/v1/users/:id` — Supports optimistic `version`. Blocks changing `userCode`, `idLetter`, promoting to `OW`, or changing an Owner's role (`403`).
- `POST /api/v1/users/:id/deactivate` — Rejects Owner deactivation (`403`).
- `POST /api/v1/users/:id/activate`
- `POST /api/v1/users/:id/reset-password` — Body optional `{ "password": "..." }`; forces `mustChangePassword = true`.

### Roles & Permissions (`admin.roles`)
- `GET /api/v1/roles`
- `GET /api/v1/roles/:id`
- `GET /api/v1/permissions`
- `PUT /api/v1/roles/:id/permissions` — Body: `{ "permissions": ["vendors.view", ...] }`. Replaces role permissions and clears role permission cache immediately.

### Activity Log (`admin.activity`)
- `GET /api/v1/activity?page=1&pageSize=25&userId=&entityType=&entityId=&action=&from=&to=&q=`

### Files (`documents.view` / `documents.financial`)
- `POST /api/v1/files` (`documents.view`) — Multipart field `file`, optional fields `ownerType`, `ownerId`, `kind`. Validates real file magic bytes (`jpg`, `png`, `pdf`, `xlsx`, `xls`, `csv`), max size (`MAX_UPLOAD_MB`), SHA-256 checksum, virus scan hook.
- `GET /api/v1/files/:id` (`documents.view`)
- `GET /api/v1/files/:id/url` (`documents.view`) — Returns short-lived signed URL (`/api/v1/files/download/:token`).
- `GET /api/v1/files/download/:token` — Public signed token download (`401` if tampered or expired).
- `DELETE /api/v1/files/:id` (`documents.financial`) — Soft deletes (`deletedAt`).

### Settings (`admin.settings`)
- `GET /api/v1/settings` — Returns `{ company, operations, versions }`.
- `PUT /api/v1/settings` — Updates `company` and/or `operations` (supports `versions: { company, operations }` for optimistic locking).

---

## 3. Milestone M1 — Master Data Endpoints

### Parties (`/api/v1/parties`)
Permission depends on `type`: `parties.vendors.*` for `VENDOR` and `TRANSPORTER`; `parties.customers.*` for `CUSTOMER`.
- `GET /api/v1/parties?type=VENDOR|CUSTOMER|TRANSPORTER&q=&isActive=&vendorTypeId=&state=&page=1&pageSize=25`
- `POST /api/v1/parties` — Creates a party with sequential code (`VND-0001`, `CUS-0001`, `TRN-0001`). Duplicate GSTIN returns `409 CONFLICT`; same `(name, mobile)` returns `409 DUPLICATE_SUSPECTED` unless `allowDuplicate: true`.
  - Example Request:
    ```json
    {
      "type": "VENDOR",
      "name": "Shree Ganesh Agro Mandi",
      "contactPerson": "Ramesh Agrawal",
      "mobile": "9822100001",
      "state": "Maharashtra",
      "pincode": "441614",
      "gstin": "27AABCS1101A1Z1",
      "pan": "AABCS1101A",
      "paymentTermsDays": 7,
      "openingBalance": 0
    }
    ```
  - Example Response (`201`): `{ "data": { "id": "uuid", "code": "VND-0001", "type": "VENDOR", "name": "Shree Ganesh Agro Mandi", "version": 1, "isActive": true } }`
- `GET /api/v1/parties/:id` & `GET /api/v1/parties/:id/summary` (returns profile, opening balance, bank accounts—masked as `XXXXXX1234` unless role has `parties.bank.view`—and vehicles).
- `PATCH /api/v1/parties/:id` (supports optimistic `version`, `type` immutable), `POST /api/v1/parties/:id/activate`, `POST /api/v1/parties/:id/deactivate`.

### Party Bank Accounts & Vehicles
- `GET / POST /api/v1/parties/:id/bank-accounts`, `PATCH /api/v1/parties/:id/bank-accounts/:bankId`, `POST .../make-primary`, `POST .../deactivate` (AES-256-GCM encrypted in DB; masked unless `parties.bank.view`).
- `GET / POST /api/v1/parties/:id/vehicles`, `PATCH /api/v1/parties/:id/vehicles/:vehicleId`, `POST .../deactivate` (`TRANSPORTER` only).

### Vendor Types, Categories, Products, Warehouses, Company Banks
- `GET / POST / PATCH /api/v1/vendor-types` (`parties.vendors.*`)
- `GET / POST / PATCH /api/v1/product-categories` (`products.view`, `products.edit`)
- `GET / POST /api/v1/products`, `GET / PATCH /api/v1/products/:id`, `POST /api/v1/products/:id/activate`, `POST /api/v1/products/:id/deactivate` (`products.*`)
- `GET / POST /api/v1/warehouses`, `PATCH /api/v1/warehouses/:id`, `POST .../make-default`, `POST .../activate`, `POST .../deactivate` (`warehouses.*`)
- `GET / POST /api/v1/company-bank-accounts`, `PATCH /api/v1/company-bank-accounts/:id`, `POST .../make-default`, `POST .../deactivate` (`banks.*`)

### Lookups (Active Records Only, Safe Dropdown Fields)
- `GET /api/v1/lookups/parties?type=&q=`
- `GET /api/v1/lookups/products?q=&categoryId=`
- `GET /api/v1/lookups/warehouses`
- `GET /api/v1/lookups/vendor-types`

### Bulk Party Import (`imports.parties` + party edit permission)
- `GET /api/v1/parties/import/template?type=VENDOR|CUSTOMER` — Downloads Excel template (`Template` + `Notes` sheets).
- `POST /api/v1/parties/import` — Multipart `file` (`.xlsx` / `.csv`; `.xls` rejected `422`) + `type`. Validates rows and flags duplicates (`VALID`, `ERROR`, `DUPLICATE`).
- `GET /api/v1/parties/import/:id`, `GET /api/v1/parties/import/:id/rows?status=`, `GET /api/v1/parties/import/:id/errors.csv` (formula-neutralized CSV).
- `POST /api/v1/parties/import/:id/commit` — Atomically creates parties for `VALID` rows (`409` on second commit).

---

## 4. Milestone M2 — Accounting Core

### Additional M2 Error Codes
| Code | HTTP Status | Meaning |
| --- | --- | --- |
| `PERIOD_LOCKED` | 422 | `entryDate` / `reversalDate` is on or before `lockDate`, or financial year is closed |
| `NO_FINANCIAL_YEAR` | 422 | No configured financial year covers the date |
| `POSTING_KEY_CONFLICT` | 409 | Duplicate `postingKey` submitted with differing lines, date, or voucher type |
| `UNBALANCED_ENTRY` | 422 | Entry has `< 2` lines or `SUM(debit) != SUM(credit)` |
| `ALREADY_POSTED` | 409 | Opening balances have already been posted |
| `OPENING_BALANCE_LOCKED` | 409 | Opening balance fields on parties/banks cannot be edited after opening balances are posted |
| `ALREADY_REVERSED` | 409 | Entry is already reversed or is itself a reversal entry |
| `ACCOUNT_NOT_POSTABLE` | 422 | Account is inactive, disallowed for manual posting, or invalid for Contra |
| `PARTY_REQUIRED` | 422 | Line hits a control account (`1100`/`2001`) without `partyId` |
| `PARTY_NOT_ALLOWED` | 422 | Line passes `partyId` on a non-control account |

### Chart of Accounts & Financial Periods
- `GET /api/v1/accounting/groups` (`accounting.accounts.view`) — List groups (`CUR_ASSET`, `BANK`, `CUR_LIAB`, `EQUITY`, `INCOME`, `DIR_EXP`, `IND_EXP`).
- `GET /api/v1/accounting/accounts?q=&groupId=&groupCode=&nature=&controlType=&isActive=&allowManualPosting=&page=1&pageSize=25` (`accounting.accounts.view`)
- `GET /api/v1/accounting/accounts/:id` (`accounting.accounts.view`) — Returns account metadata plus live `currentBalance: { amount, side, signed }`.
- `POST /api/v1/accounting/accounts` (`accounting.accounts.manage`) — Create custom ledger account. `Idempotency-Key` supported.
- `PATCH /api/v1/accounting/accounts/:id` (`accounting.accounts.manage`) — Edit `name`, `groupId`, `isActive`, `allowManualPosting` (`code` immutable once lines exist or for system accounts; bank ledger accounts cannot be deactivated while balance is non-zero).
- `GET /api/v1/accounting/financial-years` (`accounting.periods.view`)
- `POST /api/v1/accounting/financial-years` (`accounting.periods.manage`) — Supply `{ label, startDate, endDate }` or `{}` to auto-create the next sequential FY.
- `GET /api/v1/accounting/settings` (`accounting.periods.view`)
- `PUT /api/v1/accounting/settings/lock-date` (`accounting.periods.manage`) — Body: `{ "lockDate": "2026-04-30" }` or `{ "lockDate": null }`. Cannot exceed today's IST date.

### Manual Journal, Contra & Reversal
- `POST /api/v1/accounting/journal-entries` (`accounting.journal.create`; `accounting.journal.control` required if touching `1100`/`2001`)
  - Body example (`MANUAL_JOURNAL`):
    ```json
    {
      "voucherType": "MANUAL_JOURNAL",
      "entryDate": "2026-04-15",
      "narration": "Electricity bill accrual for April mill shift",
      "lines": [
        { "accountCode": "6001", "debit": "4250.00", "credit": "0.00", "narration": "MSEDCL invoice" },
        { "accountCode": "2200", "debit": "0.00", "credit": "4250.00", "narration": "Payable" }
      ]
    }
    ```
  - `CONTRA`: strictly 2 lines touching only Cash (`1001`) or Bank (`BANK` group) accounts; allocates `CV/26-27/0001` as `sourceNumber`.
- `GET /api/v1/accounting/journal-entries?from=&to=&voucherType=&sourceType=&sourceId=&accountId=&partyId=&minAmount=&maxAmount=&q=&page=1&pageSize=25` (`accounting.journal.view`)
- `GET /api/v1/accounting/journal-entries/:id` (`accounting.journal.view`)
- `POST /api/v1/accounting/journal-entries/:id/reverse` (`accounting.journal.reverse`) — Body: `{ "reversalDate": "2026-04-16", "reason": "Entered under wrong head" }`.

### Opening Balances (`accounting.openingbalances.post`)
- `POST /api/v1/accounting/opening-balances/preview` — Optional body: `{ "openingDate": "2026-04-01", "extraLines": [{ "accountCode": "1001", "debit": "15000.00", "credit": "0.00" }] }`. Returns planned entries, totals, any validation problems, and the residual in `3999 Opening Balance Equity`.
- `POST /api/v1/accounting/opening-balances/post` — Posts planned entries once (`409 ALREADY_POSTED` on repeat) and sets `openingBalancesPostedAt` (locking party/bank opening balance edits in M1).

### Accounting Reports (`accounting.reports.view`)
- `GET /api/v1/accounting/reports/ledger?accountId=&from=2026-04-01&to=2026-04-30&partyId=&page=1&pageSize=50`
  - Returns `openingBalance`, paged `lines` with SQL window `runningBalance` (`{ amount, side, signed }`), `periodTotals`, `closingBalance`, and full `meta` over the entire date range.
- `GET /api/v1/accounting/reports/party-statement?partyId=&from=2026-04-01&to=2026-04-30&page=1&pageSize=50`
  - Requires `accounting.reports.view` plus `vendors.view` / `customers.view`. Computes statement on `1100 Sundry Debtors` or `2001 Sundry Creditors`.
- `GET /api/v1/accounting/reports/trial-balance?asOn=2026-04-30` (or `?from=...&to=...`)
  - Grouped by `account_groups` with opening, period debit/credit, closing debit/credit, and `"difference": "0.00"`.

### Default Chart of Accounts
See `src/utils/defaultChartOfAccounts.js`:
- `1001` Cash in Hand, `1100` Sundry Debtors (`DEBTORS`), `1150` Advances to Vendors, `1200` Stock in Hand, `1300..1303` GST Input (CGST/SGST/IGST), `1500+` Company Bank Accounts (auto-created per `company_bank_accounts`), `2001` Sundry Creditors (`CREDITORS`), `2050` Advances from Customers, `2100..2103` GST Output (CGST/SGST/IGST), `2200` Other Payables, `3001` Capital Account, `3002` Retained Earnings, `3999` Opening Balance Equity, `4001` Sales, `4002` Sales Returns, `4100` Other Income, `4200` Round Off Gain, `5001` Purchase, `5002` Purchase Returns, `5100` Transportation, `5110` Loading and Unloading, `5120` Labour, `5130` Commission, `6001..6006` Indirect Expenses, `6100` Round Off Loss.

### SOW Posting Rules (`src/services/accounting/postingRules/`)
| Rule | Debit | Credit |
| --- | --- | --- |
| Purchase (`purchasePostingRule.js`) | `5001` Purchase, `5100/5110/5120/5130/6006` separate charges, `1301..1303` GST Input | `2001` Sundry Creditors (`partyId: vendorId`) |
| Purchase Return (`purchaseReturnPostingRule.js`) | `2001` Sundry Creditors (`partyId: vendorId`) | `5002` Purchase Returns, `1301..1303` GST Input reversed |
| Sales Invoice (`salesInvoicePostingRule.js`) | `1100` Sundry Debtors (`partyId: customerId`) | `4001` Sales, `2101..2103` GST Output, `4100` Freight/Loading billed |
| Sales Return (`salesReturnPostingRule.js`) | `4002` Sales Returns, `2101..2103` GST Output reversed | `1100` Sundry Debtors (`partyId: customerId`) |
| Customer Receipt (`customerReceiptPostingRule.js`) | Bank/Cash account | `1100` Sundry Debtors (allocated), `2050` Advances from Customers (unallocated) |
| Vendor Payment (`vendorPaymentPostingRule.js`) | `2001` Sundry Creditors (allocated), `1150` Advances to Vendors (unallocated) | Bank/Cash account |
| Expense (`expensePostingRule.js`) | Selected expense head + GST Input (`1301..1303`) | Bank/Cash (`isPaid: true`) or `2200` Other Payables (`isPaid: false`) |
| Credit / Debit Notes (`creditDebitNotePostingRule.js`) | Mirror of Sales Return / Purchase Return rules | Mirror |

*(Every rule rounds lines half-up to 2 decimal places and routes fractional paisa rounding diffs to `4200 Round Off Gain` / `6100 Round Off Loss`.)*

### How M3 & M6 Post (Developer Example)
Future transaction modules (**M3 Purchases, M6 Sales/Receipts/Payments/Expenses**) must **never** insert into `journal_entries` or `journal_lines` directly. Inside their own `prisma.$transaction(async (tx) => { ... })`:
```js
const { postEntry } = require('../services/accounting/postingService');
const { buildPurchasePostingLines } = require('../services/accounting/postingRules/purchasePostingRule');

// Inside purchase approval transaction:
const lines = buildPurchasePostingLines({
  vendorId: purchase.vendorId,
  goodsAmount: purchase.goodsAmount,
  transportCharges: purchase.transportCharges,
  cgstAmount: purchase.cgstAmount,
  sgstAmount: purchase.sgstAmount,
  netPayable: purchase.netPayable,
});

const journal = await postEntry(tx, {
  postingKey: `PURCHASE:${purchase.id}:APPROVED`,
  entryDate: purchase.voucherDate, // YYYY-MM-DD calendar date
  voucherType: 'PURCHASE',
  sourceType: 'PURCHASE',
  sourceId: purchase.id,
  sourceNumber: purchase.voucherNumber, // e.g. PUR/26-27/0001
  narration: `Purchase approved — ${purchase.voucherNumber}`,
  lines,
  postedBy: actorUserId,
});
```

### Questions for the Client's Accountant (Section 14)
1. Is the default Chart of Accounts acceptable, and which extra accounts are needed before go-live?
2. Do manual journals (`JV`) or contra vouchers (`CV`) need multi-level approval, and above what amount?
3. Should GST use separate CGST, SGST, and IGST ledgers (`1301..1303`, `2101..2103`) or a single consolidated GST ledger?
4. Round-off handling: should invoices round to the nearest rupee, and use split `4200 Round Off Gain` / `6100 Round Off Loss` vs one single `6100` Round Off account?
5. Are goods, freight, and loading charges billed to customers recorded under `4001 Sales` or separately under `4100 Other Income`?
6. Confirm periodic inventory accounting vs future perpetual stock-in-hand (`1200`) automation.
7. Provide the official opening date and signed-off list of opening balances (parties, bank, cash, stock, capital, fixed assets).

---

## M3 — Purchases, Purchase Returns & Generic Approvals

### Status State Machine

#### Purchases & Purchase Returns
```text
DRAFT ──(submit)──▶ PENDING_APPROVAL ──(final level approve)──▶ APPROVED ──(Owner cancel)──▶ CANCELLED (reverses GL)
  │                       │  │
  │(cancel)               │  └──(reject + comment)──▶ REJECTED (final; may clone -> new DRAFT)
  ▼                       │
CANCELLED                 └──(return + comment)──▶ RETURNED (editable; resubmit increments approval roundNo)
                                                      │
                                                      └──(cancel)──▶ CANCELLED
```
Any other transition returns `409 INVALID_STATE_TRANSITION`.

### Calculation Rules (`src/services/purchases/purchaseCalculator.js`)
- `KG`: `weightKg = quantity`; `QUINTAL`: `quantity * 100`; `TON`: `quantity * 1000`; `BAG`: `quantity * bagWeightKg`.
- `lineAmount = roundHalfUp(quantity * rate, 2)`
- `lineTax = roundHalfUp(lineAmount * taxRate / 100, 2)`
- `rawNet = subtotal + taxTotal + chargesAdd - chargesDeduct`
- `netPayable = roundHalfUp(rawNet, 0)` (nearest rupee when `purchase.roundNetPayableToRupee = true`); `roundOff = netPayable - rawNet`.

**Worked Example:**
- Line 1: `10.125 QUINTAL` @ `₹2345.55/qtl`, `5%` tax -> `weightKg = 1012.500`, `amount = 23748.69`, `taxAmount = 1187.43`.
- Line 2: `15 BAG` (`50.5 kg/bag`) @ `₹1200.33/bag`, `0%` tax -> `weightKg = 757.500`, `amount = 18004.95`.
- Charges: `LOADING ADD 125.45` + `COMMISSION ADD 50.10` (`chargesAdd = 175.55`), `OTHER DEDUCT 25.00` (`chargesDeduct = 25.00`).
- `rawNet = 41753.64 + 1187.43 + 175.55 - 25.00 = 43091.62` -> `netPayable = 43092.00`, `roundOff = +0.38`.

### M3 Endpoints (`/api/v1`)

| Method & Path | Permission | Purpose |
| --- | --- | --- |
| `POST /purchases/calculate` | `purchases.create` | Dry-run calculation (no save) |
| `GET /purchases/summary` | `purchases.view` | Counts & totals by status (`scope=mine` supported) |
| `POST /purchases` | `purchases.create` | Create `DRAFT` (`Idempotency-Key`, duplicate check) |
| `GET /purchases` | `purchases.view` | List purchases (filters: `from`, `to`, `vendorId`, `productId`, `status`, `paymentStatus`, `minAmount`, `maxAmount`, `createdById`, `q`, `scope=mine`) |
| `GET /purchases/:id` | `purchases.view` | Detail with lines, charges, attachments, approval timeline, journal entry, returns, payments summary |
| `PATCH /purchases/:id` | `purchases.update` / `purchases.edit` | Edit in `DRAFT` or `RETURNED` (`version` required) |
| `POST /purchases/:id/submit` | `purchases.submit` | Validate FY/lockDate/duplicates, assign `PUR/26-27/XXXX` on first submit, create approval request |
| `POST /purchases/:id/approve` | `purchases.approve` + level role | Act on pending approval step; final level posts purchase journal entry inside tx |
| `POST /purchases/:id/reject` | `purchases.approve` + level role | Reject with required `comment` |
| `POST /purchases/:id/return` | `purchases.approve` + level role | Return for changes with required `comment` |
| `POST /purchases/:id/cancel` | `purchases.update` (draft) / `purchases.cancel` (approved) | Cancel draft, or Owner cancel approved with GL reversal (`reason` required) |
| `POST /purchases/:id/clone` | `purchases.create` | Clone any purchase into new `DRAFT` |
| `POST /purchases/:id/attachments` | `purchases.update` / `purchases.edit` | Upload PDF/JPG/PNG bill attachment (magic-byte verified, max size from settings) |
| `DELETE /purchases/:id/attachments/:attId` | `purchases.update` / `purchases.edit` | Soft delete attachment (`DRAFT` or `RETURNED` only) |
| `GET /purchases/:id/attachments/:attId/download` | `purchases.view` | Signed download URL |
| `POST /purchase-returns` | `purchases.return.create` | Create `DRAFT` purchase return against `APPROVED` purchase |
| `GET /purchase-returns`, `GET /:id`, `PATCH /:id` | `purchases.return.view` / `.create` | List, inspect, or edit `DRAFT`/`RETURNED` purchase return |
| `POST /purchase-returns/:id/submit`, `/approve`, `/reject`, `/return`, `/cancel` | `.create` / `.approve` / `purchases.cancel` | Submit (`PRT/26-27/XXXX`), multi-level approve (posts `PURCHASE_RETURN` GL entry), or cancel |
| `GET /approvals/inbox`, `GET /approvals/inbox/count` | Approver perms | Pending actionable items & badge count for caller |
| `GET /approvals/history` | Approver perms | Caller's prior approval actions |
| `GET/POST /approvals/policies`, `PATCH/DELETE /:id` | `approvals.policy.manage` | Manage non-overlapping amount-range approval policies & levels |
| `GET /vendors/:id/purchase-history` *(and `/parties/:id/purchase-history`)* | `purchases.history.view` | Vendor-wise purchases, total kg, total amount, last date, avg rate per product |
| `GET /products/:id/purchase-history` | `purchases.history.view` | Product-wise purchases, by-vendor & by-month breakdown, rate trend |

### Error Codes (M3)
| Code | HTTP | Meaning |
| --- | --- | --- |
| `INVALID_STATE_TRANSITION` | 409 | Action disallowed in current status |
| `VERSION_CONFLICT` | 409 | Optimistic-lock `version` mismatch |
| `APPROVAL_ALREADY_ACTED` | 409 | Concurrent approver already acted on this step |
| `DUPLICATE_SUSPECTED` | 409 | Same vendor + billNumber or billDate/amount/products (`confirmDuplicate: true` overrides & logs) |
| `PURCHASE_HAS_PAYMENTS` | 409 | Cannot cancel approved purchase when `paidAmount > 0` |
| `PURCHASE_HAS_APPROVED_RETURNS` | 409 | Cannot cancel approved purchase while approved return exists |
| `MAKER_CHECKER_VIOLATION` | 403 | Creator/submitter cannot approve own document, or same user cannot approve multiple levels |
| `CALCULATION_MISMATCH` | 422 | Client-submitted totals differ from server calculation |
| `NO_APPROVAL_POLICY` | 422 | No active policy covers document amount |
| `RETURN_QTY_EXCEEDED` | 422 | Approved + pending + requested return qty exceeds original line quantity |
| `PERIOD_LOCKED` | 422 | Document date falls on/before `lockDate` or closed financial year |

### Domain Events Outbox (`domain_events` for M8)
Written inside the committing transaction:
- `PURCHASE_SUBMITTED`, `PURCHASE_APPROVAL_PENDING`, `PURCHASE_APPROVED`, `PURCHASE_REJECTED`, `PURCHASE_RETURNED_FOR_CHANGES`, `PURCHASE_CANCELLED`, `DUPLICATE_PURCHASE_SUSPECTED`
- `PURCHASE_RETURN_SUBMITTED`, `PURCHASE_RETURN_APPROVAL_PENDING`, `PURCHASE_RETURN_APPROVED`, `PURCHASE_RETURN_REJECTED`, `PURCHASE_RETURN_RETURNED_FOR_CHANGES`, `PURCHASE_RETURN_CANCELLED`

### Hooks Exposed for M4, M5 & M6
- **M4 (Excel Import):** `calculatePurchase` (`src/services/purchases/purchaseCalculator.js`) and `detectDuplicatePurchase` (`src/services/purchases/purchaseHelpers.js`)
- **M5 (Inventory):** `registerPurchaseCancelledHook(fn)` / `onPurchaseCancelled` (`src/services/purchases/purchaseService.js`)
- **M6 (Vendor Payments):** `applyPaymentToPurchase(tx, { purchaseId, amountDelta })` (`src/services/purchases/purchaseService.js`)

### Open Questions for the Client (Section 15)
1. Confirm approval levels and amount thresholds (seeded: `<= ₹50,000` PM; `₹50,000.01–₹5,00,000` PM -> AC; `> ₹5,00,000` PM -> AC -> OW).
2. Confirm that one purchase always represents one vendor and one or more products.
3. Confirm whether Arhatiya/Commission is added to or deducted from vendor payable (`purchase.commissionDirection`, currently `ADD`).
4. Confirm whether GST applies on any purchases and at which rates (optional per-line `taxRate`, default `0`).
5. Confirm terminology: "Returned" (sent back to creator for edits) vs "Purchase Return" (goods returned to vendor).
6. Confirm whether Purchase Executives (`PE`) should see only purchases they created.
7. Confirm whether net payable rounds to the nearest rupee (`purchase.roundNetPayableToRupee`, default `true`).
8. Confirm who may cancel an approved purchase (currently Owner-only via `purchases.cancel`).

---

## M4 — Excel Automation & Purchase Imports (`/api/v1/imports/purchases`)

| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /imports/purchases/limits` | `imports.purchases.view` | Upload limits, tolerances, `afterApprove` behavior & `xlsSupported` flag |
| `GET /imports/purchases/sample-template` | `imports.purchases.view` | Download standardized `.xlsx` import template with instructions |
| `POST /imports/purchases/upload` | `imports.purchases.upload` | Upload 1–20 `.xlsx`/`.csv` (or `.xls` when LibreOffice available); returns `202 Accepted` with batch (`IMP/26-27/XXXX`) & queued files |
| `GET /imports/purchases/batches`, `GET .../batches/:id` | `imports.purchases.view` | List/inspect batches (non-`view.all` callers scoped to own uploads) |
| `GET /imports/purchases/files/:id` | `imports.purchases.view` | File metadata, counts, progress & detected header info |
| `GET /imports/purchases/files/:id/preview` | `imports.purchases.review` | First 35 raw rows, detected columns, header-block values & templates |
| `POST /imports/purchases/files/:id/mapping` | `imports.purchases.review` | Apply manual column mapping (and optionally `saveAsTemplate`), queue reprocess |
| `POST /imports/purchases/files/:id/reprocess` | `imports.purchases.review` | Re-run staging with optional `groupingMode` (preserves `IMPORTED` groups) |
| `POST /imports/purchases/files/:id/cancel` | `imports.purchases.review` | Cancel queued/staged file and pending background job |
| `GET /imports/purchases/files/:id/groups` | `imports.purchases.view` | Paginated staged purchase groups (`VALID`, `WARNING`, `ERROR`, `SKIPPED`, `REJECTED`, `IMPORTED`) |
| `GET /imports/purchases/groups/:groupId` | `imports.purchases.view` | Detailed group view with lines, charges, issues & matched entities |
| `PATCH /imports/purchases/rows/:rowId` | `imports.purchases.review` | Edit staged `mappedData` (immutable `rawData` + append-only `purchase_import_row_edits` + group revalidation) |
| `POST /imports/purchases/rows/:rowId/match` | `imports.purchases.review` | Resolve vendor/product & optionally `remember: true` (propagates to matching unresolved rows in same file) |
| `POST /imports/purchases/groups/:groupId/skip`, `/unskip`, `/reject`, `/revalidate` | `imports.purchases.review` | Review lifecycle transitions & revalidation |
| `POST /imports/purchases/groups/:groupId/approve` | `imports.purchases.approve` | Atomically create M3 `Purchase` (`source='EXCEL_IMPORT'`) & submit per `import.afterApprove`; enforces `FOR UPDATE` + unique `purchaseId` |
| `POST /imports/purchases/files/:id/approve-bulk` | `imports.purchases.approve` | Approve eligible groups in separate per-group transactions; reports `imported`/`skipped`/`failed` |
| `GET /imports/purchases/files/:id/original` | `imports.purchases.download` | Signed URL for untouched original uploaded spreadsheet |
| `GET /imports/purchases/files/:id/error-report` | `imports.purchases.download` | Download formula-injection-safe `.xlsx` report of row/group issues |
| `GET/POST/PATCH/DELETE /imports/purchases/templates` | `.view` / `imports.templates.manage` | Manage saved per-vendor/sheet column mapping templates |
| `GET/POST/DELETE /imports/purchases/aliases/vendors` & `/aliases/products` | `.view` / `imports.aliases.manage` | Manage learned vendor & product raw-name aliases |
| `GET/POST/DELETE /imports/purchases/synonyms` | `.view` / `imports.templates.manage` | View built-in EN+Hinglish synonyms & manage custom synonyms (system rows protected) |

### Error Codes (M4)
| Code | HTTP | Meaning |
| --- | --- | --- |
| `DUPLICATE_FILE` | 409 | Uploaded file SHA-256 already exists (pass `confirmDuplicateFile=true` to override) |
| `XLS_UNSUPPORTED` | 422 | Legacy `.xls` cannot be converted when `soffice` is not installed on host |
| `MACRO_FILE_REJECTED` | 422 | `.xlsm`/`.xlsb` or OOXML package containing `vbaProject.bin` / executable entries |
| `ZIP_BOMB_DETECTED` | 422 | Uncompressed OOXML size or compression ratio exceeds security limits |

### Domain Events (M4)
`IMPORT_UPLOADED`, `IMPORT_PROCESSING_COMPLETED`, `IMPORT_PROCESSING_FAILED`, `IMPORT_NEEDS_MAPPING`, `IMPORT_DUPLICATE_DETECTED`, `IMPORT_APPROVED`.

---

## M5 — Pickup & Inventory Management (`/api/v1/pickups`, `/api/v1/stock`)

### Pickups (`/api/v1/pickups`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /pickups` | `pickups.create` | Schedule pickup against `APPROVED` purchase (`PKP/26-27/XXXX`); blocks over-allocation (`422 PICKUP_QTY_EXCEEDED`) and double-booked active vehicles (`409 VEHICLE_ALREADY_ON_ACTIVE_PICKUP`) |
| `GET /pickups`, `GET /pickups/:id` | `pickups.view` (`pickups.view.all` for all creators) | List/detail pickups with filters (`status`, `vendorId`, `warehouseId`, `pickupPerson`, `vehicleNumber`, `varianceOnly`, `overdueOnly`, date range), `statusHistory`, `attachments`, and `stockMovements` |
| `PATCH /pickups/:id` | `pickups.update` / `pickups.edit` | Edit `PENDING`/`PICKED_UP` pickup (lines editable only while `PENDING`), optimistic `version` check |
| `POST /pickups/:id/mark-picked-up` | `pickups.update` / `pickups.edit` | Transition `PENDING -> PICKED_UP` |
| `POST /pickups/:id/mark-in-transit` | `pickups.update` / `pickups.edit` | Transition `PICKED_UP -> IN_TRANSIT` |
| `POST /pickups/:id/status` | Role-gated per target status | Dispatches `PICKED_UP`, `IN_TRANSIT`, `DELIVERED` (`pickups.receive`), or `CANCELLED` (`pickups.cancel`) |
| `POST /pickups/:id/deliver` | `pickups.receive` | Transition `IN_TRANSIT -> DELIVERED`, record line actual weights, check weighbridge tolerance (`422 WEIGHBRIDGE_MISMATCH`), compute variance & `varianceFlag`, post `PICKUP_RECEIPT` stock movements atomically |
| `POST /pickups/:id/cancel` | `pickups.cancel` | Cancel active pickup (`PENDING`/`PICKED_UP`/`IN_TRANSIT`), releasing purchase line quantity and vehicle |
| `POST /pickups/:id/correct-receipt` | `pickups.receipt.correct` (Owner) | Correct a `DELIVERED` pickup's weights atomically using `PICKUP_RECEIPT` + `REVERSAL` movements (`409 INSUFFICIENT_STOCK_TO_REVERSE` if stock already consumed) |
| `POST /pickups/:id/attachments`, `DELETE /pickups/:id/attachments/:attId` | `pickups.update` / `pickups.receive` | Upload/soft-delete weighbridge slips & delivery challans (magic-byte verified PDF/JPG/PNG) |
| `GET /pickups/summary`, `/pickups/history/by-{person,vehicle,vendor,product}` | `pickups.history.view` | Aggregate pickup volume, variance totals & overdue counts |
| `GET /purchases/:id/receipt-summary` | `purchases.view` / `pickups.view` / `inventory.view` | Per purchase line ordered vs allocated vs delivered vs returned vs remaining-to-pick quantities |

### Stock & Inventory (`/api/v1/stock`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /stock` | `inventory.view` | Product-level stock overview across active godowns (KG, quintals, tons, bags, minStock, low-stock flags) |
| `GET /stock/by-warehouse` | `inventory.view` | Per-godown & per-product stock balance breakdown |
| `GET /stock/:productId` | `inventory.view` | Warehouse breakdown, thresholds, active alerts & recent movements for one product |
| `GET /stock/ledger` | `inventory.ledger.view` | Chronological stock ledger; includes SQL window-function `runningBalanceKg` when filtered by `warehouseId` & `productId` |
| `GET /stock/movements/summary` | `inventory.ledger.view` | Aggregated inward/outward weight totals grouped by `movementType` |
| `GET /stock/verify` | `inventory.ledger.view` / `inventory.view` | Reconciles `SUM(stock_movements.quantity_kg)` against `stock_balances` cache |
| `POST /stock/dispatches` | `inventory.dispatch` | Immediate outward dispatch (`DSP/26-27/XXXX`) |
| `POST /stock/transfers` | `inventory.transfer` | Atomic paired `TRANSFER_OUT` + `TRANSFER_IN` (`TRF/26-27/XXXX`) |
| `POST /stock/opening-stock` | `inventory.openingstock.post` | Post `OPENING` stock balance (`OPS/26-27/XXXX`), guarded against duplicate active opening per `(warehouseId, productId)` (`409 ALREADY_POSTED`) |
| `POST /stock/adjustments`, `/adjustments/:id/{submit,approve,reject,return}` | `inventory.adjustment.create` / `.approve` | Stock adjustment workflow (`ADJ/26-27/XXXX`) routed through M3 approval policies (`<= 100` kg PM; `> 100` kg PM -> OW) |
| `GET /stock/documents`, `GET /stock/documents/:id` | `inventory.view` | List/inspect stock documents with lines, movements & approval history |
| `POST /stock/documents/:id/reverse` | `inventory.document.reverse` | Reverse any `POSTED` stock document by appending `REVERSAL` movements |
| `GET /stock/thresholds`, `PUT /stock/thresholds` | `inventory.view` / `inventory.thresholds.manage` | View & upsert per-warehouse or global minimum stock thresholds (re-evaluates alerts synchronously) |
| `GET /stock/alerts`, `POST /stock/alerts/check`, `POST /stock/alerts/:id/acknowledge` | `inventory.view` / `inventory.thresholds.manage` | List/acknowledge low-stock alerts & trigger manual sweep |
| `GET /stock/settings`, `PUT /stock/settings` | `inventory.settings.manage` | View/update `inventory` & `pickups` settings (`allowNegativeStock` restricted to Owner `OW`) |

### Error Codes (M5)
| Code | HTTP | Meaning |
| --- | --- | --- |
| `PURCHASE_NOT_APPROVED` | 409 | Pickup creation attempted on non-`APPROVED` purchase |
| `ALREADY_DELIVERED` | 409 | Double-delivery, cancel, or edit attempted on `DELIVERED` pickup |
| `VEHICLE_ALREADY_ON_ACTIVE_PICKUP` | 409 | Vehicle is currently assigned to a `PENDING`, `PICKED_UP`, or `IN_TRANSIT` pickup |
| `WAREHOUSE_HAS_STOCK` | 409 | Deactivation blocked because warehouse holds positive stock balance |
| `INSUFFICIENT_STOCK_TO_REVERSE` | 409 | Receipt correction, document reversal, or purchase cancellation blocked because stock was consumed |
| `PICKUP_QTY_EXCEEDED` | 422 | Pickup line ordered quantity exceeds remaining unpicked purchase line quantity |
| `WEIGHBRIDGE_MISMATCH` | 422 | Weighbridge net (`gross - tare`) differs from line actual sum beyond tolerance |
| `INSUFFICIENT_STOCK` | 422 | Outward stock movement would drop balance below zero when `allowNegativeStock` is `false` |

### Domain Events (M5)
`PICKUP_CREATED`, `PICKUP_STATUS_CHANGED`, `PICKUP_DELIVERED`, `PICKUP_VARIANCE_FLAGGED`, `PICKUP_CANCELLED`, `PICKUP_RECEIPT_CORRECTED`, `PICKUP_OVERDUE`, `STOCK_LOW_ALERT_TRIGGERED`, `STOCK_LOW_ALERT_RESOLVED`, `STOCK_ADJUSTMENT_SUBMITTED`, `STOCK_ADJUSTMENT_APPROVAL_PENDING`, `STOCK_ADJUSTMENT_APPROVED`, `STOCK_ADJUSTMENT_REJECTED`, `STOCK_ADJUSTMENT_RETURNED_FOR_CHANGES`, `STOCK_DOCUMENT_REVERSED`.

---

## M6 — Sales & Money: Part A (`/api/v1/sales-invoices`, `/api/v1/receipts`, `/api/v1/finance`, `/api/v1/public`)

### Sales Invoices (`/api/v1/sales-invoices`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /sales-invoices/calculate` | `sales.invoice.create` / `sales.create` | Pure dry-run GST + round-off calculator with M1 product HSN/GST lookup and `clientTotals` mismatch check |
| `POST /sales-invoices` | `sales.invoice.create` / `sales.create` | Create `DRAFT` sales invoice (`INV` on submit); supports `Idempotency-Key` & `confirmDuplicate` |
| `GET /sales-invoices`, `GET /sales-invoices/:id` | `sales.invoice.view` / `.view.all` / `sales.view` | List/detail invoices with lines, GST breakup, allocations, attachments, stock dispatch, and journal entry |
| `PATCH /sales-invoices/:id` | `sales.invoice.update` / `sales.edit` | Edit `DRAFT`/`RETURNED` invoice with optimistic `version` check |
| `POST /sales-invoices/:id/submit` | `sales.invoice.submit` / `.create` | Assign `INV/26-27/XXXX`, run stock & credit limit checks, trigger M3 approval / `autoApprove` (`<= 1,00,000` when policy enabled) |
| `POST /sales-invoices/:id/approve` | `sales.invoice.approve` | Advance/complete approval; enforces `overrideCreditLimit` + `overrideReason` (`ADMIN` override) when credit exceeded; dispatches stock (M5) & posts GST entry (M2) |
| `POST /sales-invoices/:id/reject`, `/return` | `sales.invoice.approve` | Reject or return `PENDING_APPROVAL` invoice with required `comment` |
| `POST /sales-invoices/:id/cancel` | `sales.invoice.cancel` / `sales.cancel` / `.update` | Cancel draft/pending or Owner-cancel `APPROVED` invoice (blocks if receipts/returns exist); reverses stock & M2 JE |
| `POST /sales-invoices/:id/clone` | `sales.invoice.create` / `sales.create` | Duplicate lines/header into a new `DRAFT` invoice |
| `GET /sales-invoices/:id/pdf` | `sales.invoice.view` / `.view.all` / `sales.view` | Generate `A4` or `A5` PDF (`DRAFT` watermark if unapproved; frozen snapshot cached on approval) |
| `POST /sales-invoices/:id/share`, `DELETE /sales-invoices/:id/share/:linkId` | `sales.invoice.share` / `.view.all` | Create/revoke tokenised customer share link (`expiresInDays`, optional `maxDownloads`) |
| `GET /sales-invoices/:id/payments`, `POST /sales-invoices/:id/payments` | `.view` / `receipts.create` | List settlements against invoice or record a receipt directly for the invoice |
| `POST/DELETE/GET /sales-invoices/:id/attachments/...` | `sales.invoice.*` / `documents.view` | Upload, soft-delete (draft/pending only), URL, inline sandboxed `preview`, or `download` (`PDF`/`JPG`/`PNG`) |

### Public Share (`/api/v1/public`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /public/invoices/:token` | Public (`publicShareLimiter`) | Validate active unrevoked/unexpired share token, increment download counter, and stream invoice PDF |

### Customer Receipts (`/api/v1/receipts`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /receipts` | `receipts.create` | Create customer receipt (`RCT/26-27/XXXX` on submit); optional `submit: true` and invoice `allocations[]` |
| `GET /receipts`, `GET /receipts/:id` | `receipts.view` / `receipts.view.all` | Filter by `customerId`, `paymentMode`, `status`, `reconciliationStatus`, `utr`, `rrn`, `transactionId`, date range |
| `PATCH /receipts/:id` | `receipts.update` / `receipts.edit` | Update `DRAFT` receipt with optimistic `version` check |
| `POST /receipts/:id/submit`, `/approve`, `/reject` | `receipts.submit` / `receipts.approve` | Submit (supports `autoApprove <= 50,000` -> `AUTO_APPROVED`), approve, or reject; posts `customerReceiptPostingRule` on approval |
| `POST /receipts/:id/cancel` | `receipts.cancel` | Cancel receipt (blocked with `409 RECEIPT_RECONCILED` once reconciled); reverses settlements & M2 JE |
| `POST /receipts/:id/allocate`, `/deallocate` | `receipts.allocate` | Allocate unallocated receipt balance to customer `APPROVED` invoices or reverse a settlement row with reason |
| `POST/DELETE/GET /receipts/:id/attachments/...` | `receipts.attachments.*` / `.screenshots` | Manage multiple payment screenshots/receipts; upload permitted after approval, delete blocked once approved |

### Finance Rules, Company Profile & Customer Outstanding
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET/PATCH /finance/payment-mode-rules` | `.view` / `finance.settings.manage` | Inspect or update per-mode `OPTIONAL`/`RECOMMENDED`/`REQUIRED` rules for `transactionId`, `rrn`, `utr`, `instrumentNumber` |
| `GET/PATCH /finance/company-profile` | `.view` / `finance.settings.manage` / `admin.settings` | View or update company GSTIN, PAN, state/stateCode, address, GST scheme, T&C, signature & default bank for invoice PDFs |
| `GET /customers/:id/outstanding` | `outstanding.view` / `customers.view` / `receipts.view` | Single customer balance summary, open/overdue invoice breakdown, and unallocated credits |
| `GET /customers/:id/payment-history` | `outstanding.view` / `receipts.view` | Paginated receipt & allocation history for a customer |
| `GET /reports/customer-outstanding` | `outstanding.view` / `reports.finance` / `reports.sales` | Customer-wise outstanding & 0–30 / 31–60 / 61–90 / 90+ day ageing buckets |

### Error Codes (M6 Part A)
| Code | HTTP | Meaning |
| --- | --- | --- |
| `CREDIT_LIMIT_EXCEEDED` | 422 | Customer net exposure + invoice exceeds credit limit and `overrideCreditLimit` was not supplied |
| `DUPLICATE_PAYMENT_REFERENCE` | 409 | Active/posted receipt matches UTR, RRN, or `(transactionId, amount, date)` (pass `confirmDuplicate: true` to confirm) |
| `INVOICE_HAS_RECEIPTS` | 409 | Approved invoice cannot be cancelled while non-reversed settlements exist |
| `RECEIPT_RECONCILED` | 409 | Reconciled receipt cannot be cancelled or altered |
| `ALLOCATION_EXCEEDS_BALANCE` | 422 | Requested allocation exceeds receipt unallocated amount or invoice balance due |
| `PARTY_MISMATCH` | 422 | Allocation target invoice belongs to a different customer |
| `SHARE_LINK_EXPIRED` / `_REVOKED` / `_LIMIT_REACHED` | 410 | Public share token expired, manually revoked, or reached `maxDownloads` |

---

## M6 — Sales & Money: Part B (`/api/v1/payments`, `/api/v1/expenses`, `/api/v1/notes`, `/api/v1/sales-returns`)

### Vendor Payments & Customer Refunds (`/api/v1/payments` & `/api/v1/purchases/:id/payments`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /payments` | `payments.create` (+ `payments.refund.create` when `payeeType=CUSTOMER`) | Create vendor payment or customer excess-credit refund (`PAY/26-27/XXXX` on submit); checks duplicate UTR/RRN & negative cash / bank overdraft |
| `GET /payments`, `GET /payments/:id` | `payments.view` | List/detail with filters (`payeeType`, `vendorId`, `customerId`, `paymentMode`, `status`, `reconciliationStatus`, `utr`, `rrn`), allocations & attachments |
| `PATCH /payments/:id` | `payments.edit` | Update `DRAFT` payment with optimistic `version` check (`409 PAYMENT_RECONCILED` if reconciled) |
| `POST /payments/:id/submit`, `/approve`, `/reject` | `payments.create` / `.approve` | Submit (`autoApprove <= 25,000` -> `AUTO_APPROVED`; `> 25,000` Owner), approve, or reject; posts JE & updates purchase `paidAmount` |
| `POST /payments/:id/cancel` | `payments.cancel` | Cancel payment (`409 PAYMENT_RECONCILED` if reconciled); reverses settlements -> restores purchase `paidAmount` + reverses M2 JE |
| `POST /payments/:id/allocate`, `/deallocate` | `payments.create` / `.edit` | Allocate unallocated vendor payment balance to approved purchases or reverse a settlement row |
| `GET /purchases/:id/payments`, `POST /purchases/:id/payments` | `.view` / `payments.create` | List settlements against a purchase or record & auto-allocate a payment directly for the purchase |
| `POST/DELETE/GET /payments/:id/attachments/...` | `payments.attachments.*` / `.view` | Upload (allowed after approval), soft-delete (pre-approval only), signed URLs, inline sandboxed `preview` & `download` |

### Expense Categories & Operating Expenses (`/api/v1/expense-categories`, `/api/v1/expenses`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET/POST/PATCH /expense-categories` (`/expenses/categories`) | `expenses.view` / `finance.settings.manage` | List 9 SOW categories + custom categories, create category (auto-creates `6xxx` GL account if `accountId` omitted), or update/deactivate |
| `POST /expenses` | `expenses.create` | Record operating expense (optional input GST breakup & cash/bank sufficiency check) |
| `GET /expenses`, `GET /expenses/:id` | `expenses.view` | Filter by `categoryId`, `paymentMode`, `status`, date range & search |
| `POST /expenses/:id/submit`, `/approve`, `/reject`, `/cancel` | `expenses.create` / `.approve` / `.cancel` | Auto-approve `<= 10,000`, Owner `> 10,000`, posts `expensePostingRule`, cancel reverses JE |
| `POST/DELETE/GET /expenses/:id/attachments/...` | `expenses.attachments.*` / `.view` | Bill/voucher proof attachments (`JPG`/`JPEG`/`PNG`/`PDF`) |

### Credit & Debit Notes (`/api/v1/notes` & `/api/v1/purchases/:id/weight-difference`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /purchases/:id/weight-difference` | `notes.create` / `purchases.view` | Compute ordered vs delivered weight shortage across M5 pickups and return prefilled `PURCHASE_DEBIT` note payload |
| `POST /notes`, `GET /notes`, `GET /notes/:id` | `notes.create` / `.view` | Create & inspect `SALES_CREDIT` (`CRN`), `SALES_DEBIT` (`DBN`), `PURCHASE_DEBIT` (`DBN`), and `PURCHASE_CREDIT` (`CRN`) with GST breakup |
| `POST /notes/:id/submit`, `/approve`, `/reject`, `/allocate`, `/cancel` | `notes.*` | Submit (`<= 50,000` AC, `> 50,000` AC -> OW), auto-settles linked invoice/purchase, `409 NOTE_HAS_SETTLEMENTS` on cancel if settled |

### Sales Returns (`/api/v1/sales-returns`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /sales-returns`, `GET /sales-returns`, `GET /sales-returns/:id` | `sales.return.create` / `.view` | Linked to `APPROVED` sales invoice; enforces cumulative returned weight `<=` billed weight (`422 RETURN_EXCEEDS_INVOICE`) |
| `POST /sales-returns/:id/submit`, `/approve`, `/reject`, `/cancel` | `sales.return.*` | Assigns `SRT/26-27/XXXX`; approval posts M5 inward `SALES_RETURN` stock + M2 JE + auto-settles invoice; cancel blocks if stock consumed or settled |

### Vendor Outstanding, Expense Reports & Overdue Sweep
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /vendors/:id/outstanding`, `/vendors/:id/payment-history` | `outstanding.view` / `payments.view` / `vendors.view` | Vendor control balance (`2001`), open/overdue purchases (less returns/payments), unallocated payments/debit notes, and payment history |
| `GET /reports/vendor-outstanding` | `outstanding.view` / `reports.finance` / `reports.purchase` | Vendor-wise payable ageing (`0–30`, `31–60`, `61–90`, `90+` days) & summary totals |
| `GET /reports/expenses/by-category` | `expenses.view` / `reports.finance` | Aggregated approved expenses grouped by category & month |
| `POST /finance/overdue-check` | `finance.settings.manage` / `admin.settings` | Manual trigger for daily M4 `FINANCE_OVERDUE_CHECK` job (`CUSTOMER_PAYMENT_OVERDUE`, `VENDOR_PAYMENT_DUE`) |

### Error Codes (M6 Part B)
| Code | HTTP | Meaning |
| --- | --- | --- |
| `PAYMENT_RECONCILED` | 409 | Reconciled payment or expense cannot be edited, allocated, deallocated, or cancelled |
| `NOTE_HAS_SETTLEMENTS` / `SALES_RETURN_HAS_SETTLEMENTS` | 409 | Approved credit/debit note or sales return cannot be cancelled while active settlements exist |
| `REFUND_EXCEEDS_CREDIT` | 422 | Customer refund exceeds net credit balance on `1100 Sundry Debtors` (minus pending refunds) |
| `NEGATIVE_CASH_BLOCKED` | 422 | Cash payment/expense would push `1001 Cash In Hand` below zero when `finance.blockNegativeCash` is `true` |
| `RETURN_EXCEEDS_INVOICE` | 422 | Returned weight across returns exceeds original billed invoice line weight |

### Domain Events (M6)
`SALES_INVOICE_APPROVED`, `SALES_INVOICE_CANCELLED`, `SALES_RETURN_APPROVED`, `RECEIPT_APPROVED`, `RECEIPT_CANCELLED`, `PAYMENT_APPROVED`, `PAYMENT_CANCELLED`, `EXPENSE_APPROVED`, `NOTE_APPROVED`, `DUPLICATE_PAYMENT_REFERENCE`, `CUSTOMER_PAYMENT_OVERDUE`, `VENDOR_PAYMENT_DUE`.


---

## M7 Part A — Books, Stock Valuation, Financial Statements, GST Registers & Year-End Closing

### Books & Account Statements (`/api/v1/books`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /books/day-book` | `books.view` | Full chronological journal register over `[from, to]`, supporting multi-type `voucherType` (CSV), `accountId`, `partyId`, `q`, `includeClosing`, and full-range debit/credit totals |
| `GET /books/cash-book` | `books.view` | `1001 Cash in Hand` daily ledger with opening/closing balances, counter-accounts, and `negativeBalanceDates` / `NEGATIVE_CASH_BALANCE` warnings |
| `GET /books/bank-book` | `books.view` | Single-bank (`bankAccountId` or `accountId`) or consolidated bank book with masked `****1234` account numbers and M6 receipt/payment/expense `reconciliationStatus` |
| `GET /books/general-ledger` | `books.view` | SQL-aggregated account summary (`openingBalance`, `periodDebit`, `periodCredit`, `closingBalance`, `transactionCount`, `lastActivityDate`) with `groupId`, `nature`, `q`, `hideZero`, `includeClosing` |
| `GET /books/accounts/:id/statement` | `books.view` | Detailed statement for any GL account with running balance, counter-accounts, and `openItems` ageing on control accounts (`1100` / `2001`) |

### Stock Valuation (`/api/v1/stock-valuation`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /stock-valuation/suggest?asOn=YYYY-MM-DD` | `stock.valuation.view` | Suggests closing stock quantities from `stock_movements` paired with weighted-average approved purchase cost/kg; flags items lacking approved purchases with `rateSource: "NO_RATE"` |
| `POST /stock-valuation` | `stock.valuation.manage` | Records an append-only finalized stock valuation snapshot (`WEIGHTED_AVERAGE` or `MANUAL`), emitting `STOCK_VALUATION_RECORDED` |
| `GET /stock-valuation`, `GET /stock-valuation/:id` | `stock.valuation.view` | Paginated list and line-level detail of historical stock valuations |

### Financial Statements & Extended Trial Balance (`/api/v1/reports`, `/api/v1/accounting/reports`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /accounting/reports/trial-balance` | `accounting.reports.view` | Extended with `includeClosing` (`false` default), `hideZero`, and `OPENING_BALANCE_UNADJUSTED` warning when `3999` is non-zero |
| `GET /reports/profit-and-loss` | `financials.view` | Trading & P&L statement (Opening Stock, Net Purchases, Direct Expenses, Closing Stock Valuation or `1200` fallback with `STOCK_NOT_VALUED`, Gross/Net Profit, optional `compareFrom`/`compareTo`) |
| `GET /reports/profit-and-loss/drill-down` | `financials.view` | Account-level ledger drill-down (`accountId`, `from`, `to`, `includeClosing`) |
| `GET /reports/balance-sheet` | `financials.view` | Balance Sheet at `asOn` (optional `compareAsOn`) enforcing `Assets = Liabilities + Equity + Profit` (`difference: "0.00"`), classifying customer/vendor advances per `books.showAdvancesSeparately` |

### GST Registers & Summaries (`/api/v1/gst`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /gst/sales-register` | `gst.view` | Outward GST register (Sales Invoices - Sales Returns + Sales Debit/Credit Notes), B2B/B2C breakdown, and ledger tie-out against `2101`/`2102`/`2103` |
| `GET /gst/purchase-register` | `gst.view` | Inward ITC register (Purchases - Purchase Returns + GST Expenses + Purchase Notes) with state-split matching `purchaseHelpers.splitTaxForVendorState` and ledger tie-out against `1301`/`1302`/`1303` |
| `GET /gst/hsn-summary` | `gst.view` | Outward & inward HSN-wise quantity, weight (kg), taxable value, and GST breakdown |
| `GET /gst/summary` | `gst.view` | Monthly or date-range GSTR-1 vs GSTR-3B net tax payable / ITC carried forward and full GST ledger tie-out |

### Financial Year Closing & Reopen (`/api/v1/financial-years`)
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /financial-years/:id/close` | `year.close` | Verifies 5 preconditions (`PREVIOUS_YEAR_NOT_CLOSED`, `LOCK_DATE_BEFORE_YEAR_END`, `TRIAL_BALANCE_NOT_ZERO`, `STOCK_NOT_VALUED`, `PENDING_DOCUMENTS_IN_YEAR`), posts single `CLOSING` entry transferring Income/Expense & `1200` stock delta to `3002 Retained Earnings`, marks FY closed |
| `POST /financial-years/:id/reopen` | `year.reopen` | Owner-only reopen (blocked if later FY is closed: `409 LATER_YEAR_CLOSED`); reverses `CLOSING` entry and marks FY open |


---

## M7 Part B — Bank Statements, Matching Engine & Bank Reconciliation (`/api/v1/bank`)

### Statements, Parsing & Templates
| Endpoint | Permission | Description |
| --- | --- | --- |
| `POST /bank/statements` | `bank.statements.upload` | Upload `.xlsx`, `.xls`, `.csv`, or digital `.pdf` (when `bank.pdfEnabled = true`, optional `pdfPassword` in-memory only) -> allocates `BST/26-27/XXXX`, rejects duplicate SHA-256 (`409 DUPLICATE_FILE`), enqueues `PARSE_BANK_STATEMENT` |
| `GET /bank/statements`, `GET /bank/statements/:id` | `bank.statements.view` | List & view uploaded statements with masked bank account details, period bounds, opening/closing balance, and `BALANCE_BREAK` / `STATEMENT_GAP` checks |
| `GET /bank/statements/:id/rows` | `bank.statements.view` | Filter parsed rows (`matchStatus`, `direction`, `q`) with `extractedRefs`, duplicate flags, party/charge suggestions, and immutable `rawData` |
| `POST /bank/statements/:id/reprocess` | `bank.statements.upload` | Re-parse a `NEEDS_MAPPING` / password-locked PDF statement using `templateId`, manual `columnMapping`, `saveTemplateName`, or `pdfPassword` |
| `POST /bank/statements/:id/commit`, `POST /bank/statements/:id/discard` | `bank.statements.commit` / `.discard` | Commit finished statement or discard unapproved statement (blocked with `409 ALREADY_MATCHED` if approved matches exist) |
| `GET/POST/DELETE /bank/templates`, `GET/POST /bank/party-aliases` | `bank.templates.manage` / `bank.statements.view` | Reusable bank header templates and learned narration keywords mapped to Parties |

### Row Review, Matching & Voucher Creation
| Endpoint | Permission | Description |
| --- | --- | --- |
| `PATCH /bank/rows/:id`, `POST /bank/rows/:id/ignore` | `bank.rows.edit` / `.ignore` | Edit narration/reference/dates (writes append-only `bank_statement_row_edits`, leaves `raw_data` untouched) or ignore non-reconcilable rows |
| `POST /bank/rows/:id/create-voucher` | `bank.voucher.create` | Create prefilled draft `RECEIPT`, `PAYMENT`, `EXPENSE`, `CONTRA`, or `MANUAL_JOURNAL` directly from an unmatched bank row |
| `POST /bank/statements/:id/match`, `GET /bank/statements/:id/matches` | `bank.match.approve` / `.view` | Run Rules 1–4 (`AUTO_EXACT` UTR/RRN `100%`, Party/Alias+Date `90%`, Unique Amount+Date `80%`, `BULK` subset-sum `75%`) + party/bank-charge/interest suggestions |
| `POST /bank/matches/manual` | `bank.match.manual` | Manually match 1..N bank rows to 1..N book entries (`422 MATCH_AMOUNT_MISMATCH` if net amounts differ) |
| `POST /bank/matches/:id/approve`, `POST /bank/matches/:id/reject` | `bank.match.approve` | Approve/reject match (enforces `segregationOfDuties`, sets M6 receipt/payment/expense `reconciliationStatus = 'RECONCILED'`) |
| `POST /bank/matches/:id/unmatch` | `bank.unmatch` | Unmatch an approved match (mandatory `reason`), resetting M6 vouchers to `NOT_RECONCILED` |

### Bank Reconciliation Report & Unreconciled Queues
| Endpoint | Permission | Description |
| --- | --- | --- |
| `GET /bank/reconciliation?bankAccountId=...&asOn=YYYY-MM-DD` | `bank.reports.view` | Full BRS tying `bookBalance` to `statementBalance` (`difference: "0.00"`), with `unpresentedDeposits`, `unpresentedPayments`, `bankCreditsNotInBooks`, `bankDebitsNotInBooks`, and `0-3`/`4-7`/`8-30`/`30+` day ageing |
| `GET /bank/reconciliation/summary` | `bank.reports.view` | Cross-account reconciliation snapshot across all active company bank accounts |
| `GET /bank/reconciliation/book-items`, `GET /bank/reconciliation/bank-items` | `bank.reports.view` | Filterable unreconciled queues on both book and bank sides |
| `POST /bank/reconciliation/aging-check` | `bank.reports.view` | Trigger `BANK_UNMATCHED_AGING` event check for rows older than `bank.unmatchedAlertDays` |

### New Error Codes & Domain Events (M7 Part B)
- **Errors**: `ALREADY_MATCHED` (409), `BALANCE_BREAK` (422), `STATEMENT_GAP` (422), `PDF_SCANNED_UNSUPPORTED` (422), `PDF_PASSWORD_REQUIRED` (422), `MATCH_AMOUNT_MISMATCH` (422).
- **Domain Events**: `BANK_STATEMENT_UPLOADED`, `BANK_STATEMENT_PARSED`, `BANK_STATEMENT_NEEDS_MAPPING`, `BANK_STATEMENT_FAILED`, `BANK_MATCH_SUGGESTIONS_READY`, `BANK_MATCH_APPROVED`, `BANK_MATCH_UNMATCHED`, `BANK_UNMATCHED_AGING_ALERT`.
