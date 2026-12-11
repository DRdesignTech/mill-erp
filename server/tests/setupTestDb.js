require('dotenv/config');
const { Client } = require('pg');

function getTestDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const u = new URL(process.env.DATABASE_URL);
  u.pathname = '/mill_erp_test';
  return u.toString();
}

async function ensureTestDatabase() {
  const testUrl = getTestDatabaseUrl();
  const parsed = new URL(testUrl);
  const dbName = parsed.pathname.replace('/', '') || 'mill_erp_test';
  parsed.pathname = '/postgres';
  parsed.searchParams.delete('schema');

  const client = new Client({ connectionString: parsed.toString() });
  await client.connect();
  try {
    const res = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (res.rowCount === 0) {
      await client.query(`CREATE DATABASE "${dbName}"`);
      console.log(`Created test database: ${dbName}`);
    } else {
      console.log(`Test database ready: ${dbName}`);
    }
  } finally {
    await client.end();
  }
  return testUrl;
}

if (require.main === module) {
  ensureTestDatabase().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { getTestDatabaseUrl, ensureTestDatabase };
