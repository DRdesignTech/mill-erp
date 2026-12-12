# Mill ERP API Handoff Guide (Frontend Integration — Milestone M0)

- **Base URL**: `http://localhost:5000/api/v1` (or `VITE_API_BASE_URL`)
- **Interactive Swagger UI**: `http://localhost:5000/docs` (`http://localhost:5000/docs.json`)
- **Frontend Target Client**: `http://localhost:5173` (configured in `CLIENT_ORIGIN` CORS allow-list with `credentials: true`)

---

## 1. Core Frontend Integration Rules

### Headers & Cookies
1. Send `Authorization: Bearer <accessToken>` on all protected requests.
2. Always enable credentials (`credentials: 'include'` in `fetch`, or `withCredentials: true` in Axios) on auth calls (`/auth/login`, `/auth/refresh`, `/auth/logout`) so the browser sends/stores the `httpOnly` refresh cookie (`mill_erp_refresh`, path `/api/v1/auth`).
3. Include `Idempotency-Key: <uuid>` on critical `POST` actions (currently `POST /users`) to safely prevent duplicate creation on double-submit/retry.

### Standard Envelopes
- **Success**:
  ```json
  {
    "data": {},
    "meta": { "page": 1, "pageSize": 25, "total": 120 }
  }
  ```
  *(Note: `meta` is only returned on paginated list routes.)*
