const env = require('./configs/env');
const app = require('./app');
const { testDbConnection, disconnectDb } = require('./lib/prisma');
const { triggerInlineWorker } = require('./services/jobs/jobQueueService');
const logger = require('./lib/logger');

let server;

async function startServer() {
  try {
    const startTime = Date.now();
    const db = await testDbConnection();
    const bootMs = Date.now() - startTime;

    server = app.listen(env.PORT, () => {
      const apiUrl = `http://localhost:${env.PORT}/api/v1`;
      const docsUrl = `http://localhost:${env.PORT}/docs`;
      const workerMode = env.WORKER_INLINE ? 'inline' : 'external';

      console.log('');
      console.log('  ╔══════════════════════════════════════════════════╗');
      console.log('  ║         🌾  MILL ERP API  ·  ONLINE              ║');
      console.log('  ╚══════════════════════════════════════════════════╝');
      console.log(`  ➜  API       ${apiUrl}`);
      console.log(`  ➜  Docs      ${docsUrl}`);
      console.log(`  ➜  Env       ${env.NODE_ENV}`);
      console.log(`  ➜  Database  PostgreSQL · ${db.db_name} (${bootMs}ms)`);
      console.log(`  ➜  Worker    ${workerMode}`);
      console.log('');

      logger.info('Mill ERP API started', {
        port: env.PORT,
        env: env.NODE_ENV,
        database: db.db_name,
        workerMode,
        bootMs,
      });

      if (env.WORKER_INLINE) {
        triggerInlineWorker();
      }
    });
  } catch (err) {
    logger.error('✖ Failed to start Mill ERP server', { errorMessage: err.message });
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
