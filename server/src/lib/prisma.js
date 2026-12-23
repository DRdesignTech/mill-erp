const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('@prisma/client');
const env = require('../configs/env');
const { getFinancialYearLabel } = require('../utils/dates');

function buildPgConnectionConfig(rawUrl) {
  const url = new URL(rawUrl);
  const schema = url.searchParams.get('schema') || 'public';
  url.searchParams.delete('schema');

  const isLocalHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (!isLocalHost && url.searchParams.get('sslmode') === 'require' && !url.searchParams.has('uselibpqcompat')) {
    // Explicitly opt into verify-full semantics so pg-connection-string emits no security alias warning
    url.searchParams.set('sslmode', 'verify-full');
  }

  return {
    connectionString: url.toString(),
    schema,
  };
}

const { connectionString, schema } = buildPgConnectionConfig(env.DATABASE_URL);

const poolConfig = {
  connectionString,
  max: 20,
  idleTimeoutMillis: 120000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
};

if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema) && schema !== 'public') {
  poolConfig.options = `-c search_path=${schema}`;
}

const pool = new Pool(poolConfig);

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err.message);
});

const adapter = new PrismaPg(pool, { schema });
const prisma = new PrismaClient({
  adapter,
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

async function testDbConnection() {
  const rows = await prisma.$queryRaw`SELECT NOW() AS server_time, current_database() AS db_name`;
  return rows[0];
}

async function nextVoucherNumber(tx, code, date = new Date(), startMonth = 4) {
  const fy = typeof date === 'string' && /^\d{2}-\d{2}$/.test(date.trim())
    ? date.trim()
    : getFinancialYearLabel(date, startMonth);
  const rows = await tx.$queryRaw`SELECT next_voucher_number(${code}, ${fy}) AS voucher_number`;
  return rows[0].voucher_number;
}

async function nextMasterCode(tx, code) {
  const rows = await tx.$queryRaw`SELECT next_voucher_number(${code}, ${'ALL'}) AS voucher_number`;
  return rows[0].voucher_number;
}

async function disconnectDb() {
  await prisma.$disconnect();
  await pool.end().catch(() => {});
}

module.exports = {
  prisma,
  pool,
  testDbConnection,
  nextVoucherNumber,
  nextMasterCode,
  disconnectDb,
};
