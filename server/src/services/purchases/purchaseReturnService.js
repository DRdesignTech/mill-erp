const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, parseCalendarDate } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const postingService = require('../accounting/postingService');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const { buildPurchaseReturnPostingLines } = require('../accounting/postingRules/purchaseReturnPostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const { calculatePurchaseReturn, formatQty } = require('./purchaseCalculator');
const {
  getPurchaseAndApprovalSettings,
  validateBusinessDate,
  splitTaxForVendorState,
} = require('./purchaseHelpers');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

const purchaseReturnSubmitHooks = [];
const purchaseReturnCancelledHooks = [];

function registerPurchaseReturnSubmitHook(fn) {
  if (typeof fn === 'function') purchaseReturnSubmitHooks.push(fn);
}

function registerPurchaseReturnCancelledHook(fn) {
  if (typeof fn === 'function') purchaseReturnCancelledHooks.push(fn);
}

const RETURN_LIST_INCLUDE = {
  purchase: { select: { id: true, voucherNumber: true, purchaseDate: true, netPayable: true } },
  vendor: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
};

const RETURN_DETAIL_INCLUDE = {
  purchase: { select: { id: true, voucherNumber: true, purchaseDate: true, netPayable: true, paidAmount: true } },
  vendor: { select: { id: true, code: true, name: true, state: true, gstin: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, code: true, name: true, unit: true } },
      warehouse: { select: { id: true, code: true, name: true } },
      purchaseLine: { select: { id: true, lineNo: true, quantity: true, unit: true, rate: true } },
    },
  },
};

function serializePurchaseReturn(r, extra = {}) {
  if (!r) return null;
  return {
    id: r.id,
    voucherNumber: r.voucherNumber,
    purchaseId: r.purchaseId,
    purchase: r.purchase
      ? {
          ...r.purchase,
          purchaseDate: formatCalendarDate(r.purchase.purchaseDate),
          netPayable: formatMoney(r.purchase.netPayable),
        }
      : null,
    vendorId: r.vendorId,
    vendor: r.vendor || null,
    returnDate: formatCalendarDate(r.returnDate),
    reason: r.reason,
    status: r.status,
    subtotal: formatMoney(r.subtotal),
    taxTotal: formatMoney(r.taxTotal),
    roundOff: toDecimal(r.roundOff || 0).toFixed(2),
    netAmount: formatMoney(r.netAmount),
    journalEntryId: r.journalEntryId,
    journalEntry: r.journalEntry
      ? {
          ...r.journalEntry,
          entryDate: formatCalendarDate(r.journalEntry.entryDate),
          totalAmount: formatMoney(r.journalEntry.totalAmount),
        }
      : null,
    createdById: r.createdById,
    createdBy: r.createdBy || null,
    updatedById: r.updatedById,
    updatedBy: r.updatedBy || null,
    submittedById: r.submittedById,
    submittedBy: r.submittedBy || null,
    submittedAt: r.submittedAt,
    approvedById: r.approvedById,
    approvedBy: r.approvedBy || null,
    approvedAt: r.approvedAt,
    cancelledById: r.cancelledById,
    cancelledBy: r.cancelledBy || null,
    cancelledAt: r.cancelledAt,
    cancelReason: r.cancelReason,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    lines: (r.lines || []).map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      purchaseLineId: l.purchaseLineId,
      productId: l.productId,
      product: l.product || null,
      warehouseId: l.warehouseId || null,
      warehouse: l.warehouse || null,
      quantity: formatQty(l.quantity),
      unit: l.unit,
      bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? formatQty(l.bagWeightKg) : null,
      weightKg: formatQty(l.weightKg),
      rate: formatMoney(l.rate),
      amount: formatMoney(l.amount),
      taxRate: formatMoney(l.taxRate),
      taxAmount: formatMoney(l.taxAmount),
      remarks: l.remarks,
    })),
    ...(extra.warnings && extra.warnings.length > 0 ? { warnings: extra.warnings } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
  };
}

/**
 * Validates purchase is APPROVED and returned quantities (approved + pending) do not exceed original.
 */
