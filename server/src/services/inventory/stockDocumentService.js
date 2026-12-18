const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { computeLineWeightKg, formatQty } = require('../purchases/purchaseCalculator');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const stockService = require('./stockService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

const DOC_LIST_INCLUDE = {
  warehouse: { select: { id: true, code: true, name: true } },
  fromWarehouse: { select: { id: true, code: true, name: true } },
  toWarehouse: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
  reversedBy: { select: { id: true, userCode: true, name: true } },
};

const DOC_DETAIL_INCLUDE = {
  ...DOC_LIST_INCLUDE,
  submittedBy: { select: { id: true, userCode: true, name: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, code: true, name: true, unit: true, bagWeightKg: true } },
    },
  },
};

function serializeStockDocument(doc, extra = {}) {
  if (!doc) return null;
  return {
    id: doc.id,
    documentNumber: doc.documentNumber,
    type: doc.type,
    documentDate: formatCalendarDate(doc.documentDate),
    warehouseId: doc.warehouseId,
    warehouse: doc.warehouse || null,
    fromWarehouseId: doc.fromWarehouseId,
    fromWarehouse: doc.fromWarehouse || null,
    toWarehouseId: doc.toWarehouseId,
    toWarehouse: doc.toWarehouse || null,
    direction: doc.direction,
    status: doc.status,
    reason: doc.reason,
    reference: doc.reference,
    totalWeightKg: formatQty(doc.totalWeightKg),
    createdById: doc.createdById,
    createdBy: doc.createdBy || null,
    submittedById: doc.submittedById,
    submittedBy: doc.submittedBy || null,
    submittedAt: doc.submittedAt,
    approvedById: doc.approvedById,
    approvedBy: doc.approvedBy || null,
    approvedAt: doc.approvedAt,
    postedAt: doc.postedAt,
    reversedById: doc.reversedById,
    reversedBy: doc.reversedBy || null,
    reversedAt: doc.reversedAt,
    reverseReason: doc.reverseReason,
    version: doc.version,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(doc.lines !== undefined
      ? {
          lines: (doc.lines || []).map((l) => ({
            id: l.id,
            lineNo: l.lineNo,
            productId: l.productId,
            product: l.product || null,
            quantity: formatQty(l.quantity),
            unit: l.unit,
            bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? formatQty(l.bagWeightKg) : null,
            weightKg: formatQty(l.weightKg),
            remarks: l.remarks,
          })),
        }
      : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
    ...(extra.stockMovements !== undefined ? { stockMovements: extra.stockMovements } : {}),
  };
}

async function prepareDocumentLines(tx, rawLines, defaultBagWeightKg = 50) {
  const productIds = [...new Set((rawLines || []).map((l) => l.productId).filter(Boolean))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, code: true, name: true, unit: true, bagWeightKg: true, isActive: true },
  });
  const prodMap = new Map(products.map((p) => [p.id, p]));

  let totalWeightKg = new Decimal(0);
  const built = [];

  for (let i = 0; i < (rawLines || []).length; i += 1) {
    const raw = rawLines[i];
    const prod = prodMap.get(raw.productId);
    if (!prod || !prod.isActive) {
      throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: product not found or inactive`, [
        { field: `lines.${i}.productId`, message: 'Valid active product is required' },
      ]);
    }
    const unit = (raw.unit || prod.unit || 'KG').toUpperCase();
    const bagWt = raw.bagWeightKg !== undefined && raw.bagWeightKg !== null && raw.bagWeightKg !== ''
      ? raw.bagWeightKg
      : (prod.bagWeightKg !== null && prod.bagWeightKg !== undefined
        ? String(prod.bagWeightKg)
        : String(defaultBagWeightKg));

    const wt = computeLineWeightKg({
      quantity: raw.quantity,
      unit,
      bagWeightKg: bagWt,
    });
    totalWeightKg = totalWeightKg.plus(wt.weightKg);

    built.push({
      lineNo: i + 1,
      productId: prod.id,
      quantity: formatQty(wt.quantity),
      unit: wt.unit,
      bagWeightKg: wt.bagWeightKg ? formatQty(wt.bagWeightKg) : null,
      weightKg: formatQty(wt.weightKg),
      remarks: raw.remarks ? raw.remarks.trim() : null,
    });
  }

  return { lines: built, totalWeightKg };
}

async function fetchFullDocument(tx, id) {
  const client = tx || prisma;
  const doc = await client.stockDocument.findUnique({
    where: { id },
    include: DOC_DETAIL_INCLUDE,
  });
  if (!doc) {
    throw new AppError('NOT_FOUND', 'Stock document not found');
  }

  const movements = await client.stockMovement.findMany({
    where: { sourceId: id, sourceType: { in: ['STOCK_DOCUMENT', 'REVERSAL'] } },
    include: {
      warehouse: { select: { id: true, code: true, name: true } },
      product: { select: { id: true, code: true, name: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const extra = {
    stockMovements: movements.map(stockService.serializeMovement),
  };
  if (doc.type === 'ADJUSTMENT') {
    extra.approvalHistory = await getApprovalHistoryForEntity('STOCK_ADJUSTMENT', id, client);
  }
  return serializeStockDocument(doc, extra);
}

/**
 * Validate active warehouse & open FY/lock date for immediate posting documents.
 */
async function validateDocumentDateAndWarehouses(tx, { documentDate, warehouseId = null, fromWarehouseId = null, toWarehouseId = null }) {
  const dateStr = documentDate || getTodayIstDateString();
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) {
    throw new AppError('VALIDATION_ERROR', 'documentDate must be YYYY-MM-DD');
  }
  if (dateStr > getTodayIstDateString()) {
    throw new AppError('VALIDATION_ERROR', 'documentDate cannot be in the future');
  }
  await resolveOpenFinancialYearAndCheckLock(tx, dateStr);

  if (warehouseId) {
    const wh = await tx.warehouse.findUnique({ where: { id: warehouseId }, select: { id: true, name: true, isActive: true } });
    if (!wh || !wh.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Warehouse not found or inactive', [{ field: 'warehouseId', message: 'Valid active warehouse is required' }]);
    }
  }
  if (fromWarehouseId || toWarehouseId) {
    if (!fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId) {
      throw new AppError('VALIDATION_ERROR', 'Source and destination godowns must both be specified and distinct');
    }
    const [fromWh, toWh] = await Promise.all([
      tx.warehouse.findUnique({ where: { id: fromWarehouseId }, select: { id: true, name: true, isActive: true } }),
      tx.warehouse.findUnique({ where: { id: toWarehouseId }, select: { id: true, name: true, isActive: true } }),
    ]);
    if (!fromWh || !fromWh.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Source warehouse not found or inactive');
    }
    if (!toWh || !toWh.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Destination warehouse not found or inactive');
    }
  }

  return { dateStr, parsedDate: parsed };
}

/**
 * POST /stock/dispatches -> creates DISPATCH doc + posts outward stock movements atomically.
 */
async function createDispatch(data, { actorUserId, ip = null, requestId = null }) {
  const reason = data.reason?.trim() || '';
  if (reason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Dispatch reason (min 3 chars) is required');
  }

  return prisma.$transaction(async (tx) => {
    const settings = await stockService.getInventorySettings(tx);
    const { dateStr, parsedDate } = await validateDocumentDateAndWarehouses(tx, {
      documentDate: data.documentDate,
      warehouseId: data.warehouseId,
    });
    const { lines, totalWeightKg } = await prepareDocumentLines(tx, data.lines, settings.operations.bagWeightKg || 50);

    await stockService.lockStockBalancePairs(
      tx,
      lines.map((l) => ({ warehouseId: data.warehouseId, productId: l.productId }))
    );

    const fyStartMonth = settings.operations.financialYearStartMonth || 4;
    const documentNumber = await nextVoucherNumber(tx, 'DSP', parsedDate, fyStartMonth);

    const created = await tx.stockDocument.create({
      data: {
        documentNumber,
        type: 'DISPATCH',
        documentDate: parsedDate,
        warehouseId: data.warehouseId,
        direction: 'OUT',
        status: 'POSTED',
        reason,
        reference: data.reference ? data.reference.trim() : null,
        totalWeightKg: formatQty(totalWeightKg),
        createdById: actorUserId,
        postedAt: new Date(),
        lines: { create: lines },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });

    for (const line of created.lines) {
      await stockService.postMovement(
        tx,
        {
          postingKey: `STOCK_DOC:${created.id}:DISPATCH:${line.id}`,
          movementDate: dateStr,
          warehouseId: data.warehouseId,
          productId: line.productId,
          movementType: 'DISPATCH',
          enteredQuantity: formatQty(line.quantity),
          enteredUnit: line.unit,
          bagWeightKg: line.bagWeightKg ? String(line.bagWeightKg) : null,
          sourceType: 'STOCK_DOCUMENT',
          sourceId: created.id,
          sourceLineId: line.id,
          sourceNumber: documentNumber,
          reason: `Dispatch ${documentNumber}: ${reason}`,
          createdById: actorUserId,
        },
        { ip, requestId }
      );
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_DISPATCH_POSTED',
      entityType: 'stock_document',
      entityId: created.id,
      after: { documentNumber, warehouseId: data.warehouseId, totalWeightKg: formatQty(totalWeightKg), reason },
      ip,
      requestId,
    });

    return fetchFullDocument(tx, created.id);
  }, TX_OPTS);
}

/**
 * POST /stock/transfers -> creates TRANSFER doc + paired TRANSFER_OUT and TRANSFER_IN movements.
 */
async function createTransfer(data, { actorUserId, ip = null, requestId = null }) {
  const reason = data.reason?.trim() || 'Inter-godown transfer';

  return prisma.$transaction(async (tx) => {
    const settings = await stockService.getInventorySettings(tx);
    const { dateStr, parsedDate } = await validateDocumentDateAndWarehouses(tx, {
      documentDate: data.documentDate,
      fromWarehouseId: data.fromWarehouseId,
      toWarehouseId: data.toWarehouseId,
    });
    const { lines, totalWeightKg } = await prepareDocumentLines(tx, data.lines, settings.operations.bagWeightKg || 50);

    // Lock all affected (from, product) and (to, product) pairs deterministically
    const lockPairs = [];
    for (const l of lines) {
      lockPairs.push({ warehouseId: data.fromWarehouseId, productId: l.productId });
      lockPairs.push({ warehouseId: data.toWarehouseId, productId: l.productId });
    }
    await stockService.lockStockBalancePairs(tx, lockPairs);

    const fyStartMonth = settings.operations.financialYearStartMonth || 4;
    const documentNumber = await nextVoucherNumber(tx, 'TRF', parsedDate, fyStartMonth);

    const created = await tx.stockDocument.create({
      data: {
        documentNumber,
        type: 'TRANSFER',
        documentDate: parsedDate,
        fromWarehouseId: data.fromWarehouseId,
        toWarehouseId: data.toWarehouseId,
        status: 'POSTED',
        reason,
        reference: data.reference ? data.reference.trim() : null,
        totalWeightKg: formatQty(totalWeightKg),
        createdById: actorUserId,
        postedAt: new Date(),
        lines: { create: lines },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });

    for (const line of created.lines) {
      await stockService.postMovement(
        tx,
        {
          postingKey: `STOCK_DOC:${created.id}:TRF_OUT:${line.id}`,
          movementDate: dateStr,
          warehouseId: data.fromWarehouseId,
          productId: line.productId,
          movementType: 'TRANSFER_OUT',
          enteredQuantity: formatQty(line.quantity),
          enteredUnit: line.unit,
          bagWeightKg: line.bagWeightKg ? String(line.bagWeightKg) : null,
          sourceType: 'STOCK_DOCUMENT',
          sourceId: created.id,
          sourceLineId: line.id,
          sourceNumber: documentNumber,
          reason: `Transfer Out ${documentNumber}: ${reason}`,
          createdById: actorUserId,
        },
        { ip, requestId }
      );

      await stockService.postMovement(
        tx,
        {
          postingKey: `STOCK_DOC:${created.id}:TRF_IN:${line.id}`,
          movementDate: dateStr,
          warehouseId: data.toWarehouseId,
          productId: line.productId,
          movementType: 'TRANSFER_IN',
          enteredQuantity: formatQty(line.quantity),
          enteredUnit: line.unit,
          bagWeightKg: line.bagWeightKg ? String(line.bagWeightKg) : null,
          sourceType: 'STOCK_DOCUMENT',
          sourceId: created.id,
          sourceLineId: line.id,
          sourceNumber: documentNumber,
          reason: `Transfer In ${documentNumber}: ${reason}`,
          createdById: actorUserId,
        },
        { ip, requestId }
      );
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_TRANSFER_POSTED',
      entityType: 'stock_document',
      entityId: created.id,
      after: {
        documentNumber,
        fromWarehouseId: data.fromWarehouseId,
        toWarehouseId: data.toWarehouseId,
        totalWeightKg: formatQty(totalWeightKg),
      },
      ip,
      requestId,
    });

    return fetchFullDocument(tx, created.id);
  }, TX_OPTS);
}

/**
 * POST /stock/opening-stock -> creates OPENING_STOCK doc + OPENING movements.
 * Guards against duplicate active OPENING stock per (warehouseId, productId).
 */
async function createOpeningStock(data, { actorUserId, ip = null, requestId = null }) {
  const reason = data.reason?.trim() || 'Opening stock balance';

  return prisma.$transaction(async (tx) => {
    const settings = await stockService.getInventorySettings(tx);
    const { dateStr, parsedDate } = await validateDocumentDateAndWarehouses(tx, {
      documentDate: data.documentDate,
      warehouseId: data.warehouseId,
    });
    const { lines, totalWeightKg } = await prepareDocumentLines(tx, data.lines, settings.operations.bagWeightKg || 50);

    await stockService.lockStockBalancePairs(
      tx,
      lines.map((l) => ({ warehouseId: data.warehouseId, productId: l.productId }))
    );

    const existingOpenings = await tx.stockMovement.findMany({
      where: {
        warehouseId: data.warehouseId,
        productId: { in: lines.map((l) => l.productId) },
        movementType: 'OPENING',
        reversedBy: null,
      },
      select: { productId: true, sourceNumber: true },
    });
    if (existingOpenings.length > 0) {
      throw new AppError(
        'ALREADY_POSTED',
        `Opening stock already posted for product in this warehouse (${existingOpenings[0].sourceNumber || 'existing entry'}). Reverse the prior opening document or post an adjustment.`,
        [{ field: 'lines', message: 'Duplicate opening stock for warehouse & product' }]
      );
    }

    const fyStartMonth = settings.operations.financialYearStartMonth || 4;
    const documentNumber = await nextVoucherNumber(tx, 'OPS', parsedDate, fyStartMonth);

    const created = await tx.stockDocument.create({
      data: {
        documentNumber,
        type: 'OPENING_STOCK',
        documentDate: parsedDate,
        warehouseId: data.warehouseId,
        direction: 'IN',
        status: 'POSTED',
        reason,
        reference: data.reference ? data.reference.trim() : null,
        totalWeightKg: formatQty(totalWeightKg),
        createdById: actorUserId,
        postedAt: new Date(),
        lines: { create: lines },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });

    for (const line of created.lines) {
      await stockService.postMovement(
        tx,
        {
          postingKey: `STOCK_DOC:${created.id}:OPENING:${line.id}`,
          movementDate: dateStr,
          warehouseId: data.warehouseId,
          productId: line.productId,
          movementType: 'OPENING',
          enteredQuantity: formatQty(line.quantity),
          enteredUnit: line.unit,
          bagWeightKg: line.bagWeightKg ? String(line.bagWeightKg) : null,
          sourceType: 'STOCK_DOCUMENT',
          sourceId: created.id,
          sourceLineId: line.id,
          sourceNumber: documentNumber,
          reason: `Opening stock ${documentNumber}`,
          createdById: actorUserId,
        },
        { ip, requestId }
      );
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_OPENING_POSTED',
      entityType: 'stock_document',
      entityId: created.id,
      after: { documentNumber, warehouseId: data.warehouseId, totalWeightKg: formatQty(totalWeightKg) },
      ip,
      requestId,
    });

    return fetchFullDocument(tx, created.id);
  }, TX_OPTS);
}

/**
 * Adjustments workflow: DRAFT -> PENDING_APPROVAL -> POSTED (via M3 approval engine!)
 */
function adjustmentWeightForPolicy(totalWeightKg) {
  const dec = toDecimal(totalWeightKg);
  if (dec.gt(100) && dec.toDecimalPlaces(2).lte(100)) {
    return '100.01';
  }
  return dec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

async function submitAdjustmentInTx(tx, docId, { actorUserId, comment = null, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "stock_documents" WHERE "id" = ${docId}::uuid FOR UPDATE`;
  const existing = await tx.stockDocument.findUnique({
    where: { id: docId },
    include: { lines: true, warehouse: { select: { name: true } } },
  });
  if (!existing || existing.type !== 'ADJUSTMENT') {
    throw new AppError('NOT_FOUND', 'Stock adjustment document not found');
  }
  if (!['DRAFT', 'RETURNED'].includes(existing.status)) {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit adjustment in status ${existing.status}`);
  }

  const settings = await stockService.getInventorySettings(tx);
  const dateStr = formatCalendarDate(existing.documentDate);
  await validateDocumentDateAndWarehouses(tx, {
    documentDate: dateStr,
    warehouseId: existing.warehouseId,
  });

  const fyStartMonth = settings.operations.financialYearStartMonth || 4;
  const documentNumber = existing.documentNumber || await nextVoucherNumber(tx, 'ADJ', existing.documentDate, fyStartMonth);

  await tx.stockDocument.update({
    where: { id: docId },
    data: {
      documentNumber,
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      version: { increment: 1 },
    },
  });

  await submitForApproval(
    tx,
    {
      entityType: 'STOCK_ADJUSTMENT',
      entityId: docId,
      amount: adjustmentWeightForPolicy(existing.totalWeightKg),
      requestedById: actorUserId,
      voucherNumber: documentNumber,
      eventPrefix: 'STOCK_ADJUSTMENT',
      extraEventPayload: {
        warehouseId: existing.warehouseId,
        warehouseName: existing.warehouse?.name || null,
        direction: existing.direction,
        totalWeightKg: formatQty(existing.totalWeightKg),
      },
      comment,
    },
    { ip, requestId }
  );

  await logActivity(tx, {
    userId: actorUserId,
    action: 'STOCK_ADJUSTMENT_SUBMITTED',
    entityType: 'stock_document',
    entityId: docId,
    after: { documentNumber, status: 'PENDING_APPROVAL', totalWeightKg: formatQty(existing.totalWeightKg) },
    ip,
    requestId,
  });

  return fetchFullDocument(tx, docId);
}

async function createAdjustment(data, { actorUserId, ip = null, requestId = null }) {
  const reason = data.reason?.trim() || '';
  if (reason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Adjustment reason (min 3 chars) is required');
  }

  return prisma.$transaction(async (tx) => {
    const settings = await stockService.getInventorySettings(tx);
    const { parsedDate } = await validateDocumentDateAndWarehouses(tx, {
      documentDate: data.documentDate,
      warehouseId: data.warehouseId,
    });
    const { lines, totalWeightKg } = await prepareDocumentLines(tx, data.lines, settings.operations.bagWeightKg || 50);

    const created = await tx.stockDocument.create({
      data: {
        type: 'ADJUSTMENT',
        documentDate: parsedDate,
        warehouseId: data.warehouseId,
        direction: data.direction,
        status: 'DRAFT',
        reason,
        reference: data.reference ? data.reference.trim() : null,
        totalWeightKg: formatQty(totalWeightKg),
        createdById: actorUserId,
        lines: { create: lines },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_ADJUSTMENT_CREATED',
      entityType: 'stock_document',
      entityId: created.id,
      after: { warehouseId: data.warehouseId, direction: data.direction, totalWeightKg: formatQty(totalWeightKg) },
      ip,
      requestId,
    });

    if (data.submit) {
      return submitAdjustmentInTx(tx, created.id, { actorUserId, comment: data.comment || null, ip, requestId });
    }

    return fetchFullDocument(tx, created.id);
  }, TX_OPTS);
}

async function submitAdjustment(id, body = {}, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(
    (tx) => submitAdjustmentInTx(tx, id, { actorUserId, comment: body.comment || null, ip, requestId }),
    TX_OPTS
  );
}

registerApprovalHandler('STOCK_ADJUSTMENT', {
  approvePermission: 'inventory.adjustment.approve',

  onApproved: async (tx, { entityId, actorUserId }, context) => {
    const doc = await tx.stockDocument.findUnique({
      where: { id: entityId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!doc || doc.type !== 'ADJUSTMENT') {
      throw new AppError('NOT_FOUND', 'Stock adjustment document not found');
    }
    if (doc.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Adjustment is in status ${doc.status}`);
    }

    const dateStr = formatCalendarDate(doc.documentDate);
    await resolveOpenFinancialYearAndCheckLock(tx, dateStr);

    await stockService.lockStockBalancePairs(
      tx,
      doc.lines.map((l) => ({ warehouseId: doc.warehouseId, productId: l.productId }))
    );

    const movementType = doc.direction === 'IN' ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT';
    for (const line of doc.lines) {
      await stockService.postMovement(
        tx,
        {
          postingKey: `STOCK_DOC:${doc.id}:ADJ:${line.id}`,
          movementDate: dateStr,
          warehouseId: doc.warehouseId,
          productId: line.productId,
          movementType,
          enteredQuantity: formatQty(line.quantity),
          enteredUnit: line.unit,
          bagWeightKg: line.bagWeightKg ? String(line.bagWeightKg) : null,
          sourceType: 'STOCK_DOCUMENT',
          sourceId: doc.id,
          sourceLineId: line.id,
          sourceNumber: doc.documentNumber,
          reason: `Adjustment ${doc.documentNumber} (${doc.direction}): ${doc.reason}`,
          createdById: actorUserId,
        },
        { ip: context.ip || null, requestId: context.requestId || null }
      );
    }

    await tx.stockDocument.update({
      where: { id: entityId },
      data: {
        status: 'POSTED',
        approvedById: actorUserId,
        approvedAt: new Date(),
        postedAt: new Date(),
        version: { increment: 1 },
      },
    });

    return { documentNumber: doc.documentNumber, status: 'POSTED' };
  },

  onRejected: async (tx, { entityId }) => {
    await tx.stockDocument.update({
      where: { id: entityId },
      data: { status: 'REJECTED', version: { increment: 1 } },
    });
  },

  onReturned: async (tx, { entityId }) => {
    await tx.stockDocument.update({
      where: { id: entityId },
      data: { status: 'RETURNED', version: { increment: 1 } },
    });
  },

  getSummariesMap: async (ids) => {
    if (!ids || ids.length === 0) return new Map();
    const rows = await prisma.stockDocument.findMany({
      where: { id: { in: ids } },
      include: { warehouse: { select: { name: true, code: true } } },
    });
    return new Map(
      rows.map((d) => [
        d.id,
        {
          id: d.id,
          voucherNumber: d.documentNumber,
          documentDate: formatCalendarDate(d.documentDate),
          warehouseId: d.warehouseId,
          warehouseName: d.warehouse?.name || null,
          direction: d.direction,
          totalWeightKg: formatQty(d.totalWeightKg),
          status: d.status,
          createdById: d.createdById,
        },
      ])
    );
  },
});

