const { prisma } = require('../../lib/prisma');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { registerJobHandler, enqueueJob } = require('../jobs/jobQueueService');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');

const FINANCE_OVERDUE_CHECK_JOB = 'FINANCE_OVERDUE_CHECK';

function diffDaysCalendar(laterStr, earlierStr) {
  const a = parseCalendarDate(laterStr);
  const b = parseCalendarDate(earlierStr);
  if (!a || !b) return 0;
  return Math.floor((a.getTime() - b.getTime()) / 86400000);
}

function addDaysStr(dateStr, days) {
  const d = parseCalendarDate(dateStr);
  if (!d) return dateStr;
  return formatCalendarDate(new Date(d.getTime() + Number(days || 0) * 86400000));
}

async function scheduleNextRecurringFinanceJob(intervalMinutes = 1440) {
  const mins = Math.max(1, Number(intervalMinutes || 1440));
  const pending = await prisma.backgroundJob.findFirst({
    where: {
      type: FINANCE_OVERDUE_CHECK_JOB,
      status: { in: ['QUEUED', 'RUNNING'] },
    },
    select: { id: true },
  });
  if (pending) return pending;

  return enqueueJob(prisma, {
    type: FINANCE_OVERDUE_CHECK_JOB,
    payload: { scheduled: true, intervalMinutes: mins },
    runAfter: new Date(Date.now() + mins * 60 * 1000),
    maxAttempts: 3,
  });
}

async function runFinanceOverdueSweep({ asOfDate = null } = {}) {
  const refDateStr = asOfDate || getTodayIstDateString();
  const refDate = parseCalendarDate(refDateStr);
  const finSettingRow = await prisma.appSetting.findUnique({ where: { key: 'finance' } });
  const finCfg = { ...DEFAULT_SETTINGS.finance, ...(finSettingRow?.value || {}) };
  const stages = (Array.isArray(finCfg.overdueStages) ? finCfg.overdueStages : [1, 7, 30])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);

  const [overdueInvoices, openPurchases, purReturnAggs] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: {
        status: 'APPROVED',
        balanceAmount: { gt: '0.00' },
        dueDate: { lt: refDate },
      },
      include: { customer: { select: { id: true, code: true, name: true } } },
    }),
    prisma.purchase.findMany({
      where: {
        status: 'APPROVED',
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
      },
      include: { vendor: { select: { id: true, code: true, name: true, paymentTermsDays: true } } },
    }),
    prisma.purchaseReturn.groupBy({
      by: ['purchaseId'],
      where: { status: 'APPROVED' },
      _sum: { netAmount: true },
    }),
  ]);

  const retMap = new Map(purReturnAggs.map((r) => [r.purchaseId, toDecimal(r._sum.netAmount || 0)]));

  let customerEventsEmitted = 0;
  let vendorEventsEmitted = 0;

  await prisma.$transaction(async (tx) => {
    // Advisory lock serializes concurrent sweeps so duplicate stage events cannot be created
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('FINANCE_OVERDUE_SWEEP'))`;

    // 1. Customer Payment Overdue events
    if (overdueInvoices.length > 0 && stages.length > 0) {
      const existingInvEvents = await tx.domainEvent.findMany({
        where: {
          type: DOMAIN_EVENT_TYPES.CUSTOMER_PAYMENT_OVERDUE,
          entityType: 'SALES_INVOICE',
          entityId: { in: overdueInvoices.map((i) => i.id) },
        },
        select: { entityId: true, payload: true },
      });
      const emittedInvStages = new Set(
        existingInvEvents.map((e) => `${e.entityId}:${e.payload?.stage}`)
      );

      for (const inv of overdueInvoices) {
        const dueStr = formatCalendarDate(inv.dueDate);
        const daysOverdue = diffDaysCalendar(refDateStr, dueStr);
        const matchedStage = [...stages].reverse().find((s) => daysOverdue >= s);
        if (!matchedStage) continue;

        const key = `${inv.id}:${matchedStage}`;
        if (emittedInvStages.has(key)) continue;

        await emitDomainEvent(tx, {
          type: DOMAIN_EVENT_TYPES.CUSTOMER_PAYMENT_OVERDUE,
          entityType: 'SALES_INVOICE',
          entityId: inv.id,
          payload: {
            stage: matchedStage,
            daysOverdue,
            invoiceNumber: inv.invoiceNumber,
            dueDate: dueStr,
            asOfDate: refDateStr,
            customerId: inv.customerId,
            customerName: inv.customer?.name || null,
            balanceAmount: formatMoney(inv.balanceAmount),
          },
        });
        emittedInvStages.add(key);
        customerEventsEmitted += 1;
      }
    }

    // 2. Vendor Payment Due events
    if (openPurchases.length > 0) {
      const existingPurEvents = await tx.domainEvent.findMany({
        where: {
          type: DOMAIN_EVENT_TYPES.VENDOR_PAYMENT_DUE,
          entityType: 'PURCHASE',
          entityId: { in: openPurchases.map((p) => p.id) },
        },
        select: { entityId: true, payload: true },
      });
      const emittedPurStages = new Set(
        existingPurEvents.map((e) => `${e.entityId}:${e.payload?.stage}`)
      );

      const vendorStages = [0, ...stages];
      for (const pur of openPurchases) {
        const retAmt = retMap.get(pur.id) || new Decimal(0);
        const effPayable = Decimal.max(0, toDecimal(pur.netPayable).minus(retAmt)).toDecimalPlaces(2);
        const balanceD = Decimal.max(0, effPayable.minus(toDecimal(pur.paidAmount || 0))).toDecimalPlaces(2);
        if (balanceD.lte(0)) continue;

        const purDateStr = formatCalendarDate(pur.purchaseDate);
        const dueStr = addDaysStr(purDateStr, pur.vendor?.paymentTermsDays || 0);
        const daysPastDue = diffDaysCalendar(refDateStr, dueStr);
        if (daysPastDue < 0) continue;

        const matchedStage = [...vendorStages].reverse().find((s) => daysPastDue >= s);
        if (matchedStage === undefined) continue;

        const key = `${pur.id}:${matchedStage}`;
        if (emittedPurStages.has(key)) continue;

        await emitDomainEvent(tx, {
          type: DOMAIN_EVENT_TYPES.VENDOR_PAYMENT_DUE,
          entityType: 'PURCHASE',
          entityId: pur.id,
          payload: {
            stage: matchedStage,
            daysPastDue,
            voucherNumber: pur.voucherNumber,
            dueDate: dueStr,
            asOfDate: refDateStr,
            vendorId: pur.vendorId,
            vendorName: pur.vendor?.name || null,
            balancePayable: formatMoney(balanceD),
          },
        });
        emittedPurStages.add(key);
        vendorEventsEmitted += 1;
      }
    }
  });

  return {
    asOfDate: refDateStr,
    customerEventsEmitted,
    vendorEventsEmitted,
  };
}

registerJobHandler(FINANCE_OVERDUE_CHECK_JOB, async (job) => {
  const result = await runFinanceOverdueSweep({ asOfDate: job.payload?.asOfDate || null });
  if (job.payload?.scheduled) {
    await scheduleNextRecurringFinanceJob(job.payload?.intervalMinutes || 1440);
  }
  return result;
});

async function ensureRecurringFinanceJobs() {
  return scheduleNextRecurringFinanceJob(1440);
}

module.exports = {
  FINANCE_OVERDUE_CHECK_JOB,
  runFinanceOverdueSweep,
  ensureRecurringFinanceJobs,
};