async function validateAndBuildReturnLines(tx, { purchaseId, rawLines, excludeReturnId = null }) {
  const purchase = await tx.purchase.findUnique({
    where: { id: purchaseId },
    include: {
      lines: true,
      vendor: { select: { id: true, code: true, name: true } },
    },
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  if (purchase.status !== 'APPROVED') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Purchase returns can only be created against APPROVED purchases (current status: ${purchase.status})`
    );
  }
  if (!excludeReturnId && String(purchase.paymentStatus || '').toUpperCase() === 'PAID') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      'Purchase returns cannot be created against a fully PAID purchase.'
    );
  }

  const pLineMap = new Map(purchase.lines.map((l) => [l.id, l]));
  const existingReturnLines = await tx.purchaseReturnLine.findMany({
    where: {
      purchaseReturn: {
        purchaseId,
        status: { in: ['APPROVED', 'PENDING_APPROVAL'] },
        ...(excludeReturnId ? { id: { not: excludeReturnId } } : {}),
      },
    },
    select: { purchaseLineId: true, quantity: true },
  });

  const usedQtyByLine = new Map();
  for (const rl of existingReturnLines) {
    const prev = usedQtyByLine.get(rl.purchaseLineId) || new Decimal(0);
    usedQtyByLine.set(rl.purchaseLineId, prev.plus(toDecimal(rl.quantity)));
  }

  const incomingQtyByLine = new Map();
  const normalized = [];

  for (let i = 0; i < (rawLines || []).length; i += 1) {
    const raw = rawLines[i];
    const orig = pLineMap.get(raw.purchaseLineId);
    if (!orig) {
      throw new AppError('VALIDATION_ERROR', `Return line ${i + 1}: purchaseLineId does not belong to this purchase`, [
        { field: `lines.${i}.purchaseLineId`, message: 'Invalid purchaseLineId for this purchase' },
      ]);
    }

    const reqQty = toDecimal(raw.quantity || 0);
    const alreadyUsed = usedQtyByLine.get(orig.id) || new Decimal(0);
    const prevIncoming = incomingQtyByLine.get(orig.id) || new Decimal(0);
    const cumulative = alreadyUsed.plus(prevIncoming).plus(reqQty);
    const maxQty = toDecimal(orig.quantity);

    if (cumulative.gt(maxQty)) {
      const available = Decimal.max(0, maxQty.minus(alreadyUsed).minus(prevIncoming));
      throw new AppError(
        'RETURN_QTY_EXCEEDED',
        `Return line ${i + 1}: requested quantity (${reqQty.toFixed(3)}) exceeds remaining returnable quantity (${available.toFixed(3)})`,
        [{ field: `lines.${i}.quantity`, message: `Max returnable quantity is ${available.toFixed(3)}` }]
      );
    }
    incomingQtyByLine.set(orig.id, prevIncoming.plus(reqQty));

    if (raw.warehouseId) {
      const wh = await tx.warehouse.findUnique({ where: { id: raw.warehouseId }, select: { id: true, isActive: true } });
      if (!wh || !wh.isActive) {
        throw new AppError('VALIDATION_ERROR', `Return line ${i + 1}: warehouse not found or inactive`, [
          { field: `lines.${i}.warehouseId`, message: 'Valid active warehouse is required' },
        ]);
      }
    }

    normalized.push({
      purchaseLineId: orig.id,
      productId: orig.productId,
      warehouseId: raw.warehouseId || null,
      quantity: raw.quantity,
      unit: orig.unit,
      bagWeightKg: orig.bagWeightKg ? String(orig.bagWeightKg) : null,
      rate: raw.rate !== undefined && raw.rate !== null && raw.rate !== '' ? raw.rate : String(orig.rate),
      taxRate: String(orig.taxRate || '0'),
      remarks: raw.remarks || null,
    });
  }

  return { purchase, normalized };
}

/**
 * Checks whether the return amount exceeds the vendor's current net credit balance (warns, does not block).
 */
async function computeVendorBalanceWarnings(tx, purchase, netReturnAmount) {
  const warnings = [];
  const creditorsAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS).catch(() => null);
  if (!creditorsAcc) return warnings;

  const agg = await tx.journalLine.aggregate({
    where: { accountId: creditorsAcc.id, partyId: purchase.vendorId },
    _sum: { debit: true, credit: true },
  });

  const totalCr = toDecimal(agg._sum.credit || 0);
  const totalDr = toDecimal(agg._sum.debit || 0);
  const netCreditPayable = totalCr.minus(totalDr);

  if (toDecimal(netReturnAmount).gt(netCreditPayable)) {
    warnings.push({
      code: 'VENDOR_BALANCE_WARNING',
      message: `Return amount ₹${formatMoney(netReturnAmount)} exceeds vendor's current net payable balance (₹${formatMoney(netCreditPayable)}).`,
    });
  }
  return warnings;
}

