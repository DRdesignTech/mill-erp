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
