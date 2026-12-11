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