async function getReturnablePurchaseDetails(purchaseId, { excludeReturnId = null } = {}) {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: {
      vendor: { select: { id: true, code: true, name: true, state: true, gstin: true } },
      lines: {
        orderBy: { lineNo: 'asc' },
        include: {
          product: { select: { id: true, code: true, name: true, unit: true, category: { select: { name: true } } } },
        },
      },
    },
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  if (purchase.status !== 'APPROVED') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Purchase returns can only be created against APPROVED purchases (current status: ${purchase.status})`
    );
  }
  if (!excludeReturnId && String(purchase.paymentStatus || '').toUpperCase() === 'PAID') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      'Purchase returns cannot be created against a fully PAID purchase.'
    );
  }

  const lineIds = purchase.lines.map((l) => l.id);

  // Prior approved or pending return lines
  const existingReturnLines = lineIds.length > 0
    ? await prisma.purchaseReturnLine.findMany({
        where: {
          purchaseLineId: { in: lineIds },
          purchaseReturn: {
            purchaseId,
            status: { in: ['APPROVED', 'PENDING_APPROVAL'] },
            ...(excludeReturnId ? { id: { not: excludeReturnId } } : {}),
          },
        },
        select: { id: true, purchaseLineId: true, quantity: true, weightKg: true, purchaseReturn: { select: { status: true } } },
      })
    : [];

  const usedQtyByLine = new Map();
  const approvedReturnLineIds = [];
  const approvedReturnLineToPurchaseLine = new Map();
  for (const rl of existingReturnLines) {
    const prev = usedQtyByLine.get(rl.purchaseLineId) || new Decimal(0);
    usedQtyByLine.set(rl.purchaseLineId, prev.plus(toDecimal(rl.quantity)));
    if (rl.purchaseReturn.status === 'APPROVED') {
      approvedReturnLineIds.push(rl.id);
      approvedReturnLineToPurchaseLine.set(rl.id, rl.purchaseLineId);
    }
  }

  // Delivered pickup lines (shows actual received stock & which godown received it)
  const deliveredPickupLines = lineIds.length > 0
    ? await prisma.pickupLine.findMany({
        where: {
          purchaseLineId: { in: lineIds },
          pickup: { status: 'DELIVERED' },
        },
        select: {
          purchaseLineId: true,
          actualWeightKg: true,
          pickup: {
            select: {
              warehouseId: true,
              warehouse: { select: { id: true, code: true, name: true } },
            },
          },
        },
      })
    : [];

  const receivedKgByLine = new Map();
  const warehousesByLine = new Map();
  for (const pl of deliveredPickupLines) {
    const wt = toDecimal(pl.actualWeightKg || 0);
    receivedKgByLine.set(pl.purchaseLineId, (receivedKgByLine.get(pl.purchaseLineId) || new Decimal(0)).plus(wt));
    const whId = pl.pickup?.warehouseId;
    const whObj = pl.pickup?.warehouse;
    if (whId && wt.gt(0)) {
      if (!warehousesByLine.has(pl.purchaseLineId)) warehousesByLine.set(pl.purchaseLineId, new Map());
      const wm = warehousesByLine.get(pl.purchaseLineId);
      const cur = wm.get(whId) || {
        warehouseId: whId,
        warehouseCode: whObj?.code || '',
        warehouseName: whObj?.name || 'Godown',
        receivedKg: new Decimal(0),
      };
      cur.receivedKg = cur.receivedKg.plus(wt);
      wm.set(whId, cur);
    }
  }

  // Subtract already-deducted stock from earlier approved purchase returns
  const returnedFromStockByLine = new Map();
  if (approvedReturnLineIds.length > 0) {
    const movs = await prisma.stockMovement.findMany({
      where: {
        sourceType: 'PURCHASE_RETURN',
        sourceLineId: { in: approvedReturnLineIds },
        reversedBy: null,
      },
      select: { sourceLineId: true, quantityKg: true },
    });
    for (const m of movs) {
      const pLineId = approvedReturnLineToPurchaseLine.get(m.sourceLineId);
      if (!pLineId) continue;
      const prev = returnedFromStockByLine.get(pLineId) || new Decimal(0);
      returnedFromStockByLine.set(pLineId, prev.plus(toDecimal(m.quantityKg).abs()));
    }
  }

  return {
    purchase: {
      id: purchase.id,
      voucherNumber: purchase.voucherNumber,
      purchaseDate: formatCalendarDate(purchase.purchaseDate),
      billNumber: purchase.billNumber,
      netPayable: formatMoney(purchase.netPayable),
      paidAmount: formatMoney(purchase.paidAmount || 0),
      vendorId: purchase.vendorId,
      vendor: purchase.vendor || null,
    },
    lines: purchase.lines.map((l) => {
      const purchasedQty = toDecimal(l.quantity);
      const alreadyReturnedQty = usedQtyByLine.get(l.id) || new Decimal(0);
      const returnableQty = Decimal.max(0, purchasedQty.minus(alreadyReturnedQty));
      const receivedKg = receivedKgByLine.get(l.id) || new Decimal(0);
      const alreadyDeductedKg = returnedFromStockByLine.get(l.id) || new Decimal(0);
      const receivedNotYetReturnedKg = Decimal.max(0, receivedKg.minus(alreadyDeductedKg));
      const whList = warehousesByLine.has(l.id)
        ? Array.from(warehousesByLine.get(l.id).values()).map((w) => ({
            ...w,
            receivedKg: formatQty(w.receivedKg),
          }))
        : [];
      return {
        id: l.id,
        lineNo: l.lineNo,
        productId: l.productId,
        product: l.product || null,
        unit: l.unit,
        bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? formatQty(l.bagWeightKg) : null,
        purchasedQty: formatQty(purchasedQty),
        alreadyReturnedQty: formatQty(alreadyReturnedQty),
        returnableQty: formatQty(returnableQty),
        weightKg: formatQty(l.weightKg),
        rate: formatMoney(l.rate),
        taxRate: formatMoney(l.taxRate || 0),
        amount: formatMoney(l.amount),
        receivedKg: formatQty(receivedKg),
        receivedNotYetReturnedKg: formatQty(receivedNotYetReturnedKg),
        defaultWarehouseId: whList[0]?.warehouseId || null,
        receivedByWarehouse: whList,
      };
    }),
  };
}

async function createPurchaseReturn(data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const settings = await getPurchaseAndApprovalSettings(tx);
    const { parsedDate } = await validateBusinessDate(tx, data.returnDate, {
      allowFutureDate: Boolean(settings.purchase.allowFutureDate),
      checkLock: false,
      fieldName: 'returnDate',
    });

    const { purchase, normalized } = await validateAndBuildReturnLines(tx, {
      purchaseId: data.purchaseId,
      rawLines: data.lines,
    });

    const calc = calculatePurchaseReturn(normalized, {
      roundNetPayableToRupee: settings.purchase.roundNetPayableToRupee,
      clientTotals: data.clientTotals || null,
    });

    const warnings = await computeVendorBalanceWarnings(tx, purchase, calc.totals.netAmount);

    const created = await tx.purchaseReturn.create({
      data: {
        purchaseId: purchase.id,
        vendorId: purchase.vendorId,
        returnDate: parsedDate,
        reason: data.reason.trim(),
        status: 'DRAFT',
        subtotal: calc.totals.subtotal,
        taxTotal: calc.totals.taxTotal,
        roundOff: calc.totals.roundOff,
        netAmount: calc.totals.netAmount,
        createdById: actorUserId,
        updatedById: actorUserId,
        lines: { create: calc.lines },
      },
      include: RETURN_DETAIL_INCLUDE,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_RETURN_CREATED',
      entityType: 'purchase_return',
      entityId: created.id,
      after: {
        purchaseId: purchase.id,
        netAmount: formatMoney(created.netAmount),
        status: created.status,
      },
      ip,
      requestId,
    });

    return serializePurchaseReturn(created, { warnings, approvalHistory: [] });
  }, TX_OPTS);
}

async function listPurchaseReturns(query = {}, callerCtx = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['returnDate', 'createdAt', 'netAmount', 'voucherNumber'],
    '-returnDate'
  );

  const where = {};
  if (!callerCtx.canViewAll || query.scope === 'mine') {
    where.createdById = callerCtx.userId;
  }
  if (query.purchaseId) where.purchaseId = query.purchaseId;
  if (query.vendorId) where.vendorId = query.vendorId;
  if (query.status) where.status = query.status;
  if (query.from || query.to) {
    where.returnDate = {};
    if (query.from) where.returnDate.gte = parseCalendarDate(query.from);
    if (query.to) where.returnDate.lte = parseCalendarDate(query.to);
  }
  if (q) {
    where.OR = [
      { voucherNumber: { contains: q, mode: 'insensitive' } },
      { reason: { contains: q, mode: 'insensitive' } },
      { vendor: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.purchaseReturn.count({ where }),
    prisma.purchaseReturn.findMany({
      where,
      skip,
      take,
      orderBy: [orderBy, { createdAt: 'desc' }],
      include: RETURN_LIST_INCLUDE,
    }),
  ]);

  return {
    items: rows.map((r) => serializePurchaseReturn(r)),
    meta: { page, pageSize, total },
  };
}

async function getPurchaseReturnById(id, callerCtx = {}) {
  const ret = await prisma.purchaseReturn.findUnique({
    where: { id },
    include: RETURN_DETAIL_INCLUDE,
  });
  if (!ret) {
    throw new AppError('NOT_FOUND', 'Purchase return not found');
  }
  if (callerCtx.userId && !callerCtx.canViewAll && ret.createdById !== callerCtx.userId) {
    throw new AppError('FORBIDDEN', 'You can only view purchase returns you created');
  }
  const approvalHistory = await getApprovalHistoryForEntity('PURCHASE_RETURN', id);
  return serializePurchaseReturn(ret, { approvalHistory });
}

async function updatePurchaseReturn(id, data, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.purchaseReturn.findUnique({
      where: { id },
      include: { lines: true },
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Purchase return not found');
    }
    if (!canViewAll && existing.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only edit purchase returns you created');
    }
    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Purchase return in status ${existing.status} cannot be edited`
      );
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('VERSION_CONFLICT', 'Purchase return was modified concurrently');
    }

    const settings = await getPurchaseAndApprovalSettings(tx);
    const nextDateStr = data.returnDate || formatCalendarDate(existing.returnDate);
    const { parsedDate } = await validateBusinessDate(tx, nextDateStr, {
      allowFutureDate: Boolean(settings.purchase.allowFutureDate),
      checkLock: false,
      fieldName: 'returnDate',
    });

    const rawLines = data.lines || existing.lines.map((l) => ({
      purchaseLineId: l.purchaseLineId,
      warehouseId: l.warehouseId || null,
      quantity: String(l.quantity),
      rate: String(l.rate),
      remarks: l.remarks,
    }));

    const { purchase, normalized } = await validateAndBuildReturnLines(tx, {
      purchaseId: existing.purchaseId,
      rawLines,
      excludeReturnId: id,
    });

    const calc = calculatePurchaseReturn(normalized, {
      roundNetPayableToRupee: settings.purchase.roundNetPayableToRupee,
      clientTotals: data.clientTotals || null,
    });

    const warnings = await computeVendorBalanceWarnings(tx, purchase, calc.totals.netAmount);
    await tx.purchaseReturnLine.deleteMany({ where: { purchaseReturnId: id } });

    const updated = await tx.purchaseReturn.update({
      where: { id },
      data: {
        returnDate: parsedDate,
        reason: data.reason !== undefined ? data.reason.trim() : existing.reason,
        subtotal: calc.totals.subtotal,
        taxTotal: calc.totals.taxTotal,
        roundOff: calc.totals.roundOff,
        netAmount: calc.totals.netAmount,
        updatedById: actorUserId,
        version: { increment: 1 },
        lines: { create: calc.lines },
      },
      include: RETURN_DETAIL_INCLUDE,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_RETURN_UPDATED',
      entityType: 'purchase_return',
      entityId: id,
      before: { netAmount: formatMoney(existing.netAmount), version: existing.version },
      after: { netAmount: formatMoney(updated.netAmount), version: updated.version },
      ip,
      requestId,
    });

    const approvalHistory = await getApprovalHistoryForEntity('PURCHASE_RETURN', id);
    return serializePurchaseReturn(updated, { warnings, approvalHistory });
  }, TX_OPTS);
}

