const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveAccountByCode } = require('./accountResolver');
const { postEntry, reverseEntry } = require('./postingService');
const { serializeFy } = require('./financialYearService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

async function collectPendingDocumentCountsInRange(tx, startDate, endDate) {
  const [
    purchases,
    purchaseReturns,
    salesInvoices,
    salesReturns,
    receipts,
    payments,
    expenses,
    adjustmentNotes,
    stockDocuments,
    pickups,
  ] = await Promise.all([
    tx.purchase.count({ where: { purchaseDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.purchaseReturn.count({ where: { returnDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.salesInvoice.count({ where: { invoiceDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.salesReturn.count({ where: { returnDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.receipt.count({ where: { receiptDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.payment.count({ where: { paymentDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.expense.count({ where: { expenseDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.adjustmentNote.count({ where: { noteDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.stockDocument.count({ where: { documentDate: { gte: startDate, lte: endDate }, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    tx.pickup.count({ where: { pickupDate: { gte: startDate, lte: endDate }, status: { in: ['PENDING', 'PICKED_UP', 'IN_TRANSIT'] } } }),
  ]);

  const counts = {
    purchases,
    purchaseReturns,
    salesInvoices,
    salesReturns,
    receipts,
    payments,
    expenses,
    adjustmentNotes,
    stockDocuments,
    pickups,
  };
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { total, counts };
}

/**
 * Year-end closing: verifies all 5 preconditions atomically and posts single CLOSING entry.
 */
async function closeFinancialYear(fyId, { note = null } = {}, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`FY_CLOSE:${fyId}`}))`;

    const fy = await tx.financialYear.findUnique({ where: { id: fyId } });
    if (!fy) {
      throw new AppError('NOT_FOUND', 'Financial year not found');
    }
    if (fy.isClosed) {
      throw new AppError('INVALID_STATE_TRANSITION', `Financial year ${fy.label} is already closed`);
    }

    const startStr = formatCalendarDate(fy.startDate);
    const endStr = formatCalendarDate(fy.endDate);

    // 1. All prior financial years must be closed
    const openPreviousFy = await tx.financialYear.findFirst({
      where: {
        endDate: { lt: fy.startDate },
        isClosed: false,
      },
      orderBy: { endDate: 'desc' },
    });
    if (openPreviousFy) {
      throw new AppError(
        'PREVIOUS_YEAR_NOT_CLOSED',
        `Previous financial year "${openPreviousFy.label}" must be closed before closing "${fy.label}"`,
        null,
        null,
        { previousFinancialYearId: openPreviousFy.id, label: openPreviousFy.label }
      );
    }

    // 2. Period lock date must cover fy.endDate
    const settings = await tx.accountingSetting.findUnique({ where: { singletonKey: 'DEFAULT' } });
    const lockStr = settings?.lockDate ? formatCalendarDate(settings.lockDate) : null;
    if (!lockStr || lockStr < endStr) {
      throw new AppError(
        'LOCK_DATE_BEFORE_YEAR_END',
        `Books lock date (${lockStr || 'not set'}) must be on or after year end (${endStr}) before closing ${fy.label}`,
        null,
        null,
        { lockDate: lockStr, yearEndDate: endStr }
      );
    }

    // 3. Trial Balance up to fy.endDate must balance to 0.00
    const tbDiffRows = await tx.$queryRaw`
      SELECT
        COALESCE(SUM(jl."debit"), 0)::text AS sum_debit,
        COALESCE(SUM(jl."credit"), 0)::text AS sum_credit
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      WHERE je."entry_date" <= ${fy.endDate}::date
    `;
    const sumDr = toDecimal(tbDiffRows[0]?.sum_debit || '0').toDecimalPlaces(2);
    const sumCr = toDecimal(tbDiffRows[0]?.sum_credit || '0').toDecimalPlaces(2);
    if (!sumDr.equals(sumCr)) {
      throw new AppError(
        'TRIAL_BALANCE_NOT_ZERO',
        `Trial balance as on ${endStr} is out of balance by ${formatMoney(sumDr.minus(sumCr).abs())}`
      );
    }

    // 4. Closing stock valuation must exist on fy.endDate
    const closingValuation = await tx.stockValuation.findFirst({
      where: {
        asOnDate: fy.endDate,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!closingValuation) {
      throw new AppError(
        'STOCK_NOT_VALUED',
        `No finalized stock valuation found on year-end date ${endStr} for financial year ${fy.label}`
      );
    }

    // 5. No DRAFT / PENDING_APPROVAL / in-flight documents inside [startDate, endDate]
    const pending = await collectPendingDocumentCountsInRange(tx, fy.startDate, fy.endDate);
    if (pending.total > 0) {
      throw new AppError(
        'PENDING_DOCUMENTS_IN_YEAR',
        `Cannot close ${fy.label}: ${pending.total} draft/pending document(s) remain inside ${startStr}..${endStr}`,
        null,
        null,
        { counts: pending.counts, totalPending: pending.total }
      );
    }

    // Gather all INCOME & EXPENSE net balances <= fy.endDate (including any prior years if any, normally 0 because prior years are closed)
    // and 1200 Stock in Hand ledger balance <= fy.endDate
    const balanceRows = await tx.$queryRaw`
      SELECT
        a."id" AS account_id,
        a."code" AS account_code,
        a."name" AS account_name,
        ag."nature" AS group_nature,
        COALESCE(SUM(jl."debit"), 0)::text AS sum_debit,
        COALESCE(SUM(jl."credit"), 0)::text AS sum_credit
      FROM "accounts" a
      JOIN "account_groups" ag ON ag."id" = a."group_id"
      LEFT JOIN "journal_lines" jl ON jl."account_id" = a."id"
      LEFT JOIN "journal_entries" je ON je."id" = jl."entry_id" AND je."entry_date" <= ${fy.endDate}::date
      WHERE ag."nature" IN ('INCOME', 'EXPENSE')
         OR a."code" = ${SYSTEM_ACCOUNT_CODES.STOCK_IN_HAND}
      GROUP BY a."id", a."code", a."name", ag."nature"
      ORDER BY a."code" ASC
    `;

    const closingLines = [];
    let totalClosingDebits = new Decimal(0);
    let totalClosingCredits = new Decimal(0);
    let ledgerStockBal = new Decimal(0);

    for (const r of balanceRows) {
      const dr = toDecimal(r.sum_debit).toDecimalPlaces(2);
      const cr = toDecimal(r.sum_credit).toDecimalPlaces(2);

      if (r.account_code === SYSTEM_ACCOUNT_CODES.STOCK_IN_HAND) {
        ledgerStockBal = dr.minus(cr).toDecimalPlaces(2);
        continue;
      }

      const netDr = dr.minus(cr).toDecimalPlaces(2);
      if (netDr.isZero()) continue;

      if (netDr.gt(0)) {
        // Account has debit balance -> credit to zero it out
        closingLines.push({
          accountId: r.account_id,
          debit: '0.00',
          credit: formatMoney(netDr),
          narration: `Year-end closing transfer (${fy.label}): ${r.account_name}`,
        });
        totalClosingCredits = totalClosingCredits.plus(netDr);
      } else {
        // Account has credit balance -> debit to zero it out
        const amt = netDr.abs();
        closingLines.push({
          accountId: r.account_id,
          debit: formatMoney(amt),
          credit: '0.00',
          narration: `Year-end closing transfer (${fy.label}): ${r.account_name}`,
        });
        totalClosingDebits = totalClosingDebits.plus(amt);
      }
    }

    // Bring 1200 Stock in Hand ledger balance to Closing Valuation so next FY opens with exact Closing Stock
    const valuationTotal = toDecimal(closingValuation.totalValue).toDecimalPlaces(2);
    const stockDelta = valuationTotal.minus(ledgerStockBal).toDecimalPlaces(2);
    if (!stockDelta.isZero()) {
      const stockAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.STOCK_IN_HAND);
      if (stockDelta.gt(0)) {
        closingLines.push({
          accountId: stockAcc.id,
          debit: formatMoney(stockDelta),
          credit: '0.00',
          narration: `Closing stock valuation adjustment (${fy.label})`,
        });
        totalClosingDebits = totalClosingDebits.plus(stockDelta);
      } else {
        const amt = stockDelta.abs();
        closingLines.push({
          accountId: stockAcc.id,
          debit: '0.00',
          credit: formatMoney(amt),
          narration: `Closing stock valuation adjustment (${fy.label})`,
        });
        totalClosingCredits = totalClosingCredits.plus(amt);
      }
    }

    const netProfitOrLoss = totalClosingDebits.minus(totalClosingCredits).toDecimalPlaces(2);
    if (!netProfitOrLoss.isZero()) {
      const retainedAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.RETAINED_EARNINGS);
      if (netProfitOrLoss.gt(0)) {
        closingLines.push({
          accountId: retainedAcc.id,
          debit: '0.00',
          credit: formatMoney(netProfitOrLoss),
          narration: `Net profit transferred to Retained Earnings (${fy.label})`,
        });
      } else {
        closingLines.push({
          accountId: retainedAcc.id,
          debit: formatMoney(netProfitOrLoss.abs()),
          credit: '0.00',
          narration: `Net loss transferred to Retained Earnings (${fy.label})`,
        });
      }
    }

    let closingEntry = null;
    if (closingLines.length >= 2) {
      const priorClosingCount = await tx.journalEntry.count({
        where: { voucherType: 'CLOSING', sourceId: fy.id },
      });
      closingEntry = await postEntry(
        tx,
        {
          postingKey: `CLOSING:${fy.id}:v${priorClosingCount + 1}`,
          entryDate: endStr,
          voucherType: 'CLOSING',
          sourceType: 'FINANCIAL_YEAR',
          sourceId: fy.id,
          sourceNumber: fy.label,
          narration: `Year-end closing entry for FY ${fy.label}`,
          lines: closingLines,
          postedBy: actorUserId,
        },
        {
          isSystemCaller: true,
          allowLockedDateForClosing: true,
          preloadedPeriod: { fy, parsedDate: fy.endDate, dateStr: endStr, settings },
          ip,
          requestId,
        }
      );
    }

    const trimmedNote = note && String(note).trim() ? String(note).trim() : null;
    const updatedFy = await tx.financialYear.update({
      where: { id: fy.id },
      data: {
        isClosed: true,
        ...(actorUserId ? { closedBy: { connect: { id: actorUserId } } } : {}),
        closedAt: new Date(),
        closingNote: trimmedNote,
        ...(closingEntry?.id ? { closingEntry: { connect: { id: closingEntry.id } } } : {}),
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'FINANCIAL_YEAR_CLOSED',
      entityType: 'financial_year',
      entityId: fy.id,
      before: { isClosed: false },
      after: {
        isClosed: true,
        label: fy.label,
        closingEntryId: closingEntry?.id || null,
        netProfit: formatMoney(netProfitOrLoss),
        closingStockValue: formatMoney(valuationTotal),
      },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.FINANCIAL_YEAR_CLOSED,
      entityType: 'FINANCIAL_YEAR',
      entityId: fy.id,
      payload: {
        financialYearId: fy.id,
        label: fy.label,
        closingEntryId: closingEntry?.id || null,
        netProfit: formatMoney(netProfitOrLoss),
        closingStockValue: formatMoney(valuationTotal),
      },
    });

    return {
      financialYear: serializeFy(updatedFy),
      closingEntry,
      summary: {
        netProfit: formatMoney(netProfitOrLoss),
        closingStockValue: formatMoney(valuationTotal),
        stockAdjustment: formatMoney(stockDelta),
      },
    };
  }, TX_OPTS);
}

/**
 * Reopen a closed financial year (Owner only via year.reopen), reversing its CLOSING journal entry.
 */
async function reopenFinancialYear(fyId, { reason }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 5) {
    throw new AppError('VALIDATION_ERROR', 'Reopen reason (min 5 characters) is required', [
      { field: 'reason', message: 'Reopen reason (min 5 characters) is required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`FY_CLOSE:${fyId}`}))`;

    const fy = await tx.financialYear.findUnique({ where: { id: fyId } });
    if (!fy) {
      throw new AppError('NOT_FOUND', 'Financial year not found');
    }
    if (!fy.isClosed) {
      throw new AppError('INVALID_STATE_TRANSITION', `Financial year ${fy.label} is not closed`);
    }

    const closedLaterFy = await tx.financialYear.findFirst({
      where: {
        startDate: { gt: fy.endDate },
        isClosed: true,
      },
      orderBy: { startDate: 'asc' },
    });
    if (closedLaterFy) {
      throw new AppError(
        'LATER_YEAR_CLOSED',
        `Cannot reopen "${fy.label}" while later financial year "${closedLaterFy.label}" is closed; reopen later years first`,
        null,
        null,
        { laterFinancialYearId: closedLaterFy.id, label: closedLaterFy.label }
      );
    }

    const prevClosingEntryId = fy.closingEntryId;

    // Mark open inside tx BEFORE reversing so resolveOpenFinancialYearAndCheckLock sees isClosed = false
    const updatedFy = await tx.financialYear.update({
      where: { id: fy.id },
      data: {
        isClosed: false,
        closedBy: { disconnect: true },
        closedAt: null,
        closingNote: null,
        closingEntry: { disconnect: true },
      },
    });

    let reversalEntry = null;
    if (prevClosingEntryId) {
      reversalEntry = await reverseEntry(
        tx,
        {
          entryId: prevClosingEntryId,
          reversalDate: formatCalendarDate(fy.endDate),
          reason: `FY ${fy.label} reopened: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        {
          isSystemCaller: true,
          allowLockedDateForClosing: true,
          ip,
          requestId,
        }
      );
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'FINANCIAL_YEAR_REOPENED',
      entityType: 'financial_year',
      entityId: fy.id,
      before: { isClosed: true, closingEntryId: prevClosingEntryId },
      after: { isClosed: false, reason: trimmedReason, reversalEntryId: reversalEntry?.id || null },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.FINANCIAL_YEAR_REOPENED,
      entityType: 'FINANCIAL_YEAR',
      entityId: fy.id,
      payload: {
        financialYearId: fy.id,
        label: fy.label,
        reason: trimmedReason,
        reversedClosingEntryId: prevClosingEntryId,
        reversalEntryId: reversalEntry?.id || null,
      },
    });

    return {
      financialYear: serializeFy(updatedFy),
      reversalEntry,
    };
  }, TX_OPTS);
}

module.exports = {
  closeFinancialYear,
  reopenFinancialYear,
};