async function actOnAdjustment(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const doc = await tx.stockDocument.findUnique({
      where: { id },
      include: { warehouse: { select: { name: true } } },
    });
    if (!doc || doc.type !== 'ADJUSTMENT') {
      throw new AppError('NOT_FOUND', 'Stock adjustment document not found');
    }
    if (doc.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Adjustment is in status ${doc.status}`);
    }

    await actOnApproval(
      tx,
      {
        entityType: 'STOCK_ADJUSTMENT',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: doc.createdById,
        voucherNumber: doc.documentNumber,
        eventPrefix: 'STOCK_ADJUSTMENT',
        extraEventPayload: {
          warehouseId: doc.warehouseId,
          warehouseName: doc.warehouse?.name || null,
          direction: doc.direction,
          totalWeightKg: formatQty(doc.totalWeightKg),
        },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);

  return fetchFullDocument(prisma, id);
}

/**
 * POST /stock/documents/:id/reverse -> Reverses a POSTED stock document atomically.
 */
async function reverseStockDocument(id, { reason, reversalDate = null }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Reversal reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "stock_documents" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await tx.stockDocument.findUnique({
      where: { id },
      include: { lines: true },
    });
    if (!doc) {
      throw new AppError('NOT_FOUND', 'Stock document not found');
    }
    if (doc.status === 'REVERSED') {
      throw new AppError('ALREADY_REVERSED', `Stock document ${doc.documentNumber} has already been reversed`);
    }
    if (doc.status !== 'POSTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Only POSTED stock documents can be reversed (current: ${doc.status})`);
    }

    const revDateStr = reversalDate || formatCalendarDate(doc.documentDate);
    const revParsed = parseCalendarDate(revDateStr);
    if (!revParsed) {
      throw new AppError('VALIDATION_ERROR', 'reversalDate must be YYYY-MM-DD');
    }
    if (revDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'reversalDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    const movements = await tx.stockMovement.findMany({
      where: { sourceType: 'STOCK_DOCUMENT', sourceId: id, reversedBy: null },
      orderBy: { createdAt: 'asc' },
    });

    await stockService.lockStockBalancePairs(
      tx,
      movements.map((m) => ({ warehouseId: m.warehouseId, productId: m.productId }))
    );

    for (const mov of movements) {
      await stockService.reverseMovement(
        tx,
        {
          movementId: mov.id,
          postingKey: `STOCK_DOC:${id}:REV:${mov.id}`,
          reversalDate: revDateStr,
          sourceType: 'REVERSAL',
          sourceId: id,
          sourceLineId: mov.sourceLineId,
          sourceNumber: doc.documentNumber,
          reason: `Reversal of ${doc.documentNumber}: ${trimmedReason}`,
          createdById: actorUserId,
        },
        { ip, requestId, insufficientErrorCode: 'INSUFFICIENT_STOCK_TO_REVERSE' }
      );
    }

    await tx.stockDocument.update({
      where: { id },
      data: {
        status: 'REVERSED',
        reversedById: actorUserId,
        reversedAt: new Date(),
        reverseReason: trimmedReason,
        version: { increment: 1 },
      },
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.STOCK_DOCUMENT_REVERSED,
      entityType: 'STOCK_DOCUMENT',
      entityId: id,
      payload: {
        documentNumber: doc.documentNumber,
        type: doc.type,
        reason: trimmedReason,
        reversedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_DOCUMENT_REVERSED',
      entityType: 'stock_document',
      entityId: id,
      before: { status: 'POSTED' },
      after: { status: 'REVERSED', reason: trimmedReason },
      ip,
      requestId,
    });

    return fetchFullDocument(tx, id);
  }, TX_OPTS);
}