async function submitPurchaseReturn(id, body = {}, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "purchase_returns" WHERE "id" = ${id}::uuid FOR UPDATE`;

    const existing = await tx.purchaseReturn.findUnique({
      where: { id },
      include: { lines: true, vendor: true },
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Purchase return not found');
    }
    if (!canViewAll && existing.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only submit purchase returns you created');
    }
    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Cannot submit purchase return in status ${existing.status}`
      );
    }

    // Serialize against purchase row to prevent concurrent returns exceeding line quantity
    await tx.$executeRaw`SELECT "id" FROM "purchases" WHERE "id" = ${existing.purchaseId}::uuid FOR UPDATE`;

    const settings = await getPurchaseAndApprovalSettings(tx);
    const dateStr = formatCalendarDate(existing.returnDate);
    await validateBusinessDate(tx, dateStr, {
      allowFutureDate: Boolean(settings.purchase.allowFutureDate),
      checkLock: true,
      fieldName: 'returnDate',
    });

    const { purchase } = await validateAndBuildReturnLines(tx, {
      purchaseId: existing.purchaseId,
      rawLines: existing.lines.map((l) => ({
        purchaseLineId: l.purchaseLineId,
        warehouseId: l.warehouseId || null,
        quantity: String(l.quantity),
        rate: String(l.rate),
      })),
      excludeReturnId: id,
    });

    for (const hook of purchaseReturnSubmitHooks) {
      await hook(tx, existing, { actorUserId, ip, requestId });
    }

    const warnings = await computeVendorBalanceWarnings(tx, purchase, existing.netAmount);
    const voucherNumber = existing.voucherNumber
      || (await nextVoucherNumber(tx, 'PRT', existing.returnDate, settings.operations.financialYearStartMonth || 4));

    await tx.purchaseReturn.update({
      where: { id },
      data: {
        voucherNumber,
        status: 'PENDING_APPROVAL',
        submittedById: actorUserId,
        submittedAt: new Date(),
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await submitForApproval(
      tx,
      {
        entityType: 'PURCHASE_RETURN',
        entityId: id,
        amount: formatMoney(existing.netAmount),
        requestedById: actorUserId,
        voucherNumber,
        eventPrefix: 'PURCHASE_RETURN',
        extraEventPayload: {
          purchaseId: existing.purchaseId,
          vendorId: existing.vendorId,
          vendorName: existing.vendor?.name || null,
          returnDate: dateStr,
        },
        comment: body.comment || null,
      },
      { ip, requestId }
    );

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_RETURN_SUBMITTED',
      entityType: 'purchase_return',
      entityId: id,
      after: { voucherNumber, status: 'PENDING_APPROVAL' },
      ip,
      requestId,
    });

    const updated = await tx.purchaseReturn.findUnique({ where: { id }, include: RETURN_DETAIL_INCLUDE });
    const approvalRequests = await tx.approvalRequest.findMany({
      where: { entityType: 'PURCHASE_RETURN', entityId: id },
      orderBy: { roundNo: 'asc' },
      include: {
        policy: { select: { id: true, name: true, minAmount: true, maxAmount: true } },
        requestedBy: { select: { id: true, userCode: true, name: true } },
        steps: {
          orderBy: { levelNo: 'asc' },
          include: {
            approverRole: { select: { id: true, code: true, name: true } },
            actedBy: { select: { id: true, userCode: true, name: true } },
          },
        },
        actions: {
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { id: true, userCode: true, name: true } } },
        },
      },
    });
    const { serializeApprovalRequest } = require('../approvals/approvalService');
    return serializePurchaseReturn(updated, {
      warnings,
      approvalHistory: approvalRequests.map(serializeApprovalRequest),
    });
  }, TX_OPTS);
}

