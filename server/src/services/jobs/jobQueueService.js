const os = require('os');
const { prisma } = require('../../lib/prisma');
const env = require('../../configs/env');
const logger = require('../../lib/logger');

const jobHandlers = new Map();
let inlineDrainScheduled = false;

function registerJobHandler(type, handlerFn, onFailedFn = null) {
  jobHandlers.set(type, { run: handlerFn, onFailed: onFailedFn });
}

function getDefaultWorkerId() {
  return `${os.hostname()}-${process.pid}`;
}

/**
 * Enqueue a job inside caller transaction (`tx`) so rollbacks leave zero orphaned jobs.
 */
async function enqueueJob(tx, { type, payload = {}, maxAttempts = 3, runAfter = new Date() }) {
  const client = tx || prisma;
  return client.backgroundJob.create({
    data: {
      type,
      payload,
      status: 'QUEUED',
      maxAttempts,
      runAfter,
    },
  });
}

/**
 * Atomically claim the next ready QUEUED job or stale RUNNING job via FOR UPDATE SKIP LOCKED.
 */
async function claimNextJob({ workerId = getDefaultWorkerId(), staleLockSeconds = 120 } = {}) {
  const rows = await prisma.$queryRaw`
    WITH candidate AS (
      SELECT "id"
      FROM "background_jobs"
      WHERE (
        ("status" = 'QUEUED' AND "run_after" <= NOW())
        OR (
          "status" = 'RUNNING'
          AND COALESCE("heartbeat_at", "locked_at", "updated_at") < NOW() - make_interval(secs => ${staleLockSeconds})
        )
      )
      AND "attempts" < "max_attempts"
      ORDER BY "run_after" ASC, "created_at" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "background_jobs" bj
    SET
      "status" = 'RUNNING',
      "attempts" = bj."attempts" + 1,
      "locked_by" = ${workerId},
      "locked_at" = NOW(),
      "heartbeat_at" = NOW(),
      "updated_at" = NOW()
    FROM candidate
    WHERE bj."id" = candidate."id"
    RETURNING
      bj."id",
      bj."type",
      bj."payload",
      bj."status",
      bj."attempts",
      bj."max_attempts" AS "maxAttempts",
      bj."run_after" AS "runAfter",
      bj."locked_by" AS "lockedBy",
      bj."locked_at" AS "lockedAt",
      bj."heartbeat_at" AS "heartbeatAt",
      bj."last_error" AS "lastError"
  `;

  return rows && rows.length > 0 ? rows[0] : null;
}

async function touchHeartbeat(jobId, workerId) {
  await prisma.backgroundJob.updateMany({
    where: { id: jobId, lockedBy: workerId, status: 'RUNNING' },
    data: { heartbeatAt: new Date() },
  });
}

async function runClaimedJob(job, { workerId = getDefaultWorkerId(), heartbeatMs = 15000, backoffBaseSeconds = 5 } = {}) {
  const entry = jobHandlers.get(job.type);
  if (!entry || typeof entry.run !== 'function') {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        lastError: `No handler registered for job type "${job.type}"`,
        lockedBy: null,
      },
    });
    return { status: 'FAILED', jobId: job.id, error: `Unknown job type ${job.type}` };
  }

  const timer = setInterval(() => {
    touchHeartbeat(job.id, workerId).catch(() => {});
  }, heartbeatMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const result = await entry.run(job, {
      touchHeartbeat: () => touchHeartbeat(job.id, workerId),
    });
    await prisma.backgroundJob.updateMany({
      where: { id: job.id, lockedBy: workerId },
      data: {
        status: 'SUCCEEDED',
        lockedBy: null,
        lastError: null,
      },
    });
    return { status: 'SUCCEEDED', jobId: job.id, result };
  } catch (err) {
    const errMsg = err?.message || 'Job execution failed';
    const exhausted = job.attempts >= job.maxAttempts;

    if (exhausted) {
      await prisma.backgroundJob.updateMany({
        where: { id: job.id, lockedBy: workerId },
        data: {
          status: 'FAILED',
          lastError: errMsg,
          lockedBy: null,
        },
      });
      if (typeof entry.onFailed === 'function') {
        await entry.onFailed(job, err).catch((cbErr) => {
          logger.error('Job onFailed callback error', { jobId: job.id, error: cbErr?.message });
        });
      }
      return { status: 'FAILED', jobId: job.id, error: errMsg };
    }

    const delaySecs = backoffBaseSeconds * (2 ** Math.max(0, job.attempts - 1));
    const nextRun = new Date(Date.now() + delaySecs * 1000);
    await prisma.backgroundJob.updateMany({
      where: { id: job.id, lockedBy: workerId },
      data: {
        status: 'QUEUED',
        runAfter: nextRun,
        lastError: errMsg,
        lockedBy: null,
      },
    });
    return { status: 'RETRY_SCHEDULED', jobId: job.id, error: errMsg, nextRun };
  } finally {
    clearInterval(timer);
  }
}

async function processNextJob(options = {}) {
  const workerId = options.workerId || getDefaultWorkerId();
  const job = await claimNextJob({
    workerId,
    staleLockSeconds: options.staleLockSeconds ?? 120,
  });
  if (!job) return null;
  return runClaimedJob(job, { ...options, workerId });
}

async function processPendingJobs(options = {}) {
  const maxJobs = options.maxJobs ?? 50;
  const results = [];
  for (let i = 0; i < maxJobs; i += 1) {
    const outcome = await processNextJob(options);
    if (!outcome) break;
    results.push(outcome);
  }
  return results;
}

function triggerInlineWorker() {
  if (!env.WORKER_INLINE || inlineDrainScheduled) return;
  inlineDrainScheduled = true;
  const t = setImmediate(async () => {
    try {
      await processPendingJobs({ workerId: `inline-${process.pid}` });
    } catch (err) {
      logger.error('Inline worker drain error', { error: err?.message });
    } finally {
      inlineDrainScheduled = false;
    }
  });
  if (typeof t.unref === 'function') t.unref();
}

module.exports = {
  registerJobHandler,
  enqueueJob,
  claimNextJob,
  runClaimedJob,
  processNextJob,
  processPendingJobs,
  triggerInlineWorker,
  getDefaultWorkerId,
};

