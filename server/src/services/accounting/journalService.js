const crypto = require('crypto');
const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parsePagination } = require('../../utils/pagination');
const { parseCalendarDate } = require('../../utils/dates');
const { parseMoneyStrict, formatMoney } = require('../../utils/money');
const { SYSTEM_ACCOUNT_CODES, BANK_GROUP_CODE } = require('../../utils/defaultChartOfAccounts');
const { resolveAccountById, resolveAccountByCode } = require('./accountResolver');
const { postEntry, reverseEntry, serializeJournalEntry, ENTRY_INCLUDE } = require('./postingService');

/**
 * Approval workflow hook for manual journals/contras.
 * Returns false in M2; M3 will integrate the configurable approval engine.
 */
function requiresApproval(_voucher) {
  return false;
}

function isCashOrBankAccount(account) {
  return (
    account.code === SYSTEM_ACCOUNT_CODES.CASH_IN_HAND ||
    account.group?.code === BANK_GROUP_CODE ||
    Boolean(account.companyBankAccountId)
  );
}

async function createManualVoucher(data, { actorUserId, canControlManual = false, ip = null, requestId = null }) {
  const voucherType = data.voucherType || 'MANUAL_JOURNAL';
  if (voucherType !== 'MANUAL_JOURNAL' && voucherType !== 'CONTRA') {
    throw new AppError('VALIDATION_ERROR', 'Manual endpoint only accepts MANUAL_JOURNAL or CONTRA');
  }

  return prisma.$transaction(async (tx) => {
    if (voucherType === 'CONTRA') {
      if (!Array.isArray(data.lines) || data.lines.length !== 2) {
        throw new AppError('VALIDATION_ERROR', 'CONTRA voucher must have exactly 2 lines (Cash/Bank only)');
      }
      const resolvedAccounts = [];
      for (let i = 0; i < 2; i++) {
        const line = data.lines[i];
        const acc = line.accountId
          ? await resolveAccountById(tx, line.accountId)
          : await resolveAccountByCode(tx, line.accountCode);
        if (!isCashOrBankAccount(acc)) {
          throw new AppError(
            'ACCOUNT_NOT_POSTABLE',
            `CONTRA voucher is limited to Cash and Bank accounts (line ${i + 1}: ${acc.code} ${acc.name})`
          );
        }
        resolvedAccounts.push(acc);
      }
      if (resolvedAccounts[0].id === resolvedAccounts[1].id) {
        throw new AppError('VALIDATION_ERROR', 'CONTRA voucher debit and credit accounts must be different');
      }
    }

    const seriesCode = voucherType === 'CONTRA' ? 'CV' : 'JV';
    const postingKey = data.postingKey || `${seriesCode}:${crypto.randomUUID()}`;

    const entry = await postEntry(
      tx,
      {
        postingKey,
        entryDate: data.entryDate,
        voucherType,
        sourceType: voucherType,
        sourceSeriesCode: seriesCode,
        narration: data.narration,
        lines: data.lines,
        postedBy: actorUserId,
      },
      {
        isSystemCaller: false,
        allowControlManual: canControlManual,
        ip,
        requestId,
      }
    );

    return {
      ...entry,
      requiresApproval: requiresApproval(entry),
    };
  }, { maxWait: 10000, timeout: 30000 });
}

async function listJournalEntries(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['entryDate', 'entryNumber', 'totalAmount', 'postedAt'],
    '-entryDate'
  );

  const where = {};
  if (query.voucherType) where.voucherType = query.voucherType;
  if (query.sourceType) where.sourceType = query.sourceType;
  if (query.sourceId) where.sourceId = query.sourceId;

  if (query.from || query.to) {
    where.entryDate = {};
    if (query.from) {
      const d = parseCalendarDate(query.from);
      if (!d) throw new AppError('VALIDATION_ERROR', 'Invalid from date (YYYY-MM-DD)');
      where.entryDate.gte = d;
    }
    if (query.to) {
      const d = parseCalendarDate(query.to);
      if (!d) throw new AppError('VALIDATION_ERROR', 'Invalid to date (YYYY-MM-DD)');
      where.entryDate.lte = d;
    }
  }

  if (query.minAmount !== undefined && query.minAmount !== '') {
    const min = parseMoneyStrict(query.minAmount, { allowZero: true, maxPlaces: 2 });
    if (min === null) throw new AppError('VALIDATION_ERROR', 'Invalid minAmount');
    where.totalAmount = { ...(where.totalAmount || {}), gte: formatMoney(min) };
  }
  if (query.maxAmount !== undefined && query.maxAmount !== '') {
    const max = parseMoneyStrict(query.maxAmount, { allowZero: true, maxPlaces: 2 });
    if (max === null) throw new AppError('VALIDATION_ERROR', 'Invalid maxAmount');
    where.totalAmount = { ...(where.totalAmount || {}), lte: formatMoney(max) };
  }

  if (query.accountId || query.partyId) {
    where.lines = {
      some: {
        ...(query.accountId ? { accountId: query.accountId } : {}),
        ...(query.partyId ? { partyId: query.partyId } : {}),
      },
    };
  }

  if (q) {
    where.OR = [
      { entryNumber: { contains: q, mode: 'insensitive' } },
      { sourceNumber: { contains: q, mode: 'insensitive' } },
      { narration: { contains: q, mode: 'insensitive' } },
    ];
  }

  const secondaryOrder = Array.isArray(orderBy) ? orderBy : [orderBy, { postedAt: 'desc' }];

  const [items, total] = await Promise.all([
    prisma.journalEntry.findMany({
      where,
      skip,
      take,
      orderBy: secondaryOrder,
      include: ENTRY_INCLUDE,
    }),
    prisma.journalEntry.count({ where }),
  ]);

  return {
    items: items.map(serializeJournalEntry),
    meta: { page, pageSize, total },
  };
}

async function getJournalEntryById(id) {
  const entry = await prisma.journalEntry.findUnique({
    where: { id },
    include: ENTRY_INCLUDE,
  });
  if (!entry) {
    throw new AppError('NOT_FOUND', 'Journal entry not found');
  }
  return serializeJournalEntry(entry);
}

async function reverseJournalEntry(id, { reversalDate, reason }, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(
    (tx) =>
      reverseEntry(
        tx,
        {
          entryId: id,
          reversalDate,
          reason,
          postedBy: actorUserId,
        },
        { ip, requestId }
      ),
    { maxWait: 10000, timeout: 30000 }
  );
}

module.exports = {
  requiresApproval,
  createManualVoucher,
  listJournalEntries,
  getJournalEntryById,
  reverseJournalEntry,
};
