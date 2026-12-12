# Rice & Pulses Mill ERP — Backend API (Milestone M0)

Node.js (CommonJS) + Express 5 + PostgreSQL + Prisma 7 backend foundation for **Mill ERP**.

## Prerequisites (Windows)
- **Node.js** 20+ (tested on Node v22+)
- **PostgreSQL** 14+ running locally (default port in project setup: `9988`, or configured via `DATABASE_URL`)
- Extensions `pgcrypto`, `pg_trgm`, and `citext` available (included with standard PostgreSQL installers)

## Folder Structure (`server/`)
```text
prisma/
  schema.prisma         Prisma schema (12 M0 models)
  migrations/           Hand-verified SQL migrations (extensions, triggers, functions)
  seed.js               Idempotent seed script (roles, permissions, series, settings, Owner)
prisma.config.js        Prisma 7 CLI & datasource configuration
src/
  configs/              env validation (Zod 4), constants, CORS, cookies
  controllers/          Thin HTTP request/response handlers
  docs/                 OpenAPI 3.0.3 definition
  lib/                  Prisma client + pg pool, logger, JWT/refresh tokens, mailer, virus hook, storage drivers
  middlewares/          requestId, authenticate, requirePermission, idempotency, rateLimit, validate, errorHandler
  models/               Empty (Prisma schema is the model layer)
  routes/               Modular route files mounted under /api/v1
  services/             Business logic, transactions, Prisma queries
  utils/                AppError, response envelope, pagination, dates/IST, money, crypto, filenames, userCode
  app.js                Express app configuration & Swagger /docs
  server.js             HTTP bootstrap & graceful Prisma shutdown
tests/                  node:test + supertest integration & concurrency suite
docs/                   API.md, DATABASE.md, ASSUMPTIONS.md, FRONTEND_ALIGNMENT.md
```

## Setup (Windows PowerShell)

1. Install dependencies inside `server/`:
   ```powershell
   cd C:\DDPL\Work\mill-erp\server
   npm install
   ```

2. Ensure `.env` exists (copy `.env.example` if starting fresh) and set secrets & Owner seed credentials (`DATABASE_URL`, `JWT_SECRET`, `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`). Never commit `.env`.

3. Create the database (if not created yet):
   ```powershell
   psql -U postgres -h localhost -p 9988 -d postgres -c "CREATE DATABASE mill_erp;"
   ```

4. Generate Prisma client & run migrations:
   ```powershell
   npm run db:generate
   npm run db:migrate
   ```
   *(For production deployments, use `npm run db:deploy`, which runs `prisma migrate deploy`.)*

5. Seed roles, permissions, number series, default settings, and initial Owner:
   ```powershell
   $env:OWNER_EMAIL = "owner@demo.in"
   $env:OWNER_PASSWORD = "ChooseAStrongPassword#123"
   npm run db:seed
   ```
   Optional non-Owner demo users for local testing (`NODE_ENV` must not be `production`):
   ```powershell
   $env:SEED_DEMO_USERS = "true"
   $env:DEMO_USER_PASSWORD = "DemoUserPass#123"
   npm run db:seed
   ```

6. Start the development server:
   ```powershell
   npm run dev
   ```
   - API base: `http://localhost:5000/api/v1`
   - Health: `http://localhost:5000/api/v1/health/ready`
   - OpenAPI Docs: `http://localhost:5000/docs`

## NPM Scripts

| Script | Command | Notes |
| --- | --- | --- |
| `dev` | `nodemon src/server.js` | Development auto-reload |
| `start` | `node src/server.js` | Production server |
| `db:generate` | `prisma generate` | Regenerates `@prisma/client` |
| `db:migrate` | `prisma migrate dev` | Creates/applies migrations (development) |
| `db:deploy` | `prisma migrate deploy` | Applies pending migrations (production) |
| `db:reset` | `prisma migrate reset --force` | Development-only full wipe & re-migrate |
| `db:push` | `prisma db push` | Not recommended (skips SQL triggers/functions) |
| `db:seed` / `db:init` | `node prisma/seed.js` | Idempotent seed |
| `db:seed:owner` | `node prisma/seedOwner.js` | Checks env credentials & existing Owner, seeds Owner if absent |
| `test` | `node --test --test-concurrency=1 tests/*.test.js` | Runs suite against `mill_erp_test` |
| `lint` | `eslint src` | Lints `src/` |

## Running Tests

Tests run strictly against `TEST_DATABASE_URL` (defaulting to `mill_erp_test` on the same PostgreSQL host) so development data is never touched.

1. Ensure test DB exists and has migrations applied:
   ```powershell
   node tests/setupTestDb.js
   $env:DATABASE_URL = "postgresql://postgres:Sudhanshu%40123@localhost:9988/mill_erp_test?schema=public"
   npx prisma migrate deploy
   ```
2. Run the full suite & linter:
   ```powershell
   npm test
   npm run lint
   ```

## Environment Variables
See `.env.example` for the full list of supported variables and safe defaults. Startup validates required variables via Zod and refuses to boot if any required secret or connection string is missing.

## Milestone M1 Additions

### Additional Environment Variables
- `DATA_ENCRYPTION_KEY`: 64-char hex string (32 bytes) used for AES-256-GCM encryption of party and company bank account numbers. **Back up securely**—losing it makes encrypted account numbers unrecoverable.
- `IMPORT_MAX_UPLOAD_MB`: Max bulk party import upload size in MB (default `5` in `.env.example`).
- `IMPORT_MAX_ROWS`: Max rows permitted in a single party import batch (default `5000`).
- `SEED_SAMPLE_MASTERS`: Set `true` in development to seed 10 sample vendors, 8 customers, 3 transporters with vehicles, and 2 company bank accounts (ignored in production).
