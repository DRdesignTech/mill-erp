const { testDbConnection } = require('../lib/prisma');
const { AppError } = require('../utils/errors');

function getLiveness() {
  return {
    status: 'ok',
    service: 'mill-erp-api',
    timestamp: new Date().toISOString(),
  };
}

async function getReadiness() {
  try {
    const db = await testDbConnection();
    return {
      status: 'ready',
      database: db.db_name,
      serverTime: db.server_time,
      timestamp: new Date().toISOString(),
    };
  } catch {
    throw new AppError('INTERNAL', 'Database readiness check failed');
  }
}

module.exports = {
  getLiveness,
  getReadiness,
};
