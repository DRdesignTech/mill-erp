const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const request = require('supertest');
const {
  app,
  prisma,
  disconnectDb,
  resetAndSeedTestDb,
  OWNER_CREDENTIALS,
} = require('./testHelpers');

let token = null;
let fy = null;

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: false, seedSampleMasters: false });
  const login = await request(app).post('/api/v1/auth/login').send(OWNER_CREDENTIALS);
  assert.equal(login.status, 200);
  token = login.body.data.accessToken;

  fy = await prisma.financialYear.findFirst({ orderBy: { startDate: 'asc' } });
  assert.ok(fy);
});

test.after(async () => {
  await disconnectDb();
});

test('SQL Performance Benchmark on 200,000 journal_lines (100,000 journal_entries)', async () => {
  const cashAcc = await prisma.account.findUnique({ where: { code: '1001' } });
  const salesAcc = await prisma.account.findUnique({ where: { code: '4001' } });
  const purAcc = await prisma.account.findUnique({ where: { code: '5001' } });
  const owner = await prisma.user.findFirst();

  // Seed 100,000 balanced entries / 200,000 lines quickly by temporarily disabling per-row deferred triggers during test-data load ONLY
  const seedStart = performance.now();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('ALTER TABLE "journal_entries" DISABLE TRIGGER ALL;');
    await tx.$executeRawUnsafe('ALTER TABLE "journal_lines" DISABLE TRIGGER ALL;');
    try {
      await tx.$executeRawUnsafe(`
        WITH gen AS (
          SELECT
            gs AS seq,
            gen_random_uuid() AS entry_id,
            ('2026-04-01'::date + (gs % 250))::date AS e_date
          FROM generate_series(1, 100000) AS gs
        ),
        ins_entries AS (
          INSERT INTO "journal_entries" (
            "id", "entry_number", "entry_date", "financial_year_id", "voucher_type",
            "source_type", "narration", "posting_key", "posted_by_id", "total_amount"
          )
          SELECT
            entry_id,
            'JRN/PERF/' || LPAD(seq::text, 6, '0'),
            e_date,
            '${fy.id}'::uuid,
            CASE WHEN seq % 2 = 0 THEN 'SALES_INVOICE' ELSE 'PURCHASE' END,
            'PERF_SEED',
            'Performance benchmark entry #' || seq::text,
            'PERF:' || seq::text,
            '${owner.id}'::uuid,
            1000.00
          FROM gen
          RETURNING "id", "voucher_type"
        )
        INSERT INTO "journal_lines" ("id", "entry_id", "line_no", "account_id", "debit", "credit")
        SELECT gen_random_uuid(), id, 1, '${cashAcc.id}'::uuid,
          CASE WHEN voucher_type = 'SALES_INVOICE' THEN 1000.00 ELSE 0.00 END,
          CASE WHEN voucher_type = 'PURCHASE' THEN 1000.00 ELSE 0.00 END
        FROM ins_entries
        UNION ALL
        SELECT gen_random_uuid(), id, 2,
          CASE WHEN voucher_type = 'SALES_INVOICE' THEN '${salesAcc.id}'::uuid ELSE '${purAcc.id}'::uuid END,
          CASE WHEN voucher_type = 'PURCHASE' THEN 1000.00 ELSE 0.00 END,
          CASE WHEN voucher_type = 'SALES_INVOICE' THEN 1000.00 ELSE 0.00 END
        FROM ins_entries;
      `);
    } finally {
      await tx.$executeRawUnsafe('ALTER TABLE "journal_lines" ENABLE TRIGGER ALL;');
      await tx.$executeRawUnsafe('ALTER TABLE "journal_entries" ENABLE TRIGGER ALL;');
    }
  }, { maxWait: 10000, timeout: 60000 });
  await prisma.$executeRawUnsafe('ANALYZE "journal_entries"; ANALYZE "journal_lines";');
  const seedMs = Math.round(performance.now() - seedStart);

  const countRows = await prisma.$queryRaw`SELECT COUNT(*)::int AS c FROM "journal_lines"`;
  assert.equal(countRows[0].c, 200000);

  const timings = {};
  const endpoints = [
    ['dayBook', '/api/v1/books/day-book?from=2026-04-01&to=2026-12-31&page=1&pageSize=50'],
    ['cashBook', '/api/v1/books/cash-book?from=2026-04-01&to=2026-12-31&page=1&pageSize=50'],
    ['generalLedger', '/api/v1/books/general-ledger?from=2026-04-01&to=2026-12-31'],
    ['trialBalance', '/api/v1/accounting/reports/trial-balance?asOn=2026-12-31'],
    ['profitAndLoss', '/api/v1/reports/profit-and-loss?from=2026-04-01&to=2026-12-31'],
    ['balanceSheet', '/api/v1/reports/balance-sheet?asOn=2026-12-31'],
  ];

  for (const [name, url] of endpoints) {
    const t0 = performance.now();
    const res = await request(app).get(url).set('Authorization', `Bearer ${token}`);
    const elapsedMs = Math.round(performance.now() - t0);
    assert.equal(res.status, 200, `${name} failed: ${JSON.stringify(res.body)}`);
    timings[name] = elapsedMs;
    assert.ok(elapsedMs < 3000, `${name} took ${elapsedMs}ms (> 3000ms budget on 200k lines)`);
  }

  // Capture EXPLAIN ANALYZE plan on Trial Balance / P&L aggregate SQL
  const tbPlanRows = await prisma.$queryRawUnsafe(`
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT
      jl."account_id",
      COALESCE(SUM(jl."debit"), 0) AS sum_debit,
      COALESCE(SUM(jl."credit"), 0) AS sum_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE je."entry_date" <= '2026-12-31'::date
      AND NOT (je."voucher_type" = 'CLOSING' AND fy_je."end_date" >= '2026-12-31'::date)
      AND NOT (COALESCE(je_rev."voucher_type", '') = 'CLOSING' AND fy_je."end_date" >= '2026-12-31'::date)
    GROUP BY jl."account_id";
  `);

  const planLines = tbPlanRows.map((r) => r['QUERY PLAN']);
  console.log('BENCHMARK_200K_SEED_MS:', seedMs);
  console.log('BENCHMARK_200K_ENDPOINTS_MS:', JSON.stringify(timings));
  console.log('BENCHMARK_200K_EXPLAIN_PLAN:\n' + planLines.join('\n'));
});
