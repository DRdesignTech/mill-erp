const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { evaluateRunningBalanceFloor } = require('../src/services/accounting/phase2aGuards');

const TEST_URL = process.env.TEST_DATABASE_URL;

test('Phase 2B-1 real two-connection concurrency test on isolated DB copy', { skip: !TEST_URL }, async () => {
  const pool = new Pool({ connectionString: TEST_URL, max: 5 });
  const schema = 'phase2b1_concurrency_test';
  const accId = '11111111-1111-4111-8111-111111111111';

  try {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`
      CREATE TABLE ${schema}.accounts (
        id uuid PRIMARY KEY,
        code varchar(20) NOT NULL,
        name varchar(100) NOT NULL
      );
      CREATE TABLE ${schema}.journal_lines (
        id serial PRIMARY KEY,
        account_id uuid NOT NULL REFERENCES ${schema}.accounts(id),
        entry_date date NOT NULL,
        debit numeric(14,2) NOT NULL DEFAULT 0,
        credit numeric(14,2) NOT NULL DEFAULT 0
      );
      INSERT INTO ${schema}.accounts (id, code, name) VALUES ('${accId}', '1001', 'Cash in Hand');
      INSERT INTO ${schema}.journal_lines (account_id, entry_date, debit, credit)
      VALUES ('${accId}', '2026-12-01', 10000.00, 0.00);
    `);

    const attemptPayment = async (amount) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Exact same row-level lock used by assertCashAndBankNotNegativeOnAnyDate
        await client.query(`SELECT id FROM ${schema}.accounts WHERE id = $1::uuid FOR UPDATE`, [accId]);
        const { rows } = await client.query(
          `SELECT entry_date::text AS entry_date, COALESCE(SUM(debit - credit), 0)::text AS net_delta
           FROM ${schema}.journal_lines
           WHERE account_id = $1::uuid
           GROUP BY entry_date
           ORDER BY entry_date ASC`,
          [accId]
        );
        const check = evaluateRunningBalanceFloor({
          dailyDeltas: rows.map((r) => ({ entryDate: r.entry_date, netDelta: r.net_delta })),
          candidateDate: '2026-12-24',
          candidateDelta: `-${amount}`,
          minAllowedBalance: '0.00',
        });
        if (!check.ok) {
          await client.query('ROLLBACK');
          const err = new Error(`Blocked: ${check.projectedBalance} on ${check.breachDate}`);
          err.code = 'NEGATIVE_CASH_BLOCKED';
          throw err;
        }
        // Small hold so the 2nd connection is guaranteed to collide on the FOR UPDATE lock
        await new Promise((r) => setTimeout(r, 80));
        await client.query(
          `INSERT INTO ${schema}.journal_lines (account_id, entry_date, debit, credit)
           VALUES ($1::uuid, '2026-12-24', 0.00, $2::numeric)`,
          [accId, amount]
        );
        await client.query('COMMIT');
        return 'SUCCESS';
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    };

    // Fire TWO real concurrent payments of ₹8,000 each against ₹10,000 balance
    const results = await Promise.allSettled([attemptPayment('8000.00'), attemptPayment('8000.00')]);
    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const blocked = results.filter((r) => r.status === 'rejected' && r.reason?.code === 'NEGATIVE_CASH_BLOCKED');

    assert.equal(succeeded.length, 1, `Expected exactly 1 success, got ${succeeded.length}`);
    assert.equal(blocked.length, 1, `Expected exactly 1 blocked, got ${blocked.length}`);

    const balRes = await pool.query(
      `SELECT COALESCE(SUM(debit - credit), 0)::numeric(14,2)::text AS bal FROM ${schema}.journal_lines WHERE account_id = $1::uuid`,
      [accId]
    );
    assert.equal(balRes.rows[0].bal, '2000.00', 'Final cash balance must be exactly 2000.00');
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await pool.end();
  }
});
