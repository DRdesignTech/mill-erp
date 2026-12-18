const { prisma } = require('../../lib/prisma');
const { formatCalendarDate, parseCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { registerJobHandler, enqueueJob } = require('../jobs/jobQueueService');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const {
  PARSE_BANK_STATEMENT_JOB,
  getBankSettings,
  processBankStatementParse,
  registerPdfStatementExtractor,
} = require('./bankImportService');
const { parseBankStatementPdf } = require('./pdfStatementParser');

registerPdfStatementExtractor(parseBankStatementPdf);
const {
  MATCH_STATEMENT_JOB,
  runMatchingForStatement,
} = require('./matchingService');

const BANK_UNMATCHED_AGING_JOB = 'BANK_UNMATCHED_AGING';

async function scheduleNextRecurringBankAgingJob(intervalMinutes = 1440) {
  const mins = Math.max(1, Number(intervalMinutes || 1440));
  const pending = await prisma.backgroundJob.findFirst({
    where: { type: BANK_UNMATCHED_AGING_JOB, status: { in: ['QUEUED', 'RUNNING'] } },
    select: { id: true },
  });
  if (pending) return pending;

  return enqueueJob(prisma, {
    type: BANK_UNMATCHED_AGING_JOB,
    payload: { scheduled: true, intervalMinutes: mins },
    runAfter: new Date(Date.now() + mins * 60 * 1000),
    maxAttempts: 3,
  });
}

async function runBankUnmatchedAgingCheck({ asOfDate = null } = {}) {
  const bankCfg = await getBankSettings();
  const alertDays = Number(bankCfg.unmatchedAlertDays ?? 7);
  const todayStr = asOfDate || getTodayIstDateString();
  const todayDate = parseCalendarDate(todayStr);
  const cutoffDate = new Date(todayDate.getTime() - alertDays * 86400000);
  const cutoffStr = formatCalendarDate(cutoffDate);

  const agingRows = await prisma.bankStatementRow.findMany({
    where: {
      txnDate: { lte: cutoffDate },
      matchStatus: { in: ['UNMATCHED', 'SUGGESTED', 'VOUCHER_CREATED'] },
      isDuplicateRow: false,
      statement: { status: { notIn: ['DISCARDED', 'FAILED', 'NEEDS_MAPPING'] } },
    },
    select: {
      id: true,
      statementId: true,
      txnDate: true,
      direction: true,
      statement: { select: { companyBankAccountId: true, statementNumber: true } },
    },
    take: 500,
  });

  if (agingRows.length === 0) {
    return { asOfDate: todayStr, cutoffDate: cutoffStr, alertedAccounts: 0, totalAgedRows: 0 };
  }

  const byAccount = new Map();
  for (const r of agingRows) {
    const acctId = r.statement.companyBankAccountId;
    if (!byAccount.has(acctId)) byAccount.set(acctId, []);
    byAccount.get(acctId).push(r);
  }

  let alertedAccounts = 0;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('BANK_UNMATCHED_AGING'))`;

    const existingToday = await tx.domainEvent.findMany({
      where: {
        type: DOMAIN_EVENT_TYPES.BANK_UNMATCHED_AGING_ALERT,
        entityType: 'COMPANY_BANK_ACCOUNT',
      },
      select: { entityId: true, payload: true },
    });
    const sentSet = new Set(existingToday.map((e) => `${e.entityId}:${e.payload?.asOfDate}`));

    for (const [acctId, rows] of byAccount.entries()) {
      const key = `${acctId}:${todayStr}`;
      if (sentSet.has(key)) continue;

      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.BANK_UNMATCHED_AGING_ALERT,
        entityType: 'COMPANY_BANK_ACCOUNT',
        entityId: acctId,
        payload: {
          companyBankAccountId: acctId,
          asOfDate: todayStr,
          thresholdDays: alertDays,
          unmatchedRowCount: rows.length,
        },
      });
      sentSet.add(key);
      alertedAccounts += 1;
    }
  });

  return {
    asOfDate: todayStr,
    cutoffDate: cutoffStr,
    alertedAccounts,
    totalAgedRows: agingRows.length,
  };
}

registerJobHandler(PARSE_BANK_STATEMENT_JOB, async (job) => {
  const { statementId } = job.payload || {};
  const stmt = await processBankStatementParse(statementId);
  if (stmt.status === 'READY_FOR_MATCHING') {
    await enqueueJob(prisma, {
      type: MATCH_STATEMENT_JOB,
      payload: { statementId },
      maxAttempts: 3,
    });
  }
  return { statementId, status: stmt.status, totalRows: stmt.totalRows };
});

registerJobHandler(MATCH_STATEMENT_JOB, async (job) => {
  const { statementId, actorUserId = null } = job.payload || {};
  return runMatchingForStatement(statementId, { actorUserId });
});

registerJobHandler(BANK_UNMATCHED_AGING_JOB, async (job) => {
  const result = await runBankUnmatchedAgingCheck({ asOfDate: job.payload?.asOfDate || null });
  if (job.payload?.scheduled) {
    await scheduleNextRecurringBankAgingJob(job.payload?.intervalMinutes || 1440);
  }
  return result;
});

async function ensureRecurringBankJobs() {
  return scheduleNextRecurringBankAgingJob(1440);
}

module.exports = {
  BANK_UNMATCHED_AGING_JOB,
  runBankUnmatchedAgingCheck,
  ensureRecurringBankJobs,
};