- **Error**:
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Validation failed",
      "fields": [{ "field": "email", "message": "Valid email is required" }],
      "requestId": "uuid"
    }
  }
  ```
- **Error Codes**: `UNAUTHENTICATED` (`401`), `FORBIDDEN` (`403`), `NOT_FOUND` (`404`), `CONFLICT` (`409`), `PAYLOAD_TOO_LARGE` (`413`), `VALIDATION_ERROR` (`422`), `RATE_LIMITED` (`429`), `INTERNAL` (`500`).

### Token Refresh & Session Flow
- On `401 UNAUTHENTICATED` from any protected route (except `/auth/login` and `/auth/refresh`):
  1. Call `POST /api/v1/auth/refresh` (with `credentials: 'include'`).
  2. Store the returned `data.accessToken` and retry the failed request once.
  3. If refresh also returns `401`, clear auth state in `authSlice.js` and redirect to `/session-expired` (`SessionExpiredPage.jsx`).

### Alignment Notes vs Current Frontend Dummy Code
When wiring `frontend/src/services/apiClient.js`, `authService.js`, and `adminService.js`:
1. **Login field**: Backend expects `{ "identifier": "<email OR userCode>", "password": "..." }` (front-end `authService.js` currently uses `{ email, password }`).
2. **Active flag**: Backend returns boolean `isActive` (`true` / `false`) on user records instead of string `'Active'` / `'Inactive'`.
3. **Role updates**: `PUT /roles/:id/permissions` uses the role's **UUID** (`role.id`), fetched from `GET /roles` (not `roleCode`).
4. **Permissions list**: `GET /me` returns `{ user, roleCode, permissions }` matching the exact 67 permission keys defined in `frontend/src/utils/permissions.js`.
5. **Immutable user ID**: Every user carries an immutable `userCode` (e.g., `JME26OAAA000`) to display in user tables, topbar profile menu, and activity logs.

---

## 2. Endpoint-to-Frontend Mapping Summary

| # | Method & Endpoint | Permission | Used In (Frontend Route / File / Component) |
| --- | --- | --- | --- |
| 1 | `GET /health` | Public | App startup / connectivity check (`apiClient.js`) |
| 2 | `GET /health/ready` | Public | Server & PostgreSQL readiness check / status diagnostics |
| 3 | `POST /auth/login` | Public | `/login` (`LoginPage.jsx`, `authService.js`, `authSlice.js`) |
| 4 | `POST /auth/refresh` | Public (Cookie) | Global API interceptor (`apiClient.js`, `authSlice.js`) |
| 5 | `POST /auth/logout` | Public (Cookie) | Topbar Logout button (`Topbar.jsx`, `authSlice.js`) |
| 6 | `POST /auth/forgot-password` | Public | `/forgot-password` (`ForgotPasswordPage.jsx`, `authService.js`) |
| 6b | `POST /auth/verify-reset-otp` | Public | OTP verification step before `/reset-password` |
| 7 | `POST /auth/reset-password` | Public | `/reset-password` (`ResetPasswordPage.jsx`, `authService.js`) |
| 8 | `POST /auth/change-password` | Signed-in user | `/profile` (`ProfilePage.jsx` -> Change Password form) |
| 9 | `GET /me` | Signed-in user | App bootstrap, `ProtectedRoute.jsx`, `Sidebar.jsx`, `usePermission.js`, `ProfilePage.jsx` |
| 10 | `GET /users` | `admin.users` | `/admin/users` (`UsersPage.jsx`, `adminService.js`, `adminSlice.js`) |
| 11 | `POST /users` | `admin.users` | `/admin/users` -> Create User modal (`UsersPage.jsx`) |
| 12 | `GET /users/:id` | `admin.users` | `/admin/users` -> Edit/View User drawer (`UsersPage.jsx`) |
| 13 | `PATCH /users/:id` | `admin.users` | `/admin/users` -> Edit User modal (`UsersPage.jsx`) |
| 14 | `POST /users/:id/deactivate` | `admin.users` | `/admin/users` -> Deactivate action (`UsersPage.jsx`) |
| 15 | `POST /users/:id/activate` | `admin.users` | `/admin/users` -> Activate action (`UsersPage.jsx`) |
| 16 | `POST /users/:id/reset-password` | `admin.users` | `/admin/users` -> Admin Reset Password action (`UsersPage.jsx`) |
| 17 | `GET /roles` | `admin.roles` | `/admin/roles` (`RolesPage.jsx`, `adminSlice.js`) |
| 18 | `GET /roles/:id` | `admin.roles` | `/admin/roles` -> Role detail (`RolesPage.jsx`) |
| 19 | `PUT /roles/:id/permissions` | `admin.roles` | `/admin/roles` -> Save Permission Matrix (`RolesPage.jsx`, `adminService.js`) |
| 20 | `GET /permissions` | `admin.roles` | `/admin/roles` -> Permission module list (`RolesPage.jsx`) |
| 21 | `GET /activity` | `admin.activity` | `/admin/activity` (`ActivityLogPage.jsx`, `adminSlice.js`) |
| 22 | `POST /files` | `documents.view` | Shared `FileUploader.jsx` (used in `/documents`, future bills/receipts/slips) |
| 23 | `GET /files/:id` | `documents.view` | Shared `AttachmentViewer.jsx`, `/documents` (`DocumentsPage.jsx`) |
| 24 | `GET /files/:id/url` | `documents.view` | Shared `AttachmentViewer.jsx` (Preview/Download trigger) |
| 25 | `GET /files/download/:token` | Signed Token | `<img src>` / PDF preview / file download in `AttachmentViewer.jsx` |
| 26 | `DELETE /files/:id` | `documents.financial` | Shared `AttachmentViewer.jsx` / `FileUploader.jsx` remove saved attachment |
| 27 | `GET /settings` | `admin.settings` | `/admin/settings` (`CompanySettingsPage.jsx`, `adminSlice.js`) |
| 28 | `PUT /settings` | `admin.settings` | `/admin/settings` (`CompanySettingsPage.jsx`, `adminService.js`) |

---

## 3. Detailed API Specification & Payloads

### A. Health

#### 1. `GET /api/v1/health`
- **Where used**: Quick API availability probe.
- **Response (`200`)**:
  ```json
  {
    "data": {
      "status": "ok",
      "service": "mill-erp-api",
      "timestamp": "2026-12-11T08:00:00.000Z"
    }
  }
  ```

#### 2. `GET /api/v1/health/ready`
- **Where used**: Diagnostics / startup readiness check verifying PostgreSQL connection.
- **Response (`200`)**:
  ```json
  {
    "data": {
      "status": "ready",
      "database": "mill_erp",
      "serverTime": "2026-12-11T08:00:00.000Z",
      "timestamp": "2026-12-11T08:00:00.000Z"
    }
  }
  ```

---

### B. Authentication & Session

#### 3. `POST /api/v1/auth/login`
- **Where used**: `frontend/src/pages/common/LoginPage.jsx` (`/login`) via `authService.js`.
- **Body**: Accepts either `email` (case-insensitive) or `userCode` (e.g. `JME26OAAA000`) in `identifier`.
  ```json
  {
    "identifier": "owner@demo.in",
    "password": "YourPassword@123"
  }
  ```
- **Response (`200`)** *(sets `httpOnly` cookie `mill_erp_refresh`)*:
  ```json
  {
    "data": {
      "accessToken": "eyJhbGciOiJIUzI1NiIs...",
      "user": {
        "id": "uuid",
        "userCode": "JME26OAAA000",
        "name": "Mill Owner",
        "email": "owner@demo.in",
        "mobile": "9822000001",
        "designation": "Owner / Managing Director",
        "roleId": "uuid",
        "roleCode": "OW",
        "roleName": "Super Admin / Owner",
        "isActive": true,
        "mustChangePassword": false,
        "lastLoginAt": "2026-12-11T08:00:00.000Z"
      },
      "roleCode": "OW",
      "permissions": ["admin.users", "admin.roles", "..."]
    }
  }
  ```
- **Notes for Frontend**: If `user.mustChangePassword` is `true`, prompt or redirect the user to `/profile` (`ProfilePage.jsx`) to change their initial password. Account locks after repeated failures (`429 RATE_LIMITED`).

#### 4. `POST /api/v1/auth/refresh`
- **Where used**: `apiClient.js` silent refresh on `401` or app load (`authSlice.js`).
- **Body**: None (`mill_erp_refresh` cookie sent via `credentials: 'include'`).
- **Response (`200`)**: Same shape as `/auth/login` with rotated `accessToken` + refreshed cookie.
- **Security**: Reusing an old refresh token revokes the entire session token family (`401`).

#### 5. `POST /api/v1/auth/logout`
- **Where used**: `Topbar.jsx` -> Sign Out (`authSlice.js`).
- **Body**: None (send `credentials: 'include'`; include Bearer header if available so audit log records actor).
- **Response (`200`)**: `{ "data": { "loggedOut": true } }`

#### 6. `POST /api/v1/auth/forgot-password`
- **Where used**: `ForgotPasswordPage.jsx` (`/forgot-password`).
- **Body**:
  ```json
  { "email": "accounts@demo.in" }
  ```
- **Dev Behavior (`EMAIL_DRIVER=console`)**: Prints a 6-digit OTP (valid 10 mins) and reset link in the backend server terminal.
- **Response (`200`)**: Always generic (does not leak account existence):
  ```json
  {
    "data": {
      "message": "If an account exists for that email, a password reset OTP and link have been sent (printed in server console during development)."
    }
  }
  ```

#### 6b. `POST /api/v1/auth/verify-reset-otp` *(Optional 2-Step Verification)*
- **Where used**: OTP verification step before entering the new password.
- **Body**:
  ```json
  {
    "email": "accounts@demo.in",
    "otp": "482910"
  }
  ```
- **Response (`200`)**: `{ "data": { "verified": true, "resetToken": "<single-use-reset-token>" } }` (returns `422 VALIDATION_ERROR` if OTP is invalid/expired).

#### 7. `POST /api/v1/auth/reset-password`
- **Where used**: `ResetPasswordPage.jsx` (`/reset-password?token=...` or OTP form).
- **Body Option A (with email + 6-digit OTP from terminal)**:
  ```json
  {
    "email": "accounts@demo.in",
    "otp": "482910",
    "newPassword": "NewStrongPassword@123"
  }
  ```
- **Body Option B (with `resetToken` from `/verify-reset-otp` or console link)**:
  ```json
  {
    "token": "<token-from-verify-otp-or-url>",
    "newPassword": "NewStrongPassword@123"
  }
  ```
- **Response (`200`)**: `{ "data": { "reset": true } }`

#### 8. `POST /api/v1/auth/change-password`
- **Where used**: `ProfilePage.jsx` (`/profile`).
- **Auth**: Bearer token (any signed-in user).
- **Body**:
  ```json
  {
    "currentPassword": "OldPassword@123",
    "newPassword": "NewPassword@456"
  }
  ```
- **Response (`200`)**: `{ "data": { "changed": true } }`

#### 9. `GET /api/v1/me`
- **Where used**: App initialization, `ProtectedRoute.jsx`, `Sidebar.jsx`, `usePermission.js`, `ProfilePage.jsx`.
- **Auth**: Bearer token.
- **Response (`200`)**:
  ```json
  {
    "data": {
      "user": { "id": "uuid", "userCode": "JME26OAAA000", "name": "...", "email": "...", "roleCode": "OW", "...": "..." },
      "roleCode": "OW",
      "permissions": ["admin.users", "admin.roles", "..."]
    }
  }
  ```

---

### C. Users Management (`admin.users` — Owner Only by Default)

#### 10. `GET /api/v1/users`
- **Where used**: `UsersPage.jsx` (`/admin/users`).
- **Query Params**: `page` (default `1`), `pageSize` (`1..100`, default `25`), `sort` (`createdAt`, `name`, `email`, `userCode`; prefix `-` for desc), `q` (search name/email/userCode/mobile), `roleCode` (`OW|AC|PM|PE|SM|SE`), `isActive` (`true|false`).
- **Response (`200`)**:
  ```json
  {
    "data": [
      {
        "id": "uuid",
        "userCode": "JME26AAAA000",
        "name": "Priya Nair",
        "email": "accounts@demo.in",
        "mobile": "9822000002",
        "designation": "Senior Accountant",
        "roleId": "uuid",
        "roleCode": "AC",
        "roleName": "Accountant",
        "isActive": true,
        "mustChangePassword": true,
        "lastLoginAt": null,
        "version": 1,
        "createdAt": "2026-12-11T06:49:16.033Z",
        "updatedAt": "2026-12-11T06:49:16.033Z"
      }
    ],
    "meta": { "page": 1, "pageSize": 25, "total": 1 }
  }
  ```

#### 11. `POST /api/v1/users`
- **Where used**: `UsersPage.jsx` -> Add User modal (`adminService.js`).
- **Optional Header**: `Idempotency-Key: <unique-key>`
- **Body**:
  - `roleCode`: `"AC" | "PM" | "PE" | "SM" | "SE"` (`"OW"` rejected with `403 FORBIDDEN`)
  - `mobile`: 10-digit Indian mobile (`^[6-9]\d{9}$`)
  - `password`: optional (min 8 chars, `!== email`; if omitted, returned once in `data.generatedPassword`)
  ```json
  {
    "name": "Priya Nair",
    "email": "accounts@demo.in",
    "mobile": "9822000002",
    "roleCode": "AC",
    "designation": "Senior Accountant",
    "password": "TempPassword@123"
  }
  ```
- **Response (`201`)**:
  ```json
  {
    "data": {
      "user": { "id": "uuid", "userCode": "JME26AAAA000", "mustChangePassword": true, "version": 1, "...": "..." },
      "generatedPassword": "only_returned_if_password_was_omitted"
    }
  }
  ```

#### 12. `GET /api/v1/users/:id`
- **Where used**: `UsersPage.jsx` -> User detail / edit drawer.
- **Response (`200`)**: `{ "data": { ...user } }`

#### 13. `PATCH /api/v1/users/:id`
- **Where used**: `UsersPage.jsx` -> Edit User modal.
- **Body**: Pass any updatable fields + `version` for optimistic concurrency check (`409` if stale). Never send `userCode` or `idLetter` (`403`).
  ```json
  {
    "name": "Priya Nair",
    "email": "accounts.new@demo.in",
    "mobile": "9822000099",
    "designation": "Chief Accountant",
    "roleCode": "AC",
    "version": 1
  }
  ```
- **Response (`200`)**: `{ "data": { ...updatedUser, "version": 2 } }`

#### 14. `POST /api/v1/users/:id/deactivate`
- **Where used**: `UsersPage.jsx` -> Deactivate confirmation (`ConfirmDialog.jsx`).
- **Body**: None. *(Cannot deactivate Owner — `403 FORBIDDEN`.)*
- **Response (`200`)**: `{ "data": { ...user, "isActive": false } }`

#### 15. `POST /api/v1/users/:id/activate`
- **Where used**: `UsersPage.jsx` -> Activate user action.
- **Body**: None.
- **Response (`200`)**: `{ "data": { ...user, "isActive": true } }`

#### 16. `POST /api/v1/users/:id/reset-password`
- **Where used**: `UsersPage.jsx` -> Owner Reset Password modal.
- **Body** *(empty `{}` to auto-generate, or supply custom password)*:
  ```json
  { "password": "NewTempPassword@123" }
  ```
- **Response (`200`)**: `{ "data": { "user": { ... }, "generatedPassword": "..." } }`

---

### D. Roles & Permissions (`admin.roles` — Owner Only by Default)

#### 17. `GET /api/v1/roles`
- **Where used**: `RolesPage.jsx` (`/admin/roles`) and Role dropdown in `UsersPage.jsx`.
- **Response (`200`)**: Array of roles (`OW`, `AC`, `PM`, `PE`, `SM`, `SE`) with `id`, `code`, `name`, `idLetter`, and `permissions: string[]`.

#### 18. `GET /api/v1/roles/:id`
- **Where used**: `RolesPage.jsx` -> selected role detail.
- **Response (`200`)**: `{ "data": { "id": "uuid", "code": "AC", "name": "Accountant", "permissions": [...] } }`

#### 19. `PUT /api/v1/roles/:id/permissions`
- **Where used**: `RolesPage.jsx` -> Save permission checkboxes (`adminService.saveRolePermissions`).
- **Body**: Replaces the full permission array for that role and clears the backend permission cache immediately:
  ```json
  {
    "permissions": [
      "vendors.view",
      "customers.view",
      "receipts.view",
      "receipts.create"
    ]
  }
  ```
- **Response (`200`)**: `{ "data": { ...updatedRole } }`

#### 20. `GET /api/v1/permissions`
- **Where used**: `RolesPage.jsx` -> renders available modules and actions grid.
- **Response (`200`)**: `{ "data": [{ "id": "uuid", "key": "admin.users", "module": "admin", "action": "users", "description": "..." }, ...] }`

---

### E. Activity Audit Log (`admin.activity` — Owner Only by Default)

#### 21. `GET /api/v1/activity`
- **Where used**: `ActivityLogPage.jsx` (`/admin/activity`).
- **Query Params**: `page`, `pageSize` (`1..100`), `sort` (`createdAt|action|entityType`, default `-createdAt`), `q`, `userId` (UUID), `entityType`, `entityId`, `action`, `from` (ISO-8601 with offset, e.g. `2026-12-11T00:00:00Z`), `to` (ISO-8601 with offset).
- **Response (`200`)**:
  ```json
  {
    "data": [
      {
        "id": "uuid",
        "userId": "uuid",
        "action": "USER_CREATED",
        "entityType": "user",
        "entityId": "uuid",
        "before": null,
        "after": { "userCode": "JME26AAAA000", "email": "acc@demo.in", "roleCode": "AC" },
        "ip": "::1",
        "requestId": "uuid",
        "createdAt": "2026-12-11T06:49:16.033Z",
        "user": { "id": "uuid", "userCode": "JME26OAAA000", "name": "Mill Owner", "email": "owner@demo.in" }
      }
    ],
    "meta": { "page": 1, "pageSize": 25, "total": 12 }
  }
  ```

---

### F. Files & Attachments (`documents.view` / `documents.financial`)

#### 22. `POST /api/v1/files`
- **Where used**: `frontend/src/components/shared/FileUploader.jsx` (and `/documents` `DocumentsPage.jsx`, payment screenshots, bills, weighbridge slips).
- **Permission**: `documents.view`
- **Content-Type**: `multipart/form-data`
- **Form Fields**:
  - `file` *(required)*: JPG, JPEG, PNG, PDF, XLSX, XLS, CSV (magic-byte validated; max size from `MAX_UPLOAD_MB`)
  - `ownerType` *(optional string)*: e.g. `"receipt"`, `"purchase"`, `"pickup"`, `"general"`
  - `ownerId` *(optional string)*: e.g. voucher number or entity UUID
  - `kind` *(optional string)*: e.g. `"screenshot"`, `"vendor_bill"`, `"weighbridge_slip"`, `"other"`
- **Response (`201`)**:
  ```json
  {
    "data": {
      "id": "uuid",
      "ownerType": "receipt",
      "ownerId": "RCT/26-27/0001",
      "kind": "screenshot",
      "originalName": "upi_proof.png",
      "storedKey": "2026/12/uuid.png",
      "mimeType": "image/png",
      "sizeBytes": 42180,
      "checksum": "sha256...",
      "uploadedById": "uuid",
      "createdAt": "2026-12-11T08:00:00.000Z",
      "deletedAt": null
    }
  }
  ```

#### 23. `GET /api/v1/files/:id`
- **Where used**: `AttachmentViewer.jsx`, `DocumentsPage.jsx`.
- **Permission**: `documents.view`
- **Response (`200`)**: `{ "data": { ...attachmentMetadata, "uploadedBy": { "id", "userCode", "name" } } }`

#### 24. `GET /api/v1/files/:id/url`
- **Where used**: `AttachmentViewer.jsx` right before displaying thumbnail/zoom modal or downloading.
- **Permission**: `documents.view`
- **Response (`200`)**:
  ```json
  {
    "data": {
      "attachmentId": "uuid",
      "originalName": "upi_proof.png",
      "mimeType": "image/png",
      "sizeBytes": 42180,
      "url": "/api/v1/files/download/<signed-token>",
      "expiresInSeconds": 120
    }
  }
  ```

#### 25. `GET /api/v1/files/download/:token`
- **Where used**: Set directly as `<img src={baseHost + data.url} />`, `<iframe src=...>` or `<a href=... download>` (token expires per `SIGNED_URL_TTL_SECONDS`).
- **Auth**: None (HMAC token verified; returns binary file stream with original `Content-Type`, or `401` when expired/invalid).

#### 26. `DELETE /api/v1/files/:id`
- **Where used**: `AttachmentViewer.jsx` / `FileUploader.jsx` remove button on saved attachments.
- **Permission**: `documents.financial` (OW & AC by default)
- **Response (`200`)**: `{ "data": { ...attachment, "deletedAt": "2026-12-11T08:05:00.000Z" } }`

---

### G. Company & Operational Settings (`admin.settings` — Owner Only by Default)

#### 27. `GET /api/v1/settings`
- **Where used**: `CompanySettingsPage.jsx` (`/admin/settings`) and GST / FY / bag-weight defaults across modules.
- **Response (`200`)**:
  ```json
  {
    "data": {
      "company": {
        "companyName": "...",
        "legalName": "...",
        "gstin": "27AABCD1234E1Z5",
        "pan": "AABCD1234E",
        "state": "Maharashtra",
        "stateCode": "27",
        "address": "...",
        "phone": "9822000000",
        "email": "office@demomill.in"
      },
      "operations": {
        "financialYearStartMonth": 4,
        "bagWeightKg": 50,
        "makerCheckerEnabled": true
      },
      "versions": {
        "company": 1,
        "operations": 1
      }
    }
  }
  ```

#### 28. `PUT /api/v1/settings`
- **Where used**: `CompanySettingsPage.jsx` -> Save Settings (`adminService.saveCompanySettings`).
- **Body** *(update `company`, `operations`, or both; optionally include `versions` for optimistic locking -> `409` on stale update)*:
  ```json
  {
    "company": {
      "companyName": "Your Mill Name",
      "gstin": "27AAAAA0000A1Z5",
      "pan": "AAAAA0000A",
      "state": "Maharashtra",
      "stateCode": "27"
    },
    "operations": {
      "financialYearStartMonth": 4,
      "bagWeightKg": 50,
      "makerCheckerEnabled": true
    },
    "versions": {
      "company": 1,
      "operations": 1
    }
  }
  ```
- **Response (`200`)**: Updated `{ "data": { "company": {...}, "operations": {...}, "versions": { "company": 2, "operations": 2 } } }`.

---

## 4. Milestone M1 — Master Data APIs (Now Available)

### M1 Frontend Integration Notes
- **Unified Parties API (`/parties`)**: Vendors (`type: "VENDOR"`), Customers (`type: "CUSTOMER"`), and Transporters (`type: "TRANSPORTER"`) share `/api/v1/parties`. Codes are auto-generated (`VND-0001`, `CUS-0001`, `TRN-0001`).
- **Bank Masking**: Party bank accounts are encrypted at rest and masked as `XXXXXX1234` (with `upiId: null`) unless the signed-in role has `vendors.sensitive`.
- **Duplicate Handling**: Duplicate GSTIN for the same `type` returns `409 CONFLICT`. Same `(name, mobile)` returns `409 DUPLICATE_SUSPECTED` with `error.details.existingParty`; pass `"allowDuplicate": true` if the user confirms creating it anyway.
- **No Hard Deletes**: Use `/deactivate` and `/activate`. Inactive records stay in lists with `?isActive=false` and are hidden from `/lookups/*`.

### M1 Endpoint-to-Frontend Mapping

| # | Method & Endpoint | Permission | Used In (Frontend Route / Component / Service) |
| --- | --- | --- | --- |
| 29–31 | `GET/POST/PATCH /vendor-types` | `vendors.view/.create/.edit` | `/vendors/new`, `/vendors/:id` (`masterService.js`) |
| 32–34 | `GET/POST/PATCH /product-categories` | `inventory.view/.create/.edit` | `/inventory/products` (`masterService.js`) |
| 35–40 | `GET/POST/PATCH /products`, `/:id`, `/:id/activate`, `/:id/deactivate` | `inventory.view/.create/.edit` (`purchases.view` on GET) | `/inventory/products` (`masterService.js`) |
| 41–46 | `GET/POST/PATCH /warehouses`, `/:id/make-default`, `/:id/activate`, `/:id/deactivate` | `inventory.view/.create/.edit` | `/inventory/warehouses` (`masterService.js`) |
| 47–51 | `GET/POST/PATCH /company-bank-accounts`, `/:id/make-default`, `/:id/deactivate` | `bank.view`, `bank.create`/`bank.approve` | `/admin/settings` (`CompanySettingsPage.jsx`) |
| 52–58 | `GET/POST /parties`, `GET/PATCH /parties/:id`, `/:id/summary`, `/:id/activate`, `/:id/deactivate` | `vendors.*` (`VENDOR`/`TRANSPORTER`), `customers.*` (`CUSTOMER`) | `/vendors/*`, `/customers/*`, `/transporters` (`masterService.js`) |
| 59–63 | `GET/POST /parties/:id/bank-accounts`, `PATCH /:bankId`, `/:bankId/make-primary`, `/:bankId/deactivate` | Party `view`/`edit` (`vendors.sensitive` for unmasked) | `/vendors/:id`, `/customers/:id` Bank tab |
| 64–67 | `GET/POST /parties/:id/vehicles`, `PATCH /:vehicleId`, `/:vehicleId/deactivate` | `vendors.view/.edit` (`TRANSPORTER` only) | `/transporters` Vehicles modal |
| 68–71 | `GET /lookups/parties`, `/lookups/products`, `/lookups/warehouses`, `/lookups/vendor-types` | Role view/create permissions | `PartySelect.jsx`, `ProductSelect.jsx`, dropdowns |
| 72–77 | `GET /parties/import/template`, `POST /parties/import`, `GET /:id`, `/:id/rows`, `/:id/errors.csv`, `POST /:id/commit` | `vendors.import` or `customers.import` | `/vendors/import`, `/customers/import` (`PartyImport.jsx`) |

### M1 Payload Quick Reference

- **`POST /api/v1/parties`** *(Vendor / Customer / Transporter)*:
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
    "vendorTypeId": "<uuid>",
    "paymentTermsDays": 7,
    "openingBalance": 0,
    "allowDuplicate": false
  }
  ```
  *(For `CUSTOMER`, add `billingAddress`, `shippingAddress`, `creditLimit`; if `openingBalance > 0`, include `"openingBalanceSide": "DR" | "CR"`.)*
- **`POST /api/v1/parties/:id/bank-accounts`**:
  `{ "accountHolder": "...", "bankName": "...", "branch": "...", "accountNumber": "30948271001", "ifsc": "SBIN0000376", "upiId": "...", "isPrimary": true }`
- **`POST /api/v1/parties/:id/vehicles`**:
  `{ "vehicleNumber": "MH-35-AB-4412", "vehicleType": "12-Wheeler Truck", "driverName": "Raju Yadav", "driverMobile": "9823112211" }`
- **`POST /api/v1/products`**:
  `{ "categoryId": "<uuid>", "name": "HMT Paddy (Kharif)", "unit": "QUINTAL", "bagWeightKg": 50, "hsnCode": "100610", "gstRate": 0, "minStock": 5000 }`
- **`POST /api/v1/warehouses`**:
  `{ "name": "Godown B - Finished Rice", "address": "MIDC Gondia", "isDefault": false }`
- **`POST /api/v1/company-bank-accounts`**:
  `{ "label": "HDFC Main Current", "bankName": "HDFC Bank Ltd.", "accountNumber": "50200084729104", "ifsc": "HDFC0001245", "upiId": "demomill@hdfcbank", "accountType": "CURRENT", "openingBalance": 0, "isDefault": true }`
- **`POST /api/v1/parties/import`** (`form-data`):
  `file` (`.xlsx` or `.csv`; `.xls` rejected `422`) + `type` (`VENDOR` | `CUSTOMER`).

---

## 5. Not Yet Built in M0/M1 (Reserved for M2+)

The following modules still run against Redux dummy data until M2+ backend milestones are built:
- Excel Purchase Import & Mapping (`/purchase-imports/*`)
- Purchases, Purchase Returns, Approvals Inbox (`/purchases/*`, `/approvals`)
- Pickups & Transport (`/pickups/*`)
- Stock Movements, Transfers, Adjustments, Production (`/inventory/movements`, `/inventory/stock`, `/production`)
- Sales Invoices, Receipts, Payments, Expenses (`/sales/*`, `/receipts/*`, `/payments`, `/expenses`)
- Accounting, Bank Reconciliation, Dashboard KPIs, Reports, Notifications (`/accounting/*`, `/bank/*`, `/dashboard`, `/reports`, `/notifications`)
