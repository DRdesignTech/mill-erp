const { prisma } = require('../../lib/prisma');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { registerJobHandler, enqueueJob } = require('../jobs/jobQueueService');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const stockService = require('./stockService');
const thresholdAlertService = require('./thresholdAlertService');

const LOW_STOCK_CHECK_JOB = 'LOW_STOCK_CHECK';
const PICKUP_OVERDUE_JOB = 'PICKUP_OVERDUE';

async function scheduleNextRecurringJob(type, intervalMinutes) {
  const mins = Math.max(1, Number(intervalMinutes || 15));
  const pending = await prisma.backgroundJob.findFirst({
    where: {
      type,
      status: { in: ['QUEUED', 'RUNNING'] },
    },
    select: { id: true },
  });
  if (pending) return pending;

  return enqueueJob(prisma, {
    type,
    payload: { scheduled: true, intervalMinutes: mins },
    runAfter: new Date(Date.now() + mins * 60 * 1000),
    maxAttempts: 3,
  });
}

async function runOverduePickupCheck() {
  const todayStr = getTodayIstDateString();
  const todayDate = parseCalendarDate(todayStr);

  const overduePickups = await prisma.pickup.findMany({
    where: {
      status: { in: ['PENDING', 'PICKED_UP', 'IN_TRANSIT'] },
      expectedDeliveryDate: { lt: todayDate },
    },
    select: {
      id: true,
      pickupNumber: true,
      purchaseId: true,
      vendorId: true,
      warehouseId: true,
      expectedDeliveryDate: true,
      status: true,
      pickupPersonName: true,
    },
  });

  if (overduePickups.length === 0) {
    return { overdueCount: 0, newlyFlaggedCount: 0 };
  }

  let newlyFlaggedCount = 0;
  await prisma.$transaction(async (tx) => {
    const existingEvents = await tx.domainEvent.findMany({
      where: {
        type: DOMAIN_EVENT_TYPES.PICKUP_OVERDUE,
        entityType: 'PICKUP',
        entityId: { in: overduePickups.map((p) => p.id) },
      },
      select: { entityId: true },
    });
    const emittedSet = new Set(existingEvents.map((e) => e.entityId));

    for (const p of overduePickups) {
      if (emittedSet.has(p.id)) continue;
      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.PICKUP_OVERDUE,
        entityType: 'PICKUP',
        entityId: p.id,
        payload: {
          pickupNumber: p.pickupNumber,
          purchaseId: p.purchaseId,
          vendorId: p.vendorId,
          warehouseId: p.warehouseId,
          expectedDeliveryDate: formatCalendarDate(p.expectedDeliveryDate),
          status: p.status,
          pickupPersonName: p.pickupPersonName,
        },
      });
      newlyFlaggedCount += 1;
    }
  });

  return {
    overdueCount: overduePickups.length,
    newlyFlaggedCount,
  };
}

registerJobHandler(LOW_STOCK_CHECK_JOB, async () => {
  const result = await thresholdAlertService.runLowStockCheck();
  const settings = await stockService.getInventorySettings(prisma);
  await scheduleNextRecurringJob(LOW_STOCK_CHECK_JOB, settings.inventory.lowStockCheckIntervalMinutes || 15);
  return result;
});

registerJobHandler(PICKUP_OVERDUE_JOB, async () => {
  const result = await runOverduePickupCheck();
  const settings = await stockService.getInventorySettings(prisma);
  await scheduleNextRecurringJob(PICKUP_OVERDUE_JOB, settings.inventory.overdueCheckIntervalMinutes || 60);
  return result;
});

async function ensureRecurringInventoryJobs() {
  const settings = await stockService.getInventorySettings(prisma);
  await scheduleNextRecurringJob(LOW_STOCK_CHECK_JOB, settings.inventory.lowStockCheckIntervalMinutes || 15);
  await scheduleNextRecurringJob(PICKUP_OVERDUE_JOB, settings.inventory.overdueCheckIntervalMinutes || 60);
}

module.exports = {
  LOW_STOCK_CHECK_JOB,
  PICKUP_OVERDUE_JOB,
  scheduleNextRecurringJob,
  runOverduePickupCheck,
  ensureRecurringInventoryJobs,
};
