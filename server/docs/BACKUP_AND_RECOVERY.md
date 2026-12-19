# Database Backup & Recovery Runbook (Mill ERP)

This runbook satisfies the SOW backup and disaster recovery requirement for the Mill ERP PostgreSQL database (Neon Serverless Postgres).

## 1. Recovery Targets

| Metric | Target |
| --- | --- |
| **RPO (Recovery Point Objective)** | ≤ 24 hours (daily automated backup) / minutes via Neon PITR |
| **RTO (Recovery Time Objective)** | ≤ 2 hours to restore production or spin up a verified recovery branch |
| **Retention** | 30 daily snapshots, 12 monthly archives, 7-year financial year-end archives |

## 2. Primary Backup Strategy (Neon Managed)

1. **Point-in-Time Restore (PITR)**:
   - Keep Neon history retention enabled in the Neon Console (**Project Settings → Storage / History**).
   - For accidental edits, bad imports, or failed migrations, create a **Restore Branch** from the exact timestamp before the incident.
2. **Pre-Migration Branch Snapshot**:
   - Before running any schema migration in production (`npx prisma migrate deploy`), create a Neon branch snapshot:
     ```bash
     neonctl branches create --name pre-migration-$(date +%Y%m%d-%H%M)
     ```
   - Alternatively, create a snapshot in the Neon Console under **Branches**.

## 3. Independent Logical Backups (`pg_dump` / `pg_restore`)

Run scheduled logical backups to encrypted off-site object storage (S3 / Cloudflare R2 / GCS) so backups are independent of the database provider.

### Daily Backup Script

Set `DIRECT_DATABASE_URL` in the backup runner's secret store (never commit credentials or print `.env`).

```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/var/backups/mill-erp"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/mill_erp_${STAMP}.dump"

mkdir -p "${BACKUP_DIR}"
pg_dump --format=custom --no-owner --no-privileges --dbname="${DIRECT_DATABASE_URL}" --file="${OUT_FILE}"
sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"

# Upload encrypted copy to off-site bucket (example: S3-compatible)
# aws s3 cp "${OUT_FILE}" "s3://<backup-bucket>/daily/${STAMP}/" --sse AES256
# aws s3 cp "${OUT_FILE}.sha256" "s3://<backup-bucket>/daily/${STAMP}/" --sse AES256

# Prune local backups older than 14 days
find "${BACKUP_DIR}" -name "mill_erp_*.dump*" -mtime +14 -delete
```

### Windows PowerShell Equivalent

```powershell
$Stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$OutFile = "C:\backups\mill-erp\mill_erp_$Stamp.dump"
New-Item -ItemType Directory -Force -Path "C:\backups\mill-erp" | Out-Null
pg_dump --format=custom --no-owner --no-privileges --dbname="$env:DIRECT_DATABASE_URL" --file="$OutFile"
Get-FileHash -Algorithm SHA256 -Path $OutFile | Out-File "$OutFile.sha256"
```

## 4. Restore Procedure

### Option A — Neon Branch Restore (Fastest)
1. Open the Neon Console → **Branches** → **Restore**.
2. Choose the timestamp prior to the incident and create a recovery branch (e.g. `recovery-YYYYMMDD`).
3. Verify table counts, latest vouchers, and balance invariants against the recovery branch.
4. Promote/swap the application `DATABASE_URL` to the verified recovery branch, or export only the affected records.

### Option B — Full Restore from `pg_dump`
1. Verify checksum integrity first:
   ```bash
   sha256sum -c mill_erp_YYYYMMDDTHHMMSSZ.dump.sha256
   ```
2. Provision a clean empty PostgreSQL database (`RECOVERY_DATABASE_URL`).
3. Restore the dump:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${RECOVERY_DATABASE_URL}" mill_erp_YYYYMMDDTHHMMSSZ.dump
   ```
4. Re-check migration state (do **not** reset production blindly):
   ```bash
   cd server
   npx prisma migrate status
   ```

## 5. Post-Restore Integrity Verification Checklist

Run these checks immediately after any restore:
- [ ] `GET /api/v1/health/ready` returns `200 OK`.
- [ ] `GET /api/v1/accounting/reports/trial-balance` has `totalDebit === totalCredit`.
- [ ] `GET /api/v1/stock/verify` reports `matched: true` (ledger matches `stock_balances` cache).
- [ ] Spot-check latest `purchases`, `sales_invoices`, `receipts`, `payments`, `production_batches`, and `attachments`.
- [ ] Confirm Cloudinary file links resolve properly (attachments are stored externally in Cloudinary, not inside Postgres).
- [ ] Verify database triggers exist (`journal_entries` immutability, `stock_movements` append-only, `activity_logs` immutability).

## 6. Quarterly Restore Drill

Once per quarter:
1. Restore the latest off-site `.dump` file into a disposable staging database.
2. Execute the **Post-Restore Integrity Verification Checklist** above.
3. Record the drill date, elapsed RTO, operator name, and result in the operations log.
