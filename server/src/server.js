const env = require('./configs/env');
const app = require('./app');
const { testDbConnection, disconnectDb } = require('./lib/prisma');
const { triggerInlineWorker } = require('./services/jobs/jobQueueService');
const logger = require('./lib/logger');

let server;

async function startServer() {
  try {
    const db = await testDbConnection();
    logger.info(`Connected to PostgreSQL database "${db.db_name}"`);

    server = app.listen(env.PORT, () => {
      logger.info(`Mill ERP API running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
      if (env.WORKER_INLINE) {
        triggerInlineWorker();
      }
    });
  } catch (err) {
    logger.error('Failed to start Mill ERP server', { errorMessage: err.message });
    await disconnectDb();
    process.exit(1);
  }
}

async function shutdown(signal) {
  logger.info(`Received ${signal}; shutting down gracefully`);
  if (server) {
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
  } else {
    await disconnectDb();
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
