const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, roundHalfUp, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const postingService = require('../accounting/postingService');
const { buildSalesReturnPostingLines } = require('../accounting/postingRules/salesReturnPostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const stockService = require('../inventory/stockService');
const { formatQty } = require('../purchases/purchaseCalculator');
const { computeWeightKg } = require('./gstCalculator');
const settlementService = require('../finance/settlementService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

settlementService.registerSourceHandler('SALES_RETURN', {
  lockAndLoad: async (tx, id) => {
    const rows = await tx.$queryRaw`
      SELECT "id", "return_number", "customer_id", "total_amount", "status"
      FROM "sales_returns"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (!rows || rows.length === 0) throw new AppError('NOT_FOUND', 'Sales return not found');
    const sr = rows[0];
    return {
      id: sr.id,
      number: sr.return_number,
      partyId: sr.customer_id,
      totalAmount: toDecimal(sr.total_amount),
      status: sr.status,
    };
  },
  refresh: async (tx, id) => {
    const sr = await tx.salesReturn.findUnique({ where: { id }, select: { id: true, totalAmount: true } });
    if (!sr) return null;
    const agg = await tx.settlement.aggregate({
      where: { sourceType: 'SALES_RETURN', sourceId: id, status: 'ACTIVE' },
      _sum: { amount: true },
    });
    const allocated = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
    const total = toDecimal(sr.totalAmount).toDecimalPlaces(2);
    const unallocated = Decimal.max(0, total.minus(allocated)).toDecimalPlaces(2);
    return tx.salesReturn.update({
      where: { id },
      data: { allocatedAmount: formatMoney(allocated), unallocatedAmount: formatMoney(unallocated) },
    });
  },
});

const SR_LIST_INCLUDE = {
  invoice: { select: { id: true, invoiceNumber: true, invoiceDate: true, grandTotal: true, balanceAmount: true } },
  customer: { select: { id: true, code: true, name: true, gstin: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
};

const SR_DETAIL_INCLUDE = {
  ...SR_LIST_INCLUDE,
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, code: true, name: true, unit: true, hsnCode: true } },
      warehouse: { select: { id: true, code: true, name: true } },
    },
  },
};

function serializeSalesReturn(sr, extra = {}) {
  if (!sr) return null;
  return {
    id: sr.id,
    returnNumber: sr.returnNumber,
    returnDate: formatCalendarDate(sr.returnDate),
    invoiceId: sr.invoiceId,
    invoice: sr.invoice
      ? {
          ...sr.invoice,
          invoiceDate: formatCalendarDate(sr.invoice.invoiceDate),
          grandTotal: formatMoney(sr.invoice.grandTotal),
          balanceAmount: formatMoney(sr.invoice.balanceAmount),
        }
      : null,
    customerId: sr.customerId,
    customer: sr.customer || null,
    warehouseId: sr.warehouseId,
    warehouse: sr.warehouse || null,
    reason: sr.reason,
    isInterState: Boolean(sr.isInterState),
    subtotal: formatMoney(sr.subtotal),
    taxableTotal: formatMoney(sr.taxableTotal),
    cgstTotal: formatMoney(sr.cgstTotal),
    sgstTotal: formatMoney(sr.sgstTotal),
    igstTotal: formatMoney(sr.igstTotal),
    roundOff: toDecimal(sr.roundOff || 0).toFixed(2),
    totalAmount: formatMoney(sr.totalAmount),
    allocatedAmount: formatMoney(sr.allocatedAmount),
    unallocatedAmount: formatMoney(sr.unallocatedAmount),
    status: sr.status,
    journalEntryId: sr.journalEntryId,
    journalEntry: sr.journalEntry
      ? {
          ...sr.journalEntry,
          entryDate: formatCalendarDate(sr.journalEntry.entryDate),
          totalAmount: formatMoney(sr.journalEntry.totalAmount),
        }
      : null,
    createdById: sr.createdById,
    createdBy: sr.createdBy || null,
    updatedById: sr.updatedById,
    updatedBy: sr.updatedBy || null,
    submittedById: sr.submittedById,
    submittedBy: sr.submittedBy || null,
    submittedAt: sr.submittedAt,
    approvedById: sr.approvedById,
    approvedBy: sr.approvedBy || null,
    approvedAt: sr.approvedAt,
    cancelledById: sr.cancelledById,
    cancelledBy: sr.cancelledBy || null,
    cancelledAt: sr.cancelledAt,
    cancelReason: sr.cancelReason,
    version: sr.version,
    createdAt: sr.createdAt,
    updatedAt: sr.updatedAt,
    ...(sr.lines
      ? {
          lines: sr.lines.map((l) => ({
            id: l.id,
            lineNo: l.lineNo,
            invoiceLineId: l.invoiceLineId,
            productId: l.productId,
            product: l.product || null,
            warehouseId: l.warehouseId,
            warehouse: l.warehouse || null,
            quantity: formatQty(l.quantity),
            unit: l.unit,
            bagWeightKg: l.bagWeightKg !== null ? formatQty(l.bagWeightKg) : null,
            weightKg: formatQty(l.weightKg),
            rate: formatMoney(l.rate),
            discountPercent: toDecimal(l.discountPercent).toFixed(2),
            discountAmount: formatMoney(l.discountAmount),
            taxableAmount: formatMoney(l.taxableAmount),
            gstRate: toDecimal(l.gstRate).toFixed(2),
            cgstAmount: formatMoney(l.cgstAmount),
            sgstAmount: formatMoney(l.sgstAmount),
            igstAmount: formatMoney(l.igstAmount),
            lineTotal: formatMoney(l.lineTotal),
            remarks: l.remarks,
          })),
        }
      : {}),
    ...(extra.settlements !== undefined ? { allocations: extra.settlements } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
  };
}

async function loadReturnSettings(tx) {
  const [opsRow, salesRow, finRow] = await Promise.all([
    tx.appSetting.findUnique({ where: { key: 'operations' } }),
    tx.appSetting.findUnique({ where: { key: 'sales' } }),
    tx.appSetting.findUnique({ where: { key: 'finance' } }),
  ]);
  return {
    operations: { ...DEFAULT_SETTINGS.operations, ...(opsRow?.value || {}) },
    sales: { ...DEFAULT_SETTINGS.sales, ...(salesRow?.value || {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(finRow?.value || {}) },
  };
}

async function computeAndValidateReturnLines(tx, { invoice, defaultWarehouseId, rawLines, excludeReturnId = null, settings }) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one return line is required');
  }

  const invLinesMap = new Map(invoice.lines.map((l) => [l.id, l]));

  const existingReturnLines = await tx.salesReturnLine.findMany({
    where: {
      salesReturn: {
        invoiceId: invoice.id,
        status: { in: ['PENDING_APPROVAL', 'APPROVED'] },
        ...(excludeReturnId ? { id: { not: excludeReturnId } } : {}),
      },
    },
    select: { invoiceLineId: true, weightKg: true },
  });

  const returnedSoFarByInvLine = new Map();
  for (const rl of existingReturnLines) {
    const prev = returnedSoFarByInvLine.get(rl.invoiceLineId) || new Decimal(0);
    returnedSoFarByInvLine.set(rl.invoiceLineId, prev.plus(toDecimal(rl.weightKg)));
  }

  const batchReturnWeightByInvLine = new Map();
  const isInterState = String(invoice.supplyType || '').toUpperCase() === 'INTER';
  const isBillOfSupply = invoice.documentTitle === 'BILL_OF_SUPPLY';

  let subtotalD = new Decimal(0);
  let taxableTotalD = new Decimal(0);
  let cgstTotalD = new Decimal(0);
  let sgstTotalD = new Decimal(0);
  let igstTotalD = new Decimal(0);

  const computedLines = [];
  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const raw = rawLines[idx];
    const invLine = invLinesMap.get(raw.invoiceLineId);
    if (!invLine) {
      throw new AppError('VALIDATION_ERROR', `Return line ${idx + 1} references unknown invoiceLineId`, [
        { field: `lines.${idx}.invoiceLineId`, message: 'Line does not belong to referenced sales invoice' },
      ]);
    }

    const whId = raw.warehouseId || defaultWarehouseId || invLine.warehouseId;
    const wh = await tx.warehouse.findUnique({ where: { id: whId }, select: { id: true, isActive: true, name: true } });
    if (!wh || !wh.isActive) {
      throw new AppError('VALIDATION_ERROR', `Warehouse on return line ${idx + 1} is invalid or inactive`);
    }

    const unit = raw.unit || invLine.unit;
    const bagWeightKg = raw.bagWeightKg !== undefined && raw.bagWeightKg !== null
      ? raw.bagWeightKg
      : (unit === 'BAG' ? (invLine.bagWeightKg !== null ? String(invLine.bagWeightKg) : null) : null);

    const wt = computeWeightKg({ quantity: raw.quantity, unit, bagWeightKg });
    const invLineWeightKgD = toDecimal(invLine.quantityKg);
    const alreadyReturnedKg = returnedSoFarByInvLine.get(invLine.id) || new Decimal(0);
    const thisBatchKg = (batchReturnWeightByInvLine.get(invLine.id) || new Decimal(0)).plus(wt.weightKg);
    batchReturnWeightByInvLine.set(invLine.id, thisBatchKg);

    const totalReturnedAfterKg = alreadyReturnedKg.plus(thisBatchKg);
    if (totalReturnedAfterKg.gt(invLineWeightKgD)) {
      throw new AppError(
        'RETURN_EXCEEDS_INVOICE',
        `Returned weight (${formatQty(totalReturnedAfterKg)} KG) exceeds billed weight (${formatQty(invLineWeightKgD)} KG) on line ${invLine.lineNo}`,
        null,
        null,
        {
          invoiceLineId: invLine.id,
          billedWeightKg: formatQty(invLineWeightKgD),
          alreadyReturnedKg: formatQty(alreadyReturnedKg),
          requestedWeightKg: formatQty(thisBatchKg),
        }
      );
    }

    // Proportional price calculation based on exact weight ratio so partial/mixed-unit returns reconcile cleanly
    const weightRatioD = invLineWeightKgD.gt(0) ? wt.weightKg.div(invLineWeightKgD) : new Decimal(0);
    const effectiveRateD = raw.rate !== undefined && raw.rate !== null
      ? toDecimal(raw.rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : toDecimal(invLine.rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    const lineGrossD = wt.unit === invLine.unit
      ? roundHalfUp(wt.quantity.times(effectiveRateD))
      : roundHalfUp(toDecimal(invLine.taxableAmount).plus(invLine.discountAmount).times(weightRatioD));

    const discountPercentD = toDecimal(invLine.discountPercent || 0);
    const discountAmountD = discountPercentD.gt(0)
      ? roundHalfUp(lineGrossD.times(discountPercentD).div(100))
      : roundHalfUp(toDecimal(invLine.discountAmount || 0).times(weightRatioD));
    const taxableD = Decimal.max(0, lineGrossD.minus(discountAmountD)).toDecimalPlaces(2);

    const gstRateD = isBillOfSupply ? new Decimal(0) : toDecimal(invLine.gstRate || 0);
    let cgstD = new Decimal(0);
    let sgstD = new Decimal(0);
    let igstD = new Decimal(0);
    if (gstRateD.gt(0)) {
      if (isInterState) {
        igstD = roundHalfUp(taxableD.times(gstRateD).div(100));
      } else {
        const halfRate = gstRateD.div(2);
        cgstD = roundHalfUp(taxableD.times(halfRate).div(100));
        sgstD = roundHalfUp(taxableD.times(halfRate).div(100));
      }
    }
    const lineTotalD = taxableD.plus(cgstD).plus(sgstD).plus(igstD).toDecimalPlaces(2);

    subtotalD = subtotalD.plus(lineGrossD);
    taxableTotalD = taxableTotalD.plus(taxableD);
    cgstTotalD = cgstTotalD.plus(cgstD);
    sgstTotalD = sgstTotalD.plus(sgstD);
    igstTotalD = igstTotalD.plus(igstD);

    computedLines.push({
      lineNo: idx + 1,
      invoiceLineId: invLine.id,
      productId: invLine.productId,
      warehouseId: whId,
      quantity: formatQty(wt.quantity),
      unit: wt.unit,
      bagWeightKg: wt.bagWeightKg ? formatQty(wt.bagWeightKg) : null,
      weightKg: formatQty(wt.weightKg),
      rate: formatMoney(effectiveRateD),
      discountPercent: discountPercentD.toFixed(2),
      discountAmount: formatMoney(discountAmountD),
      taxableAmount: formatMoney(taxableD),
      gstRate: gstRateD.toFixed(2),
      cgstAmount: formatMoney(cgstD),
      sgstAmount: formatMoney(sgstD),
      igstAmount: formatMoney(igstD),
      lineTotal: formatMoney(lineTotalD),
      remarks: raw.remarks ? String(raw.remarks).trim() : null,
    });
  }

  const rawTotalD = taxableTotalD.plus(cgstTotalD).plus(sgstTotalD).plus(igstTotalD).toDecimalPlaces(2);
  const totalAmountD = settings.sales.roundGrandTotalToRupee !== false
    ? rawTotalD.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(2)
    : rawTotalD;
  const roundOffD = totalAmountD.minus(rawTotalD).toDecimalPlaces(2);

  return {
    isInterState,
    subtotal: formatMoney(subtotalD),
    taxableTotal: formatMoney(taxableTotalD),
    cgstTotal: formatMoney(cgstTotalD),
    sgstTotal: formatMoney(sgstTotalD),
    igstTotal: formatMoney(igstTotalD),
    roundOff: roundOffD.toFixed(2),
    totalAmount: formatMoney(totalAmountD),
    lines: computedLines,
  };
}

async function fetchFullSalesReturn(tx, id) {
  const client = tx || prisma;
  const sr = await client.salesReturn.findUnique({ where: { id }, include: SR_DETAIL_INCLUDE });
  if (!sr) throw new AppError('NOT_FOUND', 'Sales return not found');

  const [settlementRows, approvalHistory] = await Promise.all([
    client.settlement.findMany({ where: { sourceType: 'SALES_RETURN', sourceId: id }, orderBy: { createdAt: 'asc' } }),
    getApprovalHistoryForEntity('SALES_RETURN', id, client),
  ]);

  return serializeSalesReturn(sr, {
    settlements: settlementRows.map((s) => ({
      id: s.id,
      targetType: s.targetType,
      targetId: s.targetId,
      amount: formatMoney(s.amount),
      status: s.status,
      createdAt: s.createdAt,
      reversedAt: s.reversedAt,
      reverseReason: s.reverseReason,
    })),
    approvalHistory,
  });
}

async function completeSalesReturnApprovalInTx(tx, { salesReturnId, approverId = null, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "sales_returns" WHERE "id" = ${salesReturnId}::uuid FOR UPDATE`;
  const sr = await tx.salesReturn.findUnique({
    where: { id: salesReturnId },
    include: {
      customer: { select: { id: true, name: true } },
      lines: { orderBy: { lineNo: 'asc' } },
      invoice: { include: { lines: true } },
    },
  });
  if (!sr) throw new AppError('NOT_FOUND', 'Sales return not found');
  if (sr.status === 'APPROVED') return sr;
  if (sr.status !== 'PENDING_APPROVAL') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve sales return in status ${sr.status}`);
  }

  await tx.$executeRaw`SELECT "id" FROM "sales_invoices" WHERE "id" = ${sr.invoiceId}::uuid FOR UPDATE`;
  if (sr.invoice.status !== 'APPROVED') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Original sales invoice is no longer APPROVED');
  }

  const returnDateStr = formatCalendarDate(sr.returnDate);
  await resolveOpenFinancialYearAndCheckLock(tx, returnDateStr);

  // Re-validate cumulative return weights before inward stock & accounting
  const otherReturnLines = await tx.salesReturnLine.findMany({
    where: {
      salesReturn: { invoiceId: sr.invoiceId, status: 'APPROVED', id: { not: sr.id } },
    },
    select: { invoiceLineId: true, weightKg: true },
  });
  const usedKg = new Map();
  for (const rl of otherReturnLines) {
    usedKg.set(rl.invoiceLineId, (usedKg.get(rl.invoiceLineId) || new Decimal(0)).plus(toDecimal(rl.weightKg)));
  }
  const invLineMap = new Map(sr.invoice.lines.map((l) => [l.id, l]));
  for (const l of sr.lines) {
    const invLine = invLineMap.get(l.invoiceLineId);
    const totalAfter = (usedKg.get(l.invoiceLineId) || new Decimal(0)).plus(toDecimal(l.weightKg));
    if (totalAfter.gt(toDecimal(invLine.quantityKg))) {
      throw new AppError('RETURN_EXCEEDS_INVOICE', 'Returned quantity exceeds original invoice quantity');
    }
    usedKg.set(l.invoiceLineId, totalAfter);
  }

  // 1. M5 Inward stock movement (SALES_RETURN) per line
  for (const l of sr.lines) {
    await stockService.postMovement(
      tx,
      {
        postingKey: `SALES_RETURN:${sr.id}:LINE:${l.id}`,
        movementDate: returnDateStr,
        warehouseId: l.warehouseId,
        productId: l.productId,
        movementType: 'SALES_RETURN',
        enteredQuantity: formatQty(l.quantity),
        enteredUnit: l.unit,
        bagWeightKg: l.bagWeightKg !== null ? formatQty(l.bagWeightKg) : null,
        sourceType: 'SALES_RETURN',
        sourceId: sr.id,
        sourceLineId: l.id,
        sourceNumber: sr.returnNumber,
        reason: `Sales Return ${sr.returnNumber}: ${sr.reason}`,
        createdById: approverId || sr.submittedById || sr.createdById,
      },
      { ip, requestId }
    );
  }

  // 2. M2 Accounting JE
  const jeLines = buildSalesReturnPostingLines({
    customerId: sr.customerId,
    taxableAmount: String(sr.taxableTotal),
    freightAndLoadingCharges: '0.00',
    cgstAmount: String(sr.cgstTotal),
    sgstAmount: String(sr.sgstTotal),
    igstAmount: String(sr.igstTotal),
    netReturnTotal: String(sr.totalAmount),
  });

  const journalEntry = await postingService.postEntry(
    tx,
    {
      postingKey: `SALES_RETURN:${sr.id}`,
      entryDate: returnDateStr,
      voucherType: 'SALES_RETURN',
      sourceType: 'SALES_RETURN',
      sourceId: sr.id,
      sourceNumber: sr.returnNumber,
      narration: `Sales Return ${sr.returnNumber} against ${sr.invoice.invoiceNumber} (${sr.customer.name})`,
      postedBy: approverId || sr.submittedById || sr.createdById,
      lines: jeLines,
    },
    { isSystemCaller: true, ip, requestId }
  );

  await tx.salesReturn.update({
    where: { id: sr.id },
    data: {
      status: 'APPROVED',
      journalEntryId: journalEntry.id,
      approvedById: approverId,
      approvedAt: new Date(),
      unallocatedAmount: formatMoney(sr.totalAmount),
      version: { increment: 1 },
    },
  });

  // 3. Auto-settle original invoice up to its open balance; excess remains unallocated credit
  const invBal = await settlementService.getBalance(tx, 'SALES_INVOICE', sr.invoiceId);
  const toApply = Decimal.min(toDecimal(sr.totalAmount), invBal.balanceAmount).toDecimalPlaces(2);
  if (toApply.gt(0)) {
    await settlementService.allocate(tx, {
      sourceType: 'SALES_RETURN',
      sourceId: sr.id,
      targetType: 'SALES_INVOICE',
      targetId: sr.invoiceId,
      amount: formatMoney(toApply),
      actorUserId: approverId || sr.submittedById || sr.createdById,
    });
  }

  await logActivity(tx, {
    userId: approverId,
    action: 'SALES_RETURN_APPROVED',
    entityType: 'sales_return',
    entityId: sr.id,
    before: { status: 'PENDING_APPROVAL' },
    after: { status: 'APPROVED', returnNumber: sr.returnNumber, journalEntryId: journalEntry.id },
    ip,
    requestId,
  });

  await emitDomainEvent(tx, {
    type: DOMAIN_EVENT_TYPES.SALES_RETURN_APPROVED,
    entityType: 'SALES_RETURN',
    entityId: sr.id,
    payload: {
      returnNumber: sr.returnNumber,
      invoiceId: sr.invoiceId,
      customerId: sr.customerId,
      totalAmount: formatMoney(sr.totalAmount),
      journalEntryId: journalEntry.id,
    },
  });

  return sr;
}

registerApprovalHandler('SALES_RETURN', {
  approvePermission: 'sales.return.approve',
  onApproved: async (tx, { entityId, actorUserId }, ctx = {}) => {
    await completeSalesReturnApprovalInTx(tx, { salesReturnId: entityId, approverId: actorUserId, ip: ctx.ip || null, requestId: ctx.requestId || null });
  },
  onRejected: async (tx, { entityId }) => {
    await tx.salesReturn.update({ where: { id: entityId }, data: { status: 'REJECTED', version: { increment: 1 } } });
  },
});

async function submitSalesReturnInTx(tx, id, { comment = null, actorUserId, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "sales_returns" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const sr = await tx.salesReturn.findUnique({
    where: { id },
    include: { customer: { select: { name: true } } },
  });
  if (!sr) throw new AppError('NOT_FOUND', 'Sales return not found');
  if (sr.status !== 'DRAFT' && sr.status !== 'RETURNED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit sales return in status ${sr.status}`);
  }

  const settings = await loadReturnSettings(tx);
  const returnDateStr = formatCalendarDate(sr.returnDate);
  await resolveOpenFinancialYearAndCheckLock(tx, returnDateStr);

  let returnNumber = sr.returnNumber;
  if (!returnNumber) {
    returnNumber = await nextVoucherNumber(tx, 'SRT', sr.returnDate, settings.operations.financialYearStartMonth || 4);
  }

  await tx.salesReturn.update({
    where: { id },
    data: {
      returnNumber,
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      version: { increment: 1 },
    },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'SALES_RETURN_SUBMITTED',
    entityType: 'sales_return',
    entityId: id,
    before: { status: sr.status },
    after: { status: 'PENDING_APPROVAL', returnNumber },
    ip,
    requestId,
  });

  await submitForApproval(
    tx,
    {
      entityType: 'SALES_RETURN',
      entityId: id,
      amount: formatMoney(sr.totalAmount),
      submittedById: actorUserId,
      comment,
      voucherNumber: returnNumber,
      eventPrefix: 'SALES_RETURN',
      extraEventPayload: {
        invoiceId: sr.invoiceId,
        customerId: sr.customerId,
        customerName: sr.customer?.name || null,
        totalAmount: formatMoney(sr.totalAmount),
      },
    },
    { ip, requestId }
  );
}

async function createSalesReturn(data, { actorUserId, ip = null, requestId = null }) {
  const createdId = await prisma.$transaction(async (tx) => {
    const settings = await loadReturnSettings(tx);
    const returnDateStr = data.returnDate || getTodayIstDateString();
    const parsedDate = parseCalendarDate(returnDateStr);
    if (!parsedDate) throw new AppError('VALIDATION_ERROR', 'returnDate must be YYYY-MM-DD');
    if (!settings.finance.allowFutureDate && returnDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'returnDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, returnDateStr);

    const invoice = await tx.salesInvoice.findUnique({
      where: { id: data.invoiceId },
      include: { lines: true },
    });
    if (!invoice) throw new AppError('NOT_FOUND', 'Sales invoice not found');
    if (invoice.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Sales returns can only be created against APPROVED invoices');
    }
    if (String(invoice.paymentStatus || '').toUpperCase() === 'PAID') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Sales returns cannot be created against a fully PAID sales invoice');
    }
    if (data.customerId && data.customerId !== invoice.customerId) {
      throw new AppError('PARTY_MISMATCH', 'customerId does not match the sales invoice customer');
    }

    const defaultWarehouseId = data.warehouseId || invoice.lines[0]?.warehouseId;
    const wh = await tx.warehouse.findUnique({ where: { id: defaultWarehouseId }, select: { id: true, isActive: true } });
    if (!wh || !wh.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Active return warehouse is required');
    }

    const calc = await computeAndValidateReturnLines(tx, {
      invoice,
      defaultWarehouseId,
      rawLines: data.lines,
      settings,
    });

    const sr = await tx.salesReturn.create({
      data: {
        returnDate: parsedDate,
        invoiceId: invoice.id,
        customerId: invoice.customerId,
        warehouseId: defaultWarehouseId,
        reason: String(data.reason).trim(),
        isInterState: calc.isInterState,
        subtotal: calc.subtotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        totalAmount: calc.totalAmount,
        status: 'DRAFT',
        createdById: actorUserId,
        updatedById: actorUserId,
        lines: { create: calc.lines },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_RETURN_CREATED',
      entityType: 'sales_return',
      entityId: sr.id,
      after: { invoiceId: invoice.id, customerId: invoice.customerId, totalAmount: calc.totalAmount },
      ip,
      requestId,
    });

    if (data.submit) {
      await submitSalesReturnInTx(tx, sr.id, { comment: data.comment || null, actorUserId, ip, requestId });
    }

    return sr.id;
  }, TX_OPTS);

  return fetchFullSalesReturn(prisma, createdId);
}

async function listSalesReturns(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.customerId) where.customerId = query.customerId;
  if (query.invoiceId) where.invoiceId = query.invoiceId;
  if (query.status) where.status = query.status;
  if (query.from || query.to) {
    where.returnDate = {};
    if (query.from) where.returnDate.gte = parseCalendarDate(query.from);
    if (query.to) where.returnDate.lte = parseCalendarDate(query.to);
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { returnNumber: { contains: term, mode: 'insensitive' } },
      { reason: { contains: term, mode: 'insensitive' } },
      { customer: { name: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.salesReturn.findMany({
      where,
      include: SR_LIST_INCLUDE,
      orderBy: [{ returnDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.salesReturn.count({ where }),
  ]);

  return { items: rows.map((r) => serializeSalesReturn(r)), total, page, pageSize };
}

async function getSalesReturnById(id) {
  return fetchFullSalesReturn(prisma, id);
}

async function submitSalesReturn(id, { comment = null } = {}, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await submitSalesReturnInTx(tx, id, { comment, actorUserId, ip, requestId });
  }, TX_OPTS);
  return fetchFullSalesReturn(prisma, id);
}

async function actOnSalesReturn(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const sr = await tx.salesReturn.findUnique({ where: { id }, include: { customer: { select: { name: true } } } });
    if (!sr) throw new AppError('NOT_FOUND', 'Sales return not found');
    if (sr.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot ${action.toLowerCase()} sales return in status ${sr.status}`);
    }
    await actOnApproval(
      tx,
      {
        entityType: 'SALES_RETURN',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: sr.createdById,
        voucherNumber: sr.returnNumber,
        eventPrefix: 'SALES_RETURN',
        extraEventPayload: { customerId: sr.customerId, customerName: sr.customer?.name || null, totalAmount: formatMoney(sr.totalAmount) },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);
  return fetchFullSalesReturn(prisma, id);
}

async function cancelSalesReturn(id, { reason, reversalDate = null }, { actorUserId, canCancelApproved = false, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required');
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "sales_returns" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const sr = await tx.salesReturn.findUnique({ where: { id } });
    if (!sr) throw new AppError('NOT_FOUND', 'Sales return not found');
    if (sr.status === 'CANCELLED' || sr.status === 'REJECTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel sales return in status ${sr.status}`);
    }

    if (sr.status === 'DRAFT' || sr.status === 'RETURNED' || sr.status === 'PENDING_APPROVAL') {
      await tx.salesReturn.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledById: actorUserId, cancelledAt: new Date(), cancelReason: trimmedReason, version: { increment: 1 } },
      });
      await logActivity(tx, {
        userId: actorUserId,
        action: 'SALES_RETURN_CANCELLED',
        entityType: 'sales_return',
        entityId: id,
        before: { status: sr.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });
      return;
    }

    if (!canCancelApproved) {
      throw new AppError('FORBIDDEN', 'Missing permission sales.cancel or sales.return.approve to cancel an approved sales return');
    }

    const activeSettlements = await tx.settlement.count({
      where: { sourceType: 'SALES_RETURN', sourceId: id, status: 'ACTIVE' },
    });
    if (activeSettlements > 0) {
      throw new AppError('SALES_RETURN_HAS_SETTLEMENTS', 'Cannot cancel sales return while active invoice settlements exist');
    }

    const revDateStr = reversalDate || formatCalendarDate(sr.returnDate);
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    // Reverse M5 inward stock movements (blocks with 409 INSUFFICIENT_STOCK_TO_REVERSE if already sold/consumed)
    const inwardMovements = await tx.stockMovement.findMany({
      where: { sourceType: 'SALES_RETURN', sourceId: sr.id, movementType: 'SALES_RETURN' },
      orderBy: { createdAt: 'asc' },
    });
    for (const m of inwardMovements) {
      await stockService.reverseMovement(
        tx,
        {
          movementId: m.id,
          postingKey: `SALES_RETURN_CANCEL:${sr.id}:MOV:${m.id}`,
          reversalDate: revDateStr,
          sourceType: 'SALES_RETURN',
          sourceId: sr.id,
          sourceLineId: m.sourceLineId,
          sourceNumber: sr.returnNumber,
          reason: `Cancel ${sr.returnNumber}: ${trimmedReason}`,
          createdById: actorUserId,
        },
        { ip, requestId, insufficientErrorCode: 'INSUFFICIENT_STOCK_TO_REVERSE' }
      );
    }

    if (sr.journalEntryId) {
      await postingService.reverseEntry(
        tx,
        {
          entryId: sr.journalEntryId,
          reversalDate: revDateStr,
          reason: `Cancel ${sr.returnNumber}: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        { ip, requestId }
      );
    }

    await tx.salesReturn.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        allocatedAmount: '0.00',
        unallocatedAmount: '0.00',
        cancelledById: actorUserId,
        cancelledAt: new Date(),
        cancelReason: trimmedReason,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_RETURN_CANCELLED',
      entityType: 'sales_return',
      entityId: id,
      before: { status: 'APPROVED', returnNumber: sr.returnNumber },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullSalesReturn(prisma, id);
}

async function getReturnableInvoiceDetails(invoiceId) {
  const invoice = await prisma.salesInvoice.findUnique({
    where: { id: invoiceId },
    include: {
      customer: { select: { id: true, code: true, name: true, state: true, gstin: true } },
      lines: {
        orderBy: { lineNo: 'asc' },
        include: {
          product: { select: { id: true, code: true, name: true, unit: true, hsnCode: true, gstRate: true } },
          warehouse: { select: { id: true, code: true, name: true } },
        },
      },
    },
  });
  if (!invoice) {
    throw new AppError('NOT_FOUND', 'Sales invoice not found');
  }
  if (invoice.status !== 'APPROVED') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Sales returns can only be created against APPROVED invoices (current status: ${invoice.status})`
    );
  }
  if (String(invoice.paymentStatus || '').toUpperCase() === 'PAID') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      'Sales returns cannot be created against a fully PAID sales invoice.'
    );
  }

  const lineIds = invoice.lines.map((l) => l.id);
  const existingReturnLines = lineIds.length > 0
    ? await prisma.salesReturnLine.findMany({
        where: {
          invoiceLineId: { in: lineIds },
          salesReturn: {
            invoiceId,
            status: { in: ['APPROVED', 'PENDING_APPROVAL'] },
          },
        },
        select: { invoiceLineId: true, quantity: true, weightKg: true },
      })
    : [];

  const usedQtyByLine = new Map();
  const usedWtByLine = new Map();
  for (const rl of existingReturnLines) {
    usedQtyByLine.set(rl.invoiceLineId, (usedQtyByLine.get(rl.invoiceLineId) || new Decimal(0)).plus(toDecimal(rl.quantity || 0)));
    usedWtByLine.set(rl.invoiceLineId, (usedWtByLine.get(rl.invoiceLineId) || new Decimal(0)).plus(toDecimal(rl.weightKg || 0)));
  }

  return {
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: formatCalendarDate(invoice.invoiceDate),
      grandTotal: formatMoney(invoice.grandTotal),
      receivedAmount: formatMoney(invoice.receivedAmount || 0),
      balanceAmount: formatMoney(invoice.balanceAmount || 0),
      customerId: invoice.customerId,
      customer: invoice.customer || null,
    },
    lines: invoice.lines.map((l) => {
      const soldQty = toDecimal(l.quantity || 0);
      const alreadyReturnedQty = usedQtyByLine.get(l.id) || new Decimal(0);
      const returnableQty = Decimal.max(0, soldQty.minus(alreadyReturnedQty));
      const soldWt = toDecimal(l.quantityKg || 0);
      const alreadyReturnedWt = usedWtByLine.get(l.id) || new Decimal(0);
      const returnableWt = Decimal.max(0, soldWt.minus(alreadyReturnedWt));
      return {
        id: l.id,
        lineNo: l.lineNo,
        productId: l.productId,
        product: l.product || null,
        productName: l.productName,
        warehouseId: l.warehouseId,
        warehouse: l.warehouse || null,
        unit: l.unit,
        bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? formatQty(l.bagWeightKg) : null,
        soldQty: formatQty(soldQty),
        alreadyReturnedQty: formatQty(alreadyReturnedQty),
        returnableQty: formatQty(returnableQty),
        soldWeightKg: formatQty(soldWt),
        returnableWeightKg: formatQty(returnableWt),
        rate: formatMoney(l.rate),
        gstRate: formatMoney(l.gstRate || 0),
        lineTotal: formatMoney(l.lineTotal),
      };
    }),
  };
}

module.exports = {
  getReturnableInvoiceDetails,
  createSalesReturn,
  listSalesReturns,
  getSalesReturnById,
  submitSalesReturn,
  actOnSalesReturn,
  cancelSalesReturn,
};
