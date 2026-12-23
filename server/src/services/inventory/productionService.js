const Decimal = require('decimal.js');
const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const stockService = require('./stockService');

async function decorateBatches(batches) {
  if (!batches || batches.length === 0) return [];
  const productIds = new Set();
  const warehouseIds = new Set();
  for (const b of batches) {
    productIds.add(b.rawProductId);
    productIds.add(b.finishedProductId);
    warehouseIds.add(b.warehouseId);
  }
  const [products, warehouses] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: [...productIds] } },
      select: { id: true, code: true, name: true },
    }),
    prisma.warehouse.findMany({
      where: { id: { in: [...warehouseIds] } },
      select: { id: true, code: true, name: true },
    }),
  ]);
  const pMap = new Map(products.map((p) => [p.id, p]));
  const wMap = new Map(warehouses.map((w) => [w.id, w]));

  return batches.map((b) => ({
    id: b.id,
    batchNumber: b.batchNumber,
    batchDate: formatCalendarDate(b.batchDate),
    date: formatCalendarDate(b.batchDate),
    warehouseId: b.warehouseId,
    warehouseName: wMap.get(b.warehouseId)?.name || null,
    rawProductId: b.rawProductId,
    rawProductName: pMap.get(b.rawProductId)?.name || null,
    rawInputKg: new Decimal(b.rawInputKg || 0).toFixed(3),
    finishedProductId: b.finishedProductId,
    finishedProductName: pMap.get(b.finishedProductId)?.name || null,
    finishedOutputKg: new Decimal(b.finishedOutputKg || 0).toFixed(3),
    byProducts: Array.isArray(b.byProducts) ? b.byProducts : [],
    wastageKg: new Decimal(b.wastageKg || 0).toFixed(3),
    yieldPercent: new Decimal(b.yieldPercent || 0).toFixed(2),
    status: b.status,
    remarks: b.remarks,
    createdById: b.createdById,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  }));
}

