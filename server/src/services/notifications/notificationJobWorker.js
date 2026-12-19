const { prisma } = require('../../lib/prisma');
const { registerJobHandler, enqueueJob } = require('../jobs/jobQueueService');
const { dispatchPendingEvents, purgeExpiredNotifications } = require('./notificationService');
const { runApprovalReminders } = require('../approvals/approvalInsightService');

const NOTIFICATION_DISPATCH_JOB = 'NOTIFICATION_DISPATCH';
const NOTIFICATION_RETENTION_JOB = 'NOTIFICATION_RETENTION';
const APPROVAL_REMINDER_JOB = 'APPROVAL_REMINDER';

async function scheduleNextJob(type, delayMs) {
  const existing = await prisma.backgroundJob.findFirst({
    where: { type, status: { in: ['QUEUED', 'RUNNING'] } },
    select: { id: true },
  });
  if (!existing) {
    await enqueueJob(prisma, {
      type,
      payload: {},
      runAfter: new Date(Date.now() + delayMs),
    });
  }
}

registerJobHandler(NOTIFICATION_DISPATCH_JOB, async () => {
  const res = await dispatchPendingEvents({ batchSize: 50 });
  await scheduleNextJob(NOTIFICATION_DISPATCH_JOB, 15 * 1000).catch(() => {});
  return res;
});

registerJobHandler(NOTIFICATION_RETENTION_JOB, async () => {
  const res = await purgeExpiredNotifications();
  await scheduleNextJob(NOTIFICATION_RETENTION_JOB, 24 * 60 * 60 * 1000).catch(() => {});
  return res;
});

registerJobHandler(APPROVAL_REMINDER_JOB, async () => {
  const res = await runApprovalReminders();
  await scheduleNextJob(APPROVAL_REMINDER_JOB, 60 * 60 * 1000).catch(() => {});
  return res;
});

async function ensureRecurringNotificationJobs() {
  await scheduleNextJob(NOTIFICATION_DISPATCH_JOB, 5 * 1000);
  await scheduleNextJob(NOTIFICATION_RETENTION_JOB, 60 * 60 * 1000);
  await scheduleNextJob(APPROVAL_REMINDER_JOB, 60 * 1000);
}

module.exports = {
  NOTIFICATION_DISPATCH_JOB,
  NOTIFICATION_RETENTION_JOB,
  APPROVAL_REMINDER_JOB,
  ensureRecurringNotificationJobs,
};
