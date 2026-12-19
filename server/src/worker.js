const env = require('./configs/env');
const { disconnectDb, testDbConnection } = require('./lib/prisma');
const logger = require('./lib/logger');
const { processNextJob, getDefaultWorkerId } = require('./services/jobs/jobQueueService');

// Register all background job handlers
require('./services/imports/purchaseImportWorker');
const { ensureRecurringInventoryJobs } = require('./services/inventory/inventoryJobWorker');
const { ensureRecurringFinanceJobs } = require('./services/finance/overdueJobWorker');
const { ensureRecurringBankJobs } = require('./services/bank/bankJobWorker');
const { ensureRecurringNotificationJobs } = require('./services/notifications/notificationJobWorker');

let shuttingDown = false;

async function startWorker() {
  const dbInfo = await testDbConnection();
  const workerId = getDefaultWorkerId();
  logger.info(`Mill ERP Worker (${workerId}) connected to "${dbInfo.db_name}", polling every ${env.WORKER_POLL_MS}ms`);
  await ensureRecurringInventoryJobs().catch((err) => {
    logger.error('Failed to schedule recurring M5 inventory jobs', { error: err?.message });
  });
  await ensureRecurringFinanceJobs().catch((err) => {
    logger.error('Failed to schedule recurring M6 overdue finance jobs', { error: err?.message });
  });
  await ensureRecurringBankJobs().catch((err) => {
    logger.error('Failed to schedule recurring M7 bank aging jobs', { error: err?.message });
  });
  await ensureRecurringNotificationJobs().catch((err) => {
    logger.error('Failed to schedule recurring M8 notification jobs', { error: err?.message });
  });

  while (!shuttingDown) {
    try {
      const outcome = await processNextJob({ workerId });
      if (outcome) {
        // Immediately check for another job when work was found
        continue;
      }
    } catch (err) {
      logger.error('Worker loop iteration error', { error: err?.message });
    }
    await new Promise((resolve) => setTimeout(resolve, env.WORKER_POLL_MS));
  }

  await disconnectDb();
  logger.info('Worker stopped cleanly');
}

function handleShutdown(signal) {
  logger.info(`Worker received ${signal}, finishing active job...`);
  shuttingDown = true;
}

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));

if (require.main === module) {
  startWorker().catch(async (err) => {
    logger.error('Worker fatal error', { error: err?.message });
    await disconnectDb();
    process.exit(1);
  });
}

module.exports = { startWorker };