async function listProductionBatches(query = {}) {
  const { page, pageSize, skip, take, q } = parsePagination(query, ['batchDate', 'createdAt'], '-batchDate');
  const where = {};
  if (query.warehouseId) where.warehouseId = query.warehouseId;
  if (query.status) where.status = query.status;
  if (query.from || query.to) {
    where.batchDate = {};
    if (query.from) where.batchDate.gte = parseCalendarDate(query.from);
    if (query.to) where.batchDate.lte = parseCalendarDate(query.to);
  }
  if (q) {
    where.OR = [
      { batchNumber: { contains: q, mode: 'insensitive' } },
      { remarks: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.productionBatch.findMany({
      where,
      skip,
      take,
      orderBy: [{ batchDate: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.productionBatch.count({ where }),
  ]);

  const items = await decorateBatches(rows);
  return { items, meta: { page, pageSize, total } };
}

async function getProductionBatchById(id) {
  const row = await prisma.productionBatch.findUnique({ where: { id } });
  if (!row) throw new AppError('NOT_FOUND', 'Production batch not found');
  const [decorated] = await decorateBatches([row]);
  return decorated;
}

async function createProductionBatch(data, { actorUserId, ip = null, requestId = null }) {
  const batchDateStr = data.batchDate || data.date;
  const parsedDate = parseCalendarDate(batchDateStr);
  if (!parsedDate) {
    throw new AppError('VALIDATION_ERROR', 'batchDate must be a valid YYYY-MM-DD date');
  }

  const rawIn = new Decimal(data.rawInputKg || 0);
  const finOut = new Decimal(data.finishedOutputKg || 0);
  if (rawIn.lte(0) || finOut.lte(0)) {
    throw new AppError('VALIDATION_ERROR', 'rawInputKg and finishedOutputKg must be greater than zero');
  }

  const cleanByProducts = Array.isArray(data.byProducts)
    ? data.byProducts
        .map((bp) => ({
          productId: bp.productId || null,
          name: String(bp.name || 'By-product').trim().slice(0, 120),
          qtyKg: new Decimal(bp.qtyKg || 0).toFixed(3),
        }))
        .filter((bp) => new Decimal(bp.qtyKg).gt(0))
    : [];

  const bpTotal = cleanByProducts.reduce((acc, bp) => acc.plus(new Decimal(bp.qtyKg)), new Decimal(0));
  if (finOut.plus(bpTotal).gt(rawIn)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Finished output plus by-products cannot exceed raw input weight'
    );
  }

  const wastageKg = Decimal.max(0, rawIn.minus(finOut).minus(bpTotal)).toDecimalPlaces(3);
  const yieldPercent = finOut.div(rawIn).mul(100).toDecimalPlaces(2);

  const targetWarehouseId = data.finishedWarehouseId || data.warehouseId;

  const [warehouse, targetWarehouse, rawProduct, finProduct] = await Promise.all([
    prisma.warehouse.findUnique({ where: { id: data.warehouseId } }),
    targetWarehouseId !== data.warehouseId
      ? prisma.warehouse.findUnique({ where: { id: targetWarehouseId } })
      : Promise.resolve({ id: data.warehouseId }),
    prisma.product.findUnique({ where: { id: data.rawProductId } }),
    prisma.product.findUnique({ where: { id: data.finishedProductId } }),
  ]);
  if (!warehouse) throw new AppError('NOT_FOUND', 'Source warehouse not found');
  if (!targetWarehouse) throw new AppError('NOT_FOUND', 'Destination warehouse not found');
  if (!rawProduct) throw new AppError('NOT_FOUND', 'Raw material product not found');
  if (!finProduct) throw new AppError('NOT_FOUND', 'Finished goods product not found');

  const created = await prisma.$transaction(async (tx) => {
    const batchNumber = await nextVoucherNumber(tx, 'MBT', parsedDate);
    const batch = await tx.productionBatch.create({
      data: {
        batchNumber,
        batchDate: parsedDate,
        warehouseId: data.warehouseId,
        rawProductId: data.rawProductId,
        rawInputKg: rawIn.toFixed(3),
        finishedProductId: data.finishedProductId,
        finishedOutputKg: finOut.toFixed(3),
        byProducts: cleanByProducts,
        wastageKg: wastageKg.toFixed(3),
        yieldPercent: yieldPercent.toFixed(2),
        status: 'COMPLETED',
        remarks: data.remarks ? data.remarks.trim().slice(0, 500) : null,
        createdById: actorUserId,
      },
    });

    // Post raw material consumption (OUT) & finished goods receipt (IN) to M5 stock ledger
    await stockService.postMovement(tx, {
      postingKey: `PROD:${batch.id}:RAW`,
      movementDate: batchDateStr,
      warehouseId: data.warehouseId,
      productId: data.rawProductId,
      movementType: 'ADJUSTMENT_OUT',
      enteredQuantity: rawIn.toFixed(3),
      enteredUnit: 'KG',
      sourceType: 'STOCK_DOCUMENT',
      sourceId: batch.id,
      sourceNumber: batchNumber,
      reason: `Milling batch ${batchNumber} raw material input`,
      createdById: actorUserId,
    });

    await stockService.postMovement(tx, {
      postingKey: `PROD:${batch.id}:OUT`,
      movementDate: batchDateStr,
      warehouseId: targetWarehouseId,
      productId: data.finishedProductId,
      movementType: 'ADJUSTMENT_IN',
      enteredQuantity: finOut.toFixed(3),
      enteredUnit: 'KG',
      sourceType: 'STOCK_DOCUMENT',
      sourceId: batch.id,
      sourceNumber: batchNumber,
      reason: `Milling batch ${batchNumber} finished goods output`,
      createdById: actorUserId,
    });

    // Post by-product stock movements when valid UUID productIds exist
    for (let i = 0; i < cleanByProducts.length; i += 1) {
      const bp = cleanByProducts[i];
      if (!bp.productId || !/^[0-9a-f-]{36}$/i.test(bp.productId)) continue;
      const bpProduct = await tx.product.findUnique({ where: { id: bp.productId }, select: { id: true } });
      if (!bpProduct) continue;
      await stockService.postMovement(tx, {
        postingKey: `PROD:${batch.id}:BP:${i}`,
        movementDate: batchDateStr,
        warehouseId: targetWarehouseId,
        productId: bp.productId,
        movementType: 'ADJUSTMENT_IN',
        enteredQuantity: bp.qtyKg,
        enteredUnit: 'KG',
        sourceType: 'STOCK_DOCUMENT',
        sourceId: batch.id,
        sourceNumber: batchNumber,
        reason: `Milling batch ${batchNumber} by-product (${bp.name})`,
        createdById: actorUserId,
      });
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCTION_BATCH_CREATED',
      entityType: 'production_batch',
      entityId: batch.id,
      after: {
        batchNumber,
        fromWarehouseId: data.warehouseId,
        toWarehouseId: targetWarehouseId,
        rawInputKg: rawIn.toFixed(3),
        finishedOutputKg: finOut.toFixed(3),
        wastageKg: wastageKg.toFixed(3),
        yieldPercent: yieldPercent.toFixed(2),
      },
      ip,
      requestId,
    });

    return batch;
  }, { maxWait: 10000, timeout: 30000 });

  const [decorated] = await decorateBatches([created]);
  return decorated;
}

module.exports = {
  listProductionBatches,
  getProductionBatchById,
  createProductionBatch,
};
