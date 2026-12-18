const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const {
  parseCalendarDate,
  formatCalendarDate,
  getTodayIstDateString,
  getFiscalYearBounds,
} = require('../../utils/dates');
const { logActivity } = require('../activity.service');

function serializeFy(fy) {
  if (!fy) return null;
  return {
    id: fy.id,
    label: fy.label,
    startDate: formatCalendarDate(fy.startDate),
    endDate: formatCalendarDate(fy.endDate),
    isClosed: fy.isClosed,
    closedById: fy.closedById || null,
    closedAt: fy.closedAt || null,
    closingNote: fy.closingNote || null,
    closingEntryId: fy.closingEntryId || null,
    createdAt: fy.createdAt,
    updatedAt: fy.updatedAt,
  };
}

function serializeAccountingSettings(row) {
  if (!row) return null;
  return {
    id: row.id,
    lockDate: row.lockDate ? formatCalendarDate(row.lockDate) : null,
    openingBalanceAccountId: row.openingBalanceAccountId,
    roundOffAccountId: row.roundOffAccountId,
    openingBalancesPostedAt: row.openingBalancesPostedAt,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

async function listFinancialYears() {
  const rows = await prisma.financialYear.findMany({
    orderBy: [{ startDate: 'asc' }],
  });
  return rows.map(serializeFy);
}

async function createFinancialYear(data = {}, { actorUserId, ip = null, requestId = null }) {
  const created = await prisma.$transaction(async (tx) => {
    let label = data.label ? String(data.label).trim() : null;
    let startDate = data.startDate ? parseCalendarDate(data.startDate) : null;
    let endDate = data.endDate ? parseCalendarDate(data.endDate) : null;

    if (!startDate && !endDate && !label) {
      const latest = await tx.financialYear.findFirst({
        orderBy: [{ endDate: 'desc' }],
      });
      const opSetting = await tx.appSetting.findUnique({ where: { key: 'operations' } });
      const fyStartMonth = opSetting?.value?.financialYearStartMonth || 4;
      const refDate = latest
        ? new Date(latest.endDate.getTime() + 2 * 24 * 60 * 60 * 1000)
        : new Date();
      const bounds = getFiscalYearBounds(refDate, fyStartMonth);
      label = bounds.label;
      startDate = bounds.startDate;
      endDate = bounds.endDate;
    }

    if (!label || !startDate || !endDate) {
      throw new AppError('VALIDATION_ERROR', 'Provide label, startDate, and endDate (YYYY-MM-DD), or omit all to auto-create the next financial year');
    }
    if (startDate >= endDate) {
      throw new AppError('VALIDATION_ERROR', 'Financial year startDate must be before endDate', [
        { field: 'endDate', message: 'endDate must be after startDate' },
      ]);
    }

    const dupLabel = await tx.financialYear.findUnique({ where: { label } });
    if (dupLabel) {
      throw new AppError('CONFLICT', `Financial year "${label}" already exists`);
    }

    const overlap = await tx.financialYear.findFirst({
      where: {
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
    });
    if (overlap) {
      throw new AppError('CONFLICT', `Dates overlap existing financial year "${overlap.label}"`);
    }

    const fy = await tx.financialYear.create({
      data: {
        label,
        startDate,
        endDate,
        isClosed: false,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'FINANCIAL_YEAR_CREATED',
      entityType: 'financial_year',
      entityId: fy.id,
      after: {
        label: fy.label,
        startDate: formatCalendarDate(fy.startDate),
        endDate: formatCalendarDate(fy.endDate),
      },
      ip,
      requestId,
    });

    return fy;
  });

  return serializeFy(created);
}

async function getAccountingSettings() {
  const row = await prisma.accountingSetting.findUnique({
    where: { singletonKey: 'DEFAULT' },
  });
  return serializeAccountingSettings(row);
}

async function updateLockDate({ lockDate }, { actorUserId, ip = null, requestId = null }) {
  let parsedLockDate = null;
  if (lockDate !== null && lockDate !== undefined && String(lockDate).trim() !== '') {
    const str = String(lockDate).trim();
    parsedLockDate = parseCalendarDate(str);
    if (!parsedLockDate) {
      throw new AppError('VALIDATION_ERROR', 'lockDate must be a valid YYYY-MM-DD date or null', [
        { field: 'lockDate', message: 'Expected YYYY-MM-DD or null' },
      ]);
    }
    const todayStr = getTodayIstDateString();
    if (str > todayStr) {
      throw new AppError('VALIDATION_ERROR', `Lock date cannot be in the future beyond today (${todayStr})`, [
        { field: 'lockDate', message: `Must not exceed ${todayStr}` },
      ]);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.accountingSetting.findUnique({
      where: { singletonKey: 'DEFAULT' },
    });
    if (!existing) {
      throw new AppError('INTERNAL', 'Accounting settings not initialized; run seed');
    }

    const saved = await tx.accountingSetting.update({
      where: { id: existing.id },
      data: {
        lockDate: parsedLockDate,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'LOCK_DATE_UPDATED',
      entityType: 'accounting_settings',
      entityId: saved.id,
      before: { lockDate: existing.lockDate ? formatCalendarDate(existing.lockDate) : null },
      after: { lockDate: saved.lockDate ? formatCalendarDate(saved.lockDate) : null },
      ip,
      requestId,
    });

    return saved;
  });

  return serializeAccountingSettings(updated);
}

async function resolveOpenFinancialYearAndCheckLock(tx, entryDate, options = {}) {
  const { allowLockedDateForClosing = false } = options;
  const parsedDate = parseCalendarDate(entryDate);
  if (!parsedDate) {
    throw new AppError('VALIDATION_ERROR', 'entryDate must be a valid YYYY-MM-DD calendar date', [
      { field: 'entryDate', message: 'Expected YYYY-MM-DD' },
    ]);
  }

  const dateStr = formatCalendarDate(parsedDate);
  const settings = await tx.accountingSetting.findUnique({
    where: { singletonKey: 'DEFAULT' },
  });

  if (settings?.lockDate && !allowLockedDateForClosing) {
    const lockStr = formatCalendarDate(settings.lockDate);
    if (dateStr <= lockStr) {
      throw new AppError('PERIOD_LOCKED', `Posting is locked on or before ${lockStr} (attempted ${dateStr})`);
    }
  }

  const fy = await tx.financialYear.findFirst({
    where: {
      startDate: { lte: parsedDate },
      endDate: { gte: parsedDate },
    },
  });

  if (!fy) {
    throw new AppError('NO_FINANCIAL_YEAR', `No financial year configured covering ${dateStr}`);
  }
  if (fy.isClosed) {
    throw new AppError('PERIOD_LOCKED', `Financial year ${fy.label} is closed`);
  }

  return { fy, settings, parsedDate, dateStr };
}

module.exports = {
  listFinancialYears,
  createFinancialYear,
  getAccountingSettings,
  updateLockDate,
  resolveOpenFinancialYearAndCheckLock,
  serializeFy,
  serializeAccountingSettings,
};