async function listStockDocuments(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.type) where.type = query.type;
  if (query.status) where.status = query.status;
  if (query.warehouseId) {
    where.OR = [
      { warehouseId: query.warehouseId },
      { fromWarehouseId: query.warehouseId },
      { toWarehouseId: query.warehouseId },
    ];
  }
  if (query.from || query.to) {
    where.documentDate = {};
    if (query.from) {
      const f = parseCalendarDate(query.from);
      if (f) where.documentDate.gte = f;
    }
    if (query.to) {
      const t = parseCalendarDate(query.to);
      if (t) where.documentDate.lte = t;
    }
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    const textOr = [
      { documentNumber: { contains: term, mode: 'insensitive' } },
      { reason: { contains: term, mode: 'insensitive' } },
      { reference: { contains: term, mode: 'insensitive' } },
    ];
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { OR: textOr }];
      delete where.OR;
    } else {
      where.OR = textOr;
    }
  }

  const [rows, total] = await Promise.all([
    prisma.stockDocument.findMany({
      where,
      include: DOC_LIST_INCLUDE,
      orderBy: [{ documentDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.stockDocument.count({ where }),
  ]);

  return { items: rows.map((r) => serializeStockDocument(r)), total, page, pageSize };
}

async function getStockDocumentById(id) {
  return fetchFullDocument(prisma, id);
}

/**
 * M6 Hook: Creates posted DISPATCH StockDocument(s) with sourceType='SALES_INVOICE' inside invoice approval tx.
 */
async function createInvoiceDispatchesInTx(
  tx,
  { invoiceId, invoiceNumber, invoiceDate, lines, actorUserId, stockCheckMode = 'BLOCK', ip = null, requestId = null }
) {
  const settings = await stockService.getInventorySettings(tx);
  const dateStr = formatCalendarDate(invoiceDate);
  const parsedDate = parseCalendarDate(dateStr);
  const fyStartMonth = settings.operations.financialYearStartMonth || 4;

  // Group invoice lines by warehouseId so each StockDocument corresponds cleanly to one warehouse
  const byWh = new Map();
  for (const l of lines) {
    if (!byWh.has(l.warehouseId)) byWh.set(l.warehouseId, []);
    byWh.get(l.warehouseId).push(l);
  }

  const allPairs = lines.map((l) => ({ warehouseId: l.warehouseId, productId: l.productId }));
  const balMap = await stockService.lockStockBalancePairs(tx, allPairs);

  // If stockCheckMode === 'WARN' and allowNegativeStock is false, detect shortfall before attempting movements
  if (stockCheckMode === 'WARN' && !settings.inventory.allowNegativeStock) {
    const requiredByPair = new Map();
    for (const l of lines) {
      const k = `${l.warehouseId}:${l.productId}`;
      requiredByPair.set(k, (requiredByPair.get(k) || new Decimal(0)).plus(toDecimal(l.quantityKg)));
    }
    const shortages = [];
    for (const [k, reqKg] of requiredByPair.entries()) {
      const availKg = balMap.get(k) || new Decimal(0);
      if (availKg.lt(reqKg)) {
        shortages.push(`${k} (avail ${formatQty(availKg)} KG < req ${formatQty(reqKg)} KG)`);
      }
    }
    if (shortages.length > 0) {
      return {
        skippedDueToWarn: true,
        primaryDocumentId: null,
        documents: [],
        warning: `Stock dispatch skipped under sales.stockCheck=WARN: insufficient stock for ${shortages.join('; ')}`,
      };
    }
  }

  const createdDocs = [];
  for (const [whId, whLines] of byWh.entries()) {
    const totalWhKg = whLines.reduce((sum, l) => sum.plus(toDecimal(l.quantityKg)), new Decimal(0));
    const docNumber = await nextVoucherNumber(tx, 'DSP', parsedDate, fyStartMonth);

    const doc = await tx.stockDocument.create({
      data: {
        documentNumber: docNumber,
        type: 'DISPATCH',
        documentDate: parsedDate,
        warehouseId: whId,
        direction: 'OUT',
        status: 'POSTED',
        reason: `Dispatch for Sales Invoice ${invoiceNumber}`,
        reference: invoiceNumber,
        sourceType: 'SALES_INVOICE',
        sourceId: invoiceId,
        totalWeightKg: formatQty(totalWhKg),
        createdById: actorUserId,
        approvedById: actorUserId,
        approvedAt: new Date(),
        postedAt: new Date(),
        lines: {
          create: whLines.map((l, idx) => ({
            lineNo: idx + 1,
            productId: l.productId,
            quantity: formatQty(l.quantity),
            unit: l.unit,
            bagWeightKg: l.bagWeightKg ? formatQty(l.bagWeightKg) : null,
            weightKg: formatQty(l.quantityKg),
            remarks: `Invoice ${invoiceNumber} line ${l.lineNo}`,
          })),
        },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });

    for (const dl of doc.lines) {
      await stockService.postMovement(
        tx,
        {
          postingKey: `STOCK_DOC:${doc.id}:DISPATCH:${dl.id}`,
          movementDate: dateStr,
          warehouseId: whId,
          productId: dl.productId,
          movementType: 'DISPATCH',
          enteredQuantity: formatQty(dl.quantity),
          enteredUnit: dl.unit,
          bagWeightKg: dl.bagWeightKg ? String(dl.bagWeightKg) : null,
          sourceType: 'STOCK_DOCUMENT',
          sourceId: doc.id,
          sourceLineId: dl.id,
          sourceNumber: invoiceNumber,
          reason: `Sales Dispatch ${docNumber} for Invoice ${invoiceNumber}`,
          createdById: actorUserId,
        },
        { ip, requestId }
      );
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_DISPATCH_POSTED',
      entityType: 'stock_document',
      entityId: doc.id,
      after: { documentNumber: docNumber, warehouseId: whId, sourceType: 'SALES_INVOICE', sourceId: invoiceId },
      ip,
      requestId,
    });

    createdDocs.push(doc);
  }

  return {
    skippedDueToWarn: false,
    primaryDocumentId: createdDocs[0]?.id || null,
    documents: createdDocs,
    warning: null,
  };
}

/**
 * M6 Hook: Reverses all POSTED DISPATCH StockDocuments belonging to a cancelled SalesInvoice.
 */
async function reverseInvoiceDispatchesInTx(
  tx,
  { invoiceId, invoiceNumber, dispatchDocumentId = null, reason, reversalDate, actorUserId, ip = null, requestId = null }
) {
  const docs = await tx.stockDocument.findMany({
    where: {
      status: 'POSTED',
      OR: [
        { sourceType: 'SALES_INVOICE', sourceId: invoiceId },
        ...(dispatchDocumentId ? [{ id: dispatchDocumentId }] : []),
      ],
    },
    orderBy: { createdAt: 'asc' },
  });

  if (docs.length === 0) return [];

  const revDateStr = reversalDate;
  const reversed = [];
  for (const doc of docs) {
    await tx.$executeRaw`SELECT "id" FROM "stock_documents" WHERE "id" = ${doc.id}::uuid FOR UPDATE`;
    const movements = await tx.stockMovement.findMany({
      where: { sourceType: 'STOCK_DOCUMENT', sourceId: doc.id, reversedBy: null },
      orderBy: { createdAt: 'asc' },
    });

    await stockService.lockStockBalancePairs(
      tx,
      movements.map((m) => ({ warehouseId: m.warehouseId, productId: m.productId }))
    );

    for (const mov of movements) {
      await stockService.reverseMovement(
        tx,
        {
          movementId: mov.id,
          postingKey: `STOCK_DOC:${doc.id}:REV:${mov.id}`,
          reversalDate: revDateStr,
          sourceType: 'REVERSAL',
          sourceId: doc.id,
          sourceLineId: mov.sourceLineId,
          sourceNumber: invoiceNumber,
          reason: `Invoice ${invoiceNumber} cancelled: ${reason}`,
          createdById: actorUserId,
        },
        { ip, requestId, insufficientErrorCode: 'INSUFFICIENT_STOCK_TO_REVERSE' }
      );
    }

    const updatedDoc = await tx.stockDocument.update({
      where: { id: doc.id },
      data: {
        status: 'REVERSED',
        reversedById: actorUserId,
        reversedAt: new Date(),
        reverseReason: reason,
        version: { increment: 1 },
      },
    });
    reversed.push(updatedDoc);
  }

  return reversed;
}

module.exports = {
  serializeStockDocument,
  createDispatch,
  createInvoiceDispatchesInTx,
  reverseInvoiceDispatchesInTx,
  createTransfer,
  createOpeningStock,
  createAdjustment,
  submitAdjustment,
  actOnAdjustment,
  reverseStockDocument,
  listStockDocuments,
  getStockDocumentById,
};
