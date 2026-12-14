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
