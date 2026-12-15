const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, disconnectDb, resetAndSeedTestDb } = require('./testHelpers');
const {
  registerJobHandler,
  enqueueJob,
  claimNextJob,
  processNextJob,
} = require('../src/services/jobs/jobQueueService');

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: false, seedSampleMasters: false });
});

test.after(async () => {
  await disconnectDb();
});

test('Worker queue: two parallel claims claim only one job, stale lock is reclaimed, and retries hit FAILED', async () => {
  let runs = 0;
  let onFailedCalled = false;

  registerJobHandler(
    'DUMMY_JOB',
    async (job) => {
      runs += 1;
      if (job.payload?.shouldFail) {
        throw new Error(`Forced error attempt ${job.attempts}`);
      }
      return { handledBy: job.lockedBy };
    },
    async () => {
      onFailedCalled = true;
    }
  );

  // 1. Exclusive claim between two concurrent workers
  const job1 = await prisma.$transaction((tx) =>
    enqueueJob(tx, { type: 'DUMMY_JOB', payload: { key: 'concurrent-1' } })
  );

  const [c1, c2] = await Promise.all([
    claimNextJob({ workerId: 'worker-A' }),
    claimNextJob({ workerId: 'worker-B' }),
  ]);
  const claimed = [c1, c2].filter(Boolean);
  assert.equal(claimed.length, 1, 'Exactly one worker must claim the job via SKIP LOCKED');
  assert.equal(claimed[0].id, job1.id);

  // Mark succeeded cleanly
  await prisma.backgroundJob.update({ where: { id: job1.id }, data: { status: 'SUCCEEDED', lockedBy: null } });

  // 2. Stale lock reclaim: simulate crashed worker with old heartbeatAt
  const staleJob = await prisma.$transaction((tx) =>
    enqueueJob(tx, { type: 'DUMMY_JOB', payload: { key: 'stale-reclaim' } })
  );
  const threeMinutesAgo = new Date(Date.now() - 180 * 1000);
  await prisma.backgroundJob.update({
    where: { id: staleJob.id },
    data: {
      status: 'RUNNING',
      attempts: 1,
      lockedBy: 'dead-worker',
      lockedAt: threeMinutesAgo,
      heartbeatAt: threeMinutesAgo,
    },
  });

  const reclaimedOutcome = await processNextJob({ workerId: 'worker-recovery', staleLockSeconds: 120 });
  assert.ok(reclaimedOutcome);
  assert.equal(reclaimedOutcome.jobId, staleJob.id);
  assert.equal(reclaimedOutcome.status, 'SUCCEEDED');
  assert.equal(runs, 1);

  // 3. Retry with backoff up to maxAttempts -> FAILED + onFailed callback invoked
  const failJob = await prisma.$transaction((tx) =>
    enqueueJob(tx, { type: 'DUMMY_JOB', payload: { shouldFail: true }, maxAttempts: 2 })
  );

  const try1 = await processNextJob({ workerId: 'worker-retry', backoffBaseSeconds: 0 });
  assert.equal(try1.jobId, failJob.id);
  assert.equal(try1.status, 'RETRY_SCHEDULED');
  assert.equal(onFailedCalled, false);

  // Ensure runAfter is immediately eligible
  await prisma.backgroundJob.update({
    where: { id: failJob.id },
    data: { runAfter: new Date(Date.now() - 1000) },
  });

  const try2 = await processNextJob({ workerId: 'worker-retry', backoffBaseSeconds: 0 });
  assert.equal(try2.jobId, failJob.id);
  assert.equal(try2.status, 'FAILED');
  assert.equal(onFailedCalled, true);

  const finalRow = await prisma.backgroundJob.findUnique({ where: { id: failJob.id } });
  assert.equal(finalRow.attempts, 2);
  assert.equal(finalRow.status, 'FAILED');
  assert.match(finalRow.lastError, /Forced error attempt 2/);
});