registerApprovalHandler('PURCHASE_RETURN', {
  approvePermission: 'purchases.return.approve',

  onApproved: async (tx, { entityId, actorUserId }, context) => {
    const ret = await tx.purchaseReturn.findUnique({
      where: { id: entityId },
      include: { vendor: true, purchase: { select: { voucherNumber: true } } },
    });
    if (!ret) {
      throw new AppError('NOT_FOUND', 'Purchase return not found');
    }
    if (ret.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Purchase return is not pending approval`);
    }

    const settings = await getPurchaseAndApprovalSettings(tx);
    const taxSplit = splitTaxForVendorState(ret.taxTotal, ret.vendor, settings.company);

    const postingLines = buildPurchaseReturnPostingLines({
      vendorId: ret.vendorId,
      goodsAmount: formatMoney(ret.subtotal),
      ...taxSplit,
      netReturnAmount: formatMoney(ret.netAmount),
    });

    const entry = await postingService.postEntry(
      tx,
      {
        postingKey: `PURCHASE_RETURN:${ret.id}:APPROVED`,
        entryDate: formatCalendarDate(ret.returnDate),
        voucherType: 'PURCHASE_RETURN',
        sourceType: 'PURCHASE_RETURN',
        sourceId: ret.id,
        sourceNumber: ret.voucherNumber,
        narration: `Purchase Return ${ret.voucherNumber} against ${ret.purchase?.voucherNumber || ret.purchaseId}`,
        postedBy: actorUserId,
        lines: postingLines,
      },
      {
        isSystemCaller: true,
        ip: context.ip || null,
        requestId: context.requestId || null,
        fyStartMonth: settings.operations.financialYearStartMonth || 4,
      }
    );

    await tx.purchaseReturn.update({
      where: { id: entityId },
      data: {
        status: 'APPROVED',
        approvedById: actorUserId,
        approvedAt: new Date(),
        journalEntryId: entry.id,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    return { journalEntryId: entry.id };
  },

  onRejected: async (tx, { entityId, actorUserId }) => {
    await tx.purchaseReturn.update({
      where: { id: entityId },
      data: { status: 'REJECTED', updatedById: actorUserId, version: { increment: 1 } },
    });
  },

  onReturned: async (tx, { entityId, actorUserId }) => {
    await tx.purchaseReturn.update({
      where: { id: entityId },
      data: { status: 'RETURNED', updatedById: actorUserId, version: { increment: 1 } },
    });
  },

  getSummariesMap: async (ids) => {
    if (!ids || ids.length === 0) return new Map();
    const rows = await prisma.purchaseReturn.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        voucherNumber: true,
        returnDate: true,
        vendorId: true,
        netAmount: true,
        status: true,
        createdById: true,
        vendor: { select: { name: true, code: true } },
      },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          voucherNumber: r.voucherNumber,
          documentDate: formatCalendarDate(r.returnDate),
          vendorId: r.vendorId,
          vendorName: r.vendor?.name || null,
          amount: formatMoney(r.netAmount),
          status: r.status,
          createdById: r.createdById,
        },
      ])
    );
  },
});

async function actOnPurchaseReturn(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const ret = await tx.purchaseReturn.findUnique({
      where: { id },
      include: { vendor: { select: { name: true } } },
    });
    if (!ret) {
      throw new AppError('NOT_FOUND', 'Purchase return not found');
    }
    if (ret.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Purchase return is in status ${ret.status}`);
    }

    await actOnApproval(
      tx,
      {
        entityType: 'PURCHASE_RETURN',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: ret.createdById,
        voucherNumber: ret.voucherNumber,
        eventPrefix: 'PURCHASE_RETURN',
        extraEventPayload: {
          purchaseId: ret.purchaseId,
          vendorId: ret.vendorId,
          vendorName: ret.vendor?.name || null,
          returnDate: formatCalendarDate(ret.returnDate),
        },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);

  return getPurchaseReturnById(id, { canViewAll: true, userId: actorUserId });
}

async function cancelPurchaseReturn(
  id,
  { reason, reversalDate = null },
  { actorUserId, canEditDraft = false, canCancelApproved = false, canViewAll = true, ip = null, requestId = null }
) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required (min 3 chars)' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "purchase_returns" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.purchaseReturn.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Purchase return not found');
    }

    if (existing.status === 'DRAFT' || existing.status === 'RETURNED') {
      if (!canEditDraft && !canCancelApproved) {
        throw new AppError('FORBIDDEN', 'Missing permission to cancel draft purchase return');
      }
      if (!canViewAll && existing.createdById !== actorUserId) {
        throw new AppError('FORBIDDEN', 'You can only cancel your own draft purchase returns');
      }
      await tx.purchaseReturn.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorUserId,
          cancelledAt: new Date(),
          cancelReason: trimmedReason,
          updatedById: actorUserId,
          version: { increment: 1 },
        },
      });
    } else if (existing.status === 'APPROVED') {
      if (!canCancelApproved) {
        throw new AppError('FORBIDDEN', 'Only Owner (purchases.cancel) may cancel an approved purchase return');
      }
      if (existing.journalEntryId) {
        await postingService.reverseEntry(
          tx,
          {
            entryId: existing.journalEntryId,
            reversalDate: reversalDate || formatCalendarDate(existing.returnDate),
            reason: `Purchase Return ${existing.voucherNumber} cancelled: ${trimmedReason}`,
            postedBy: actorUserId,
          },
          { ip, requestId }
        );
      }
      await tx.purchaseReturn.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorUserId,
          cancelledAt: new Date(),
          cancelReason: trimmedReason,
          updatedById: actorUserId,
          version: { increment: 1 },
        },
      });
      for (const hook of purchaseReturnCancelledHooks) {
        await hook(tx, existing, {
          actorUserId,
          reason: trimmedReason,
          reversalDate: reversalDate || formatCalendarDate(existing.returnDate),
          ip,
          requestId,
        });
      }
    } else {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel purchase return in status ${existing.status}`);
    }

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.PURCHASE_RETURN_CANCELLED,
      entityType: 'PURCHASE_RETURN',
      entityId: id,
      payload: {
        voucherNumber: existing.voucherNumber,
        previousStatus: existing.status,
        reason: trimmedReason,
        cancelledById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: existing.status === 'APPROVED' ? 'PURCHASE_RETURN_APPROVED_CANCELLED' : 'PURCHASE_RETURN_CANCELLED',
      entityType: 'purchase_return',
      entityId: id,
      before: { status: existing.status },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });

    const updated = await tx.purchaseReturn.findUnique({ where: { id }, include: RETURN_DETAIL_INCLUDE });
    return serializePurchaseReturn(updated);
  }, TX_OPTS);
}

module.exports = {
  registerPurchaseReturnSubmitHook,
  registerPurchaseReturnCancelledHook,
  getReturnablePurchaseDetails,
  createPurchaseReturn,
  listPurchaseReturns,
  getPurchaseReturnById,
  updatePurchaseReturn,
  submitPurchaseReturn,
  actOnPurchaseReturn,
  cancelPurchaseReturn,
};
