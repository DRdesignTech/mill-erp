const { prisma } = require('../../lib/prisma');
const { DEFAULT_SETTINGS, UNIT_TO_KG_FACTOR } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { computeLineWeightKg, formatQty, parseStrictDecimal } = require('../purchases/purchaseCalculator');

const POSITIVE_MOVEMENT_TYPES = new Set(['OPENING', 'PICKUP_RECEIPT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'SALES_RETURN']);
const NEGATIVE_MOVEMENT_TYPES = new Set(['PURCHASE_RETURN', 'DISPATCH', 'TRANSFER_OUT', 'ADJUSTMENT_OUT']);

const postMovementHooks = [];

function registerPostMovementHook(fn) {
  if (typeof fn === 'function') {
    postMovementHooks.push(fn);
  }
}

async function runPostMovementHooks(tx, movements, context) {
  for (const hook of postMovementHooks) {
    await hook(tx, movements, context);
  }
}

async function getInventorySettings(tx) {
  const client = tx || prisma;
  const rows = await client.appSetting.findMany({
    where: { key: { in: ['inventory', 'operations', 'pickups'] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    inventory: { ...DEFAULT_SETTINGS.inventory, ...(map.inventory || {}) },
    operations: { ...DEFAULT_SETTINGS.operations, ...(map.operations || {}) },
    pickups: { ...DEFAULT_SETTINGS.pickups, ...(map.pickups || {}) },
  };
}

/**
 * Locks (warehouseId, productId) stock balance pairs in sorted deterministic order
 * to prevent cross-warehouse transfer deadlocks and concurrent first-insert races.
 */
async function lockStockBalancePairs(tx, pairs) {
  const uniqMap = new Map();
  for (const p of pairs || []) {
    if (!p?.warehouseId || !p?.productId) continue;
    const key = `${p.warehouseId}:${p.productId}`;
    if (!uniqMap.has(key)) {
      uniqMap.set(key, { warehouseId: p.warehouseId, productId: p.productId });
    }
  }
  const sorted = [...uniqMap.values()].sort((a, b) => {
    const ka = `${a.warehouseId}:${a.productId}`;
    const kb = `${b.warehouseId}:${b.productId}`;
    return ka.localeCompare(kb);
  });

  const balanceMap = new Map();
  for (const pair of sorted) {
    const lockKey = `sb_${pair.warehouseId}_${pair.productId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    const rows = await tx.$queryRaw`
      SELECT "quantity_kg" AS "quantityKg"
      FROM "stock_balances"
      WHERE "warehouse_id" = ${pair.warehouseId}::uuid
        AND "product_id" = ${pair.productId}::uuid
      FOR UPDATE
    `;
    const currentKg = rows.length > 0 ? toDecimal(rows[0].quantityKg) : new Decimal(0);
    balanceMap.set(`${pair.warehouseId}:${pair.productId}`, currentKg);
  }
  return balanceMap;
}

function serializeMovement(m) {
  if (!m) return null;
  return {
    id: m.id,
    movementDate: formatCalendarDate(m.movementDate),
    warehouseId: m.warehouseId,
    warehouse: m.warehouse || null,
    productId: m.productId,
    product: m.product || null,
    quantityKg: formatQty(m.quantityKg),
    movementType: m.movementType,
    enteredQuantity: formatQty(m.enteredQuantity),
    enteredUnit: m.enteredUnit,
    sourceType: m.sourceType,
    sourceId: m.sourceId,
    sourceLineId: m.sourceLineId,
    sourceNumber: m.sourceNumber,
    postingKey: m.postingKey,
    reversesMovementId: m.reversesMovementId,
    reason: m.reason,
    createdById: m.createdById,
    createdBy: m.createdBy || null,
    createdAt: m.createdAt,
  };
}

/**
 * Single append-only writer to stock_movements. Always runs inside caller's transaction.
 */
async function postMovement(tx, input, opts = {}) {
  const {
    postingKey,
    movementDate,
    warehouseId,
    productId,
    movementType,
    enteredQuantity,
    enteredUnit,
    bagWeightKg = null,
    explicitQuantityKg = null,
    sourceType,
    sourceId,
    sourceLineId = null,
    sourceNumber = null,
    reversesMovementId = null,
    reason = null,
    createdById = null,
  } = input;

  if (!postingKey || typeof postingKey !== 'string') {
    throw new AppError('INTERNAL', 'Stock movement postingKey is required');
  }

  const existing = await tx.stockMovement.findUnique({ where: { postingKey } });
  if (existing) {
    return { movement: existing, created: false };
  }

  const parsedDate = parseCalendarDate(movementDate);
  if (!parsedDate) {
    throw new AppError('VALIDATION_ERROR', 'movementDate must be a valid YYYY-MM-DD date', [
      { field: 'movementDate', message: 'Valid YYYY-MM-DD date required' },
    ]);
  }

  const settings = await getInventorySettings(tx);
  const [warehouse, product] = await Promise.all([
    tx.warehouse.findUnique({ where: { id: warehouseId }, select: { id: true, code: true, name: true, isActive: true } }),
    tx.product.findUnique({ where: { id: productId }, select: { id: true, code: true, name: true, unit: true, bagWeightKg: true, isActive: true } }),
  ]);

  if (!warehouse) {
    throw new AppError('NOT_FOUND', 'Warehouse not found');
  }
  if (!warehouse.isActive && !opts.allowInactiveMaster) {
    throw new AppError('VALIDATION_ERROR', `Warehouse "${warehouse.name}" is inactive`, [
      { field: 'warehouseId', message: 'Warehouse is inactive' },
    ]);
  }
  if (!product) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }
  if (!product.isActive && !opts.allowInactiveMaster) {
    throw new AppError('VALIDATION_ERROR', `Product "${product.name}" is inactive`, [
      { field: 'productId', message: 'Product is inactive' },
    ]);
  }

  const unitUpper = String(enteredUnit || product.unit || 'KG').trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(UNIT_TO_KG_FACTOR, unitUpper)) {
    throw new AppError('VALIDATION_ERROR', `Invalid unit "${enteredUnit}"`);
  }

  const enteredQtyDec = parseStrictDecimal(enteredQuantity, { allowZero: false, maxPlaces: 3 });
  if (!enteredQtyDec) {
    throw new AppError('VALIDATION_ERROR', 'enteredQuantity must be > 0 (max 3 decimals)');
  }

  let signedQtyDec;
  if (explicitQuantityKg !== null && explicitQuantityKg !== undefined) {
    signedQtyDec = toDecimal(explicitQuantityKg).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    if (signedQtyDec.isZero()) {
      throw new AppError('VALIDATION_ERROR', 'Stock movement quantityKg cannot be zero');
    }
  } else {
    const resolvedBagWeight = bagWeightKg !== null && bagWeightKg !== undefined && bagWeightKg !== ''
      ? bagWeightKg
      : (product.bagWeightKg !== null && product.bagWeightKg !== undefined
        ? String(product.bagWeightKg)
        : String(settings.operations.bagWeightKg || 50));

    const weightInfo = computeLineWeightKg({
      quantity: formatQty(enteredQtyDec),
      unit: unitUpper,
      bagWeightKg: resolvedBagWeight,
    });
    if (POSITIVE_MOVEMENT_TYPES.has(movementType)) {
      signedQtyDec = weightInfo.weightKg;
    } else if (NEGATIVE_MOVEMENT_TYPES.has(movementType)) {
      signedQtyDec = weightInfo.weightKg.negated();
    } else {
      throw new AppError('VALIDATION_ERROR', `Unsupported movementType "${movementType}"`);
    }
  }

  if (movementType === 'REVERSAL' && !reversesMovementId) {
    throw new AppError('VALIDATION_ERROR', 'REVERSAL movement must reference reversesMovementId');
  }

  const balanceMap = await lockStockBalancePairs(tx, [{ warehouseId, productId }]);
  const currentKg = balanceMap.get(`${warehouseId}:${productId}`) || new Decimal(0);
  const projectedKg = currentKg.plus(signedQtyDec).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const allowNegative = Boolean(settings.inventory.allowNegativeStock);

  await tx.$executeRaw`SELECT set_config('app.allow_negative_stock', ${allowNegative ? 'on' : 'off'}, true)`;

  if (!allowNegative && projectedKg.lt(0)) {
    const errorCode = opts.insufficientErrorCode || 'INSUFFICIENT_STOCK';
    throw new AppError(
      errorCode,
      `Insufficient stock for ${product.name} in ${warehouse.name}: available ${formatQty(currentKg)} KG, required ${formatQty(signedQtyDec.abs())} KG`,
      [{ field: 'quantity', message: `Available balance is ${formatQty(currentKg)} KG` }],
      null,
      {
        warehouseId,
        warehouseName: warehouse.name,
        productId,
        productName: product.name,
        availableKg: formatQty(currentKg),
        attemptedDeltaKg: formatQty(signedQtyDec),
        projectedKg: formatQty(projectedKg),
      }
    );
  }

  let created;
  try {
    created = await tx.stockMovement.create({
      data: {
        movementDate: parsedDate,
        warehouseId,
        productId,
        quantityKg: formatQty(signedQtyDec),
        movementType,
        enteredQuantity: formatQty(enteredQtyDec),
        enteredUnit: unitUpper,
        sourceType,
        sourceId,
        sourceLineId,
        sourceNumber,
        postingKey,
        reversesMovementId,
        reason: reason || null,
        createdById,
      },
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.includes('INSUFFICIENT_STOCK')) {
      throw new AppError(
        opts.insufficientErrorCode || 'INSUFFICIENT_STOCK',
        `Insufficient stock for ${product.name} in ${warehouse.name}`,
        null,
        null,
        { warehouseId, productId }
      );
    }
    throw err;
  }

  if (!opts.skipAlertEvaluation) {
    await runPostMovementHooks(tx, [created], {
      actorUserId: createdById,
      newBalanceKg: projectedKg,
      ip: opts.ip || null,
      requestId: opts.requestId || null,
    });
  }

  return { movement: created, created: true };
}

/**
 * Reverses a previously posted stock movement by appending an exact opposite REVERSAL row.
 */
async function reverseMovement(
  tx,
  {
    movementId,
    postingKey,
    reversalDate,
    sourceType = 'REVERSAL',
    sourceId = null,
    sourceLineId = null,
    sourceNumber = null,
    reason,
    createdById = null,
  },
  opts = {}
) {
  const existingByKey = await tx.stockMovement.findUnique({ where: { postingKey } });
  if (existingByKey) {
    return { movement: existingByKey, created: false };
  }

  const orig = await tx.stockMovement.findUnique({ where: { id: movementId } });
  if (!orig) {
    throw new AppError('NOT_FOUND', 'Original stock movement not found');
  }
  if (orig.movementType === 'REVERSAL') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Cannot reverse a reversal stock movement');
  }

  const alreadyReversed = await tx.stockMovement.findUnique({
    where: { reversesMovementId: movementId },
  });
  if (alreadyReversed) {
    throw new AppError('ALREADY_REVERSED', 'Stock movement has already been reversed');
  }

  const negatedKg = toDecimal(orig.quantityKg).negated().toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  return postMovement(
    tx,
    {
      postingKey,
      movementDate: reversalDate || formatCalendarDate(orig.movementDate),
      warehouseId: orig.warehouseId,
      productId: orig.productId,
      movementType: 'REVERSAL',
      enteredQuantity: formatQty(orig.enteredQuantity),
      enteredUnit: orig.enteredUnit,
      explicitQuantityKg: formatQty(negatedKg),
      sourceType,
      sourceId: sourceId || orig.sourceId,
      sourceLineId: sourceLineId !== undefined ? sourceLineId : orig.sourceLineId,
      sourceNumber: sourceNumber || orig.sourceNumber,
      reversesMovementId: orig.id,
      reason: reason || `Reversal of movement ${orig.id}`,
      createdById,
    },
    {
      ...opts,
      allowInactiveMaster: true,
      insufficientErrorCode: opts.insufficientErrorCode || 'INSUFFICIENT_STOCK_TO_REVERSE',
    }
  );
}

async function getProductWarehouseBalance(tx, warehouseId, productId) {
  const client = tx || prisma;
  const row = await client.stockBalance.findUnique({
    where: { warehouseId_productId: { warehouseId, productId } },
    select: { quantityKg: true },
  });
  return row ? toDecimal(row.quantityKg) : new Decimal(0);
}

async function getActiveThresholdMap(tx) {
  const client = tx || prisma;
  const rows = await client.stockThreshold.findMany({
    where: { isActive: true },
  });
  const byWhProd = new Map();
  const globalByProd = new Map();
  for (const r of rows) {
    if (r.warehouseId) {
      byWhProd.set(`${r.warehouseId}:${r.productId}`, toDecimal(r.minStockKg));
    } else {
      globalByProd.set(r.productId, toDecimal(r.minStockKg));
    }
  }
  return { byWhProd, globalByProd };
}

function resolveThresholdKg(thresholdMaps, warehouseId, productId, productMinStock) {
  const specific = warehouseId ? thresholdMaps.byWhProd.get(`${warehouseId}:${productId}`) : null;
  if (specific !== undefined && specific !== null) return specific;
  const global = thresholdMaps.globalByProd.get(productId);
  if (global !== undefined && global !== null) return global;
  return productMinStock ? toDecimal(productMinStock) : new Decimal(0);
}

/**
 * GET /stock: Product-level stock overview across all active godowns.
 */
function standardRateToPerKg(product, defaultBagKg) {
  if (!product || product.standardRate === null || product.standardRate === undefined) return new Decimal(0);
  const std = toDecimal(product.standardRate);
  if (std.lte(0)) return new Decimal(0);
  const unit = String(product.unit || 'KG').toUpperCase();
  if (unit === 'QUINTAL') return std.div(100);
  if (unit === 'TON') return std.div(1000);
  if (unit === 'BAG') {
    const bw = product.bagWeightKg ? toDecimal(product.bagWeightKg) : defaultBagKg;
    return bw.gt(0) ? std.div(bw) : new Decimal(0);
  }
  return std;
}

async function loadProductAvgRatesPerKg(products, defaultBagKg) {
  const ids = [...new Set((products || []).map((p) => p.id).filter(Boolean))];
  const rateMap = new Map();
  if (ids.length === 0) return rateMap;

  const aggRows = await prisma.purchaseLine.groupBy({
    by: ['productId'],
    where: {
      productId: { in: ids },
      purchase: { status: 'APPROVED' },
    },
    _sum: { amount: true, weightKg: true },
  });

  const avgByProd = new Map();
  for (const row of aggRows) {
    const wt = toDecimal(row._sum.weightKg || 0);
    const amt = toDecimal(row._sum.amount || 0);
    if (wt.gt(0) && amt.gt(0)) {
      avgByProd.set(row.productId, amt.div(wt));
    }
  }

  for (const p of products) {
    if (avgByProd.has(p.id)) {
      rateMap.set(p.id, { ratePerKg: avgByProd.get(p.id), source: 'PURCHASE_AVG' });
    } else {
      const stdKg = standardRateToPerKg(p, defaultBagKg);
      if (stdKg.gt(0)) {
        rateMap.set(p.id, { ratePerKg: stdKg, source: 'STANDARD' });
      } else {
        rateMap.set(p.id, { ratePerKg: new Decimal(0), source: 'NONE' });
      }
    }
  }
  return rateMap;
}

async function listStockOverview(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const q = query.q ? query.q.trim() : '';
  const where = { isActive: true };
  if (query.categoryId) where.categoryId = query.categoryId;
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [products, settings, thresholdMaps, balances, openAlerts] = await Promise.all([
    prisma.product.findMany({
      where,
      include: { category: { select: { id: true, code: true, name: true } } },
      orderBy: [{ category: { displayOrder: 'asc' } }, { name: 'asc' }],
    }),
    getInventorySettings(prisma),
    getActiveThresholdMap(prisma),
    prisma.stockBalance.findMany({
      where: query.warehouseId ? { warehouseId: query.warehouseId } : undefined,
      include: { warehouse: { select: { id: true, code: true, name: true, isDefault: true, isActive: true } } },
    }),
    prisma.stockAlert.findMany({
      where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      select: { id: true, warehouseId: true, productId: true, status: true },
    }),
  ]);

  const balByProd = new Map();
  for (const b of balances) {
    if (!balByProd.has(b.productId)) balByProd.set(b.productId, []);
    balByProd.get(b.productId).push(b);
  }
  const alertByProd = new Map();
  for (const a of openAlerts) {
    if (!alertByProd.has(a.productId)) alertByProd.set(a.productId, []);
    alertByProd.get(a.productId).push(a);
  }

  const defaultBagKg = toDecimal(settings.operations.bagWeightKg || 50);
  const rateMap = await loadProductAvgRatesPerKg(products, defaultBagKg);

  let items = products.map((p) => {
    const prodBals = balByProd.get(p.id) || [];
    const totalKg = prodBals.reduce((acc, b) => acc.plus(toDecimal(b.quantityKg)), new Decimal(0));
    const bagWt = p.bagWeightKg ? toDecimal(p.bagWeightKg) : defaultBagKg;
    const minKg = resolveThresholdKg(thresholdMaps, query.warehouseId || null, p.id, p.minStock);
    const activeAlerts = alertByProd.get(p.id) || [];
    const isLowStock = (minKg.gt(0) && totalKg.lte(minKg)) || activeAlerts.length > 0;
    const rateInfo = rateMap.get(p.id) || { ratePerKg: new Decimal(0), source: 'NONE' };
    const ratePerKg = rateInfo.ratePerKg;
    const stockValue = totalKg.times(ratePerKg).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    return {
      productId: p.id,
      productCode: p.code,
      productName: p.name,
      category: p.category,
      unit: p.unit,
      bagWeightKg: p.bagWeightKg !== null && p.bagWeightKg !== undefined ? formatQty(p.bagWeightKg) : null,
      totalKg: formatQty(totalKg),
      quintals: totalKg.div(100).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
      tons: totalKg.div(1000).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
      bags: bagWt.gt(0) ? totalKg.div(bagWt).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3) : '0.000',
      avgRatePerKg: ratePerKg.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      avgRatePerQtl: ratePerKg.times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      stockValue: stockValue.toFixed(2),
      rateSource: rateInfo.source,
      minStockKg: formatQty(minKg),
      isLowStock,
      openAlertsCount: activeAlerts.length,
      warehouses: prodBals.map((b) => ({
        warehouseId: b.warehouseId,
        warehouseCode: b.warehouse.code,
        warehouseName: b.warehouse.name,
        quantityKg: formatQty(b.quantityKg),
        updatedAt: b.updatedAt,
      })),
    };
  });

  if (query.lowOnly === 'true') {
    items = items.filter((it) => it.isLowStock);
  }
  if (query.nonZeroOnly === 'true') {
    items = items.filter((it) => !toDecimal(it.totalKg).isZero());
  }

  const total = items.length;
  const paged = items.slice(skip, skip + pageSize);
  return { items: paged, total, page, pageSize };
}

/**
 * GET /stock/by-warehouse: Warehouse x Product balance matrix/rows.
 */
async function listStockByWarehouse(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.warehouseId) where.warehouseId = query.warehouseId;
  if (query.productId) where.productId = query.productId;
  if (query.categoryId) where.product = { categoryId: query.categoryId };
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { product: { name: { contains: term, mode: 'insensitive' } } },
      { product: { code: { contains: term, mode: 'insensitive' } } },
      { warehouse: { name: { contains: term, mode: 'insensitive' } } },
      { warehouse: { code: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, thresholdMaps, settings] = await Promise.all([
    prisma.stockBalance.findMany({
      where,
      include: {
        warehouse: { select: { id: true, code: true, name: true, isDefault: true, isActive: true } },
        product: {
          select: {
            id: true,
            code: true,
            name: true,
            unit: true,
            bagWeightKg: true,
            standardRate: true,
            minStock: true,
            category: { select: { id: true, code: true, name: true } },
          },
        },
      },
      orderBy: [{ warehouse: { code: 'asc' } }, { product: { name: 'asc' } }],
    }),
    getActiveThresholdMap(prisma),
    getInventorySettings(prisma),
  ]);

  const defaultBagKg = toDecimal(settings.operations.bagWeightKg || 50);
  const rateMap = await loadProductAvgRatesPerKg(rows.map((r) => r.product), defaultBagKg);

  let items = rows.map((r) => {
    const qtyKg = toDecimal(r.quantityKg);
    const minKg = resolveThresholdKg(thresholdMaps, r.warehouseId, r.productId, r.product.minStock);
    const rateInfo = rateMap.get(r.productId) || { ratePerKg: new Decimal(0), source: 'NONE' };
    const ratePerKg = rateInfo.ratePerKg;
    const stockValue = qtyKg.times(ratePerKg).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    return {
      warehouseId: r.warehouseId,
      warehouse: r.warehouse,
      productId: r.productId,
      product: {
        id: r.product.id,
        code: r.product.code,
        name: r.product.name,
        unit: r.product.unit,
        category: r.product.category,
      },
      quantityKg: formatQty(qtyKg),
      quintals: qtyKg.div(100).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
      avgRatePerKg: ratePerKg.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      avgRatePerQtl: ratePerKg.times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      stockValue: stockValue.toFixed(2),
      rateSource: rateInfo.source,
      minStockKg: formatQty(minKg),
      isLowStock: minKg.gt(0) && qtyKg.lte(minKg),
      updatedAt: r.updatedAt,
      lastMovementId: r.lastMovementId,
    };
  });

  if (query.lowOnly === 'true') {
    items = items.filter((it) => it.isLowStock);
  }
  if (query.nonZeroOnly === 'true') {
    items = items.filter((it) => !toDecimal(it.quantityKg).isZero());
  }

  const total = items.length;
  return { items: items.slice(skip, skip + pageSize), total, page, pageSize };
}

/**
 * GET /stock/:productId: Per-warehouse breakdown + recent movements + thresholds for one product.
 */
async function getProductStockDetail(productId) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: { category: { select: { id: true, code: true, name: true } } },
  });
  if (!product) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }

  const [warehouses, balances, thresholds, recentMovements, alerts] = await Promise.all([
    prisma.warehouse.findMany({ where: { isActive: true }, orderBy: [{ isDefault: 'desc' }, { code: 'asc' }] }),
    prisma.stockBalance.findMany({ where: { productId } }),
    prisma.stockThreshold.findMany({ where: { productId, isActive: true } }),
    prisma.stockMovement.findMany({
      where: { productId },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, userCode: true, name: true } },
      },
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: 25,
    }),
    prisma.stockAlert.findMany({
      where: { productId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      include: { warehouse: { select: { id: true, code: true, name: true } } },
    }),
  ]);

  const balMap = new Map(balances.map((b) => [b.warehouseId, toDecimal(b.quantityKg)]));
  const thrMap = new Map(thresholds.map((t) => [t.warehouseId || 'GLOBAL', toDecimal(t.minStockKg)]));
  const globalThresholdKg = thrMap.get('GLOBAL') ?? toDecimal(product.minStock || 0);

  let totalKg = new Decimal(0);
  const byWarehouse = warehouses.map((wh) => {
    const qtyKg = balMap.get(wh.id) || new Decimal(0);
    totalKg = totalKg.plus(qtyKg);
    const minKg = thrMap.get(wh.id) ?? globalThresholdKg;
    return {
      warehouseId: wh.id,
      warehouseCode: wh.code,
      warehouseName: wh.name,
      isDefault: wh.isDefault,
      quantityKg: formatQty(qtyKg),
      minStockKg: formatQty(minKg),
      isLowStock: minKg.gt(0) && qtyKg.lte(minKg),
    };
  });

  return {
    product: {
      id: product.id,
      code: product.code,
      name: product.name,
      unit: product.unit,
      bagWeightKg: product.bagWeightKg !== null && product.bagWeightKg !== undefined ? formatQty(product.bagWeightKg) : null,
      category: product.category,
    },
    totalKg: formatQty(totalKg),
    quintals: totalKg.div(100).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
    globalThresholdKg: formatQty(globalThresholdKg),
    byWarehouse,
    activeAlerts: alerts.map((a) => ({
      id: a.id,
      warehouseId: a.warehouseId,
      warehouse: a.warehouse || null,
      currentKg: formatQty(a.currentKg),
      thresholdKg: formatQty(a.thresholdKg),
      status: a.status,
      firstTriggeredAt: a.firstTriggeredAt,
    })),
    recentMovements: recentMovements.map(serializeMovement),
  };
}

/**
 * GET /stock/ledger: Stock movements ledger with SQL window-function running balance when filtered by warehouseId & productId.
 */
async function getStockLedger(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const fromDate = query.from ? parseCalendarDate(query.from) : null;
  const toDate = query.to ? parseCalendarDate(query.to) : null;
  const includeRunningBalance = Boolean(query.warehouseId && query.productId);

  if (includeRunningBalance) {
    const conds = ['"warehouse_id" = $1::uuid', '"product_id" = $2::uuid'];
    const outerConds = ['1=1'];
    const params = [query.warehouseId, query.productId];

    if (fromDate) {
      params.push(fromDate);
      outerConds.push(`r."movementDate" >= $${params.length}::date`);
    }
    if (toDate) {
      params.push(toDate);
      outerConds.push(`r."movementDate" <= $${params.length}::date`);
    }
    if (query.movementType) {
      params.push(query.movementType);
      outerConds.push(`r."movementType" = $${params.length}`);
    }
    if (query.sourceType) {
      params.push(query.sourceType);
      outerConds.push(`r."sourceType" = $${params.length}`);
    }

    const baseCte = `
      WITH ranked AS (
        SELECT
          sm."id",
          sm."movement_date" AS "movementDate",
          sm."warehouse_id" AS "warehouseId",
          sm."product_id" AS "productId",
          sm."quantity_kg" AS "quantityKg",
          sm."movement_type" AS "movementType",
          sm."entered_quantity" AS "enteredQuantity",
          sm."entered_unit" AS "enteredUnit",
          sm."source_type" AS "sourceType",
          sm."source_id" AS "sourceId",
          sm."source_line_id" AS "sourceLineId",
          sm."source_number" AS "sourceNumber",
          sm."posting_key" AS "postingKey",
          sm."reverses_movement_id" AS "reversesMovementId",
          sm."reason",
          sm."created_by_id" AS "createdById",
          sm."created_at" AS "createdAt",
          SUM(sm."quantity_kg") OVER (
            PARTITION BY sm."warehouse_id", sm."product_id"
            ORDER BY sm."movement_date" ASC, sm."created_at" ASC, sm."id" ASC
          ) AS "runningBalanceKg"
        FROM "stock_movements" sm
        WHERE ${conds.join(' AND ')}
      )
    `;

    const countRows = await prisma.$queryRawUnsafe(
      `${baseCte} SELECT COUNT(*)::int AS cnt FROM ranked r WHERE ${outerConds.join(' AND ')}`,
      ...params
    );
    const total = countRows[0]?.cnt || 0;

    const dataParams = [...params, pageSize, skip];
    const rows = await prisma.$queryRawUnsafe(
      `${baseCte}
       SELECT
         r.*,
         w."code" AS "warehouseCode",
         w."name" AS "warehouseName",
         p."code" AS "productCode",
         p."name" AS "productName",
         u."user_code" AS "createdByUserCode",
         u."name" AS "createdByName"
       FROM ranked r
       JOIN "warehouses" w ON w."id" = r."warehouseId"
       JOIN "products" p ON p."id" = r."productId"
       LEFT JOIN "users" u ON u."id" = r."createdById"
       WHERE ${outerConds.join(' AND ')}
       ORDER BY r."movementDate" ASC, r."createdAt" ASC, r."id" ASC
       LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      ...dataParams
    );

    const items = rows.map((r) => ({
      id: r.id,
      movementDate: formatCalendarDate(r.movementDate),
      warehouseId: r.warehouseId,
      warehouse: { id: r.warehouseId, code: r.warehouseCode, name: r.warehouseName },
      productId: r.productId,
      product: { id: r.productId, code: r.productCode, name: r.productName },
      quantityKg: formatQty(r.quantityKg),
      runningBalanceKg: formatQty(r.runningBalanceKg),
      movementType: r.movementType,
      enteredQuantity: formatQty(r.enteredQuantity),
      enteredUnit: r.enteredUnit,
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      sourceLineId: r.sourceLineId,
      sourceNumber: r.sourceNumber,
      postingKey: r.postingKey,
      reversesMovementId: r.reversesMovementId,
      reason: r.reason,
      createdById: r.createdById,
      createdBy: r.createdById ? { id: r.createdById, userCode: r.createdByUserCode, name: r.createdByName } : null,
      createdAt: r.createdAt,
    }));

    return { items, total, page, pageSize, includeRunningBalance: true };
  }

  const where = {};
  if (query.warehouseId) where.warehouseId = query.warehouseId;
  if (query.productId) where.productId = query.productId;
  if (query.movementType) where.movementType = query.movementType;
  if (query.sourceType) where.sourceType = query.sourceType;
  if (fromDate || toDate) {
    where.movementDate = {};
    if (fromDate) where.movementDate.gte = fromDate;
    if (toDate) where.movementDate.lte = toDate;
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { sourceNumber: { contains: term, mode: 'insensitive' } },
      { reason: { contains: term, mode: 'insensitive' } },
      { product: { name: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, code: true, name: true, unit: true } },
        createdBy: { select: { id: true, userCode: true, name: true } },
      },
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.stockMovement.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({ ...serializeMovement(r), runningBalanceKg: null })),
    total,
    page,
    pageSize,
    includeRunningBalance: false,
  };
}

/**
 * GET /stock/movements/summary: Aggregated inward vs outward movement summary.
 */
async function getMovementSummary(query = {}) {
  const fromDate = query.from ? parseCalendarDate(query.from) : null;
  const toDate = query.to ? parseCalendarDate(query.to) : null;
  const where = {};
  if (query.warehouseId) where.warehouseId = query.warehouseId;
  if (query.productId) where.productId = query.productId;
  if (fromDate || toDate) {
    where.movementDate = {};
    if (fromDate) where.movementDate.gte = fromDate;
    if (toDate) where.movementDate.lte = toDate;
  }

  const grouped = await prisma.stockMovement.groupBy({
    by: ['movementType'],
    where,
    _sum: { quantityKg: true },
    _count: { id: true },
  });

  let totalInwardKg = new Decimal(0);
  let totalOutwardKg = new Decimal(0);
  const byType = grouped.map((g) => {
    const qty = toDecimal(g._sum.quantityKg || 0);
    if (qty.gt(0)) totalInwardKg = totalInwardKg.plus(qty);
    if (qty.lt(0)) totalOutwardKg = totalOutwardKg.plus(qty.abs());
    return {
      movementType: g.movementType,
      count: g._count.id,
      netKg: formatQty(qty),
    };
  });

  return {
    totalInwardKg: formatQty(totalInwardKg),
    totalOutwardKg: formatQty(totalOutwardKg),
    netChangeKg: formatQty(totalInwardKg.minus(totalOutwardKg)),
    byType,
  };
}

/**
 * GET /stock/verify: Proves stock_balances cache matches SUM(stock_movements) exactly.
 */
async function verifyBalances() {
  const rows = await prisma.$queryRaw`
    WITH ledger AS (
      SELECT
        "warehouse_id" AS "warehouseId",
        "product_id" AS "productId",
        COALESCE(SUM("quantity_kg"), 0)::DECIMAL(14,3) AS "ledgerKg"
      FROM "stock_movements"
      GROUP BY "warehouse_id", "product_id"
    ),
    combined AS (
      SELECT
        COALESCE(l."warehouseId", sb."warehouse_id") AS "warehouseId",
        COALESCE(l."productId", sb."product_id") AS "productId",
        COALESCE(l."ledgerKg", 0)::DECIMAL(14,3) AS "ledgerKg",
        COALESCE(sb."quantity_kg", 0)::DECIMAL(14,3) AS "cacheKg"
      FROM ledger l
      FULL OUTER JOIN "stock_balances" sb
        ON sb."warehouse_id" = l."warehouseId"
       AND sb."product_id" = l."productId"
    )
    SELECT
      c."warehouseId",
      c."productId",
      c."ledgerKg",
      c."cacheKg",
      (SELECT COUNT(*)::int FROM combined) AS "checkedPairs"
    FROM combined c
    WHERE c."ledgerKg" <> c."cacheKg"
  `;

  let checkedPairs = 0;
  if (rows.length > 0) {
    checkedPairs = Number(rows[0].checkedPairs || 0);
  } else {
    const cntRows = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS cnt FROM (
        SELECT "warehouse_id", "product_id" FROM "stock_movements"
        UNION
        SELECT "warehouse_id", "product_id" FROM "stock_balances"
      ) t
    `;
    checkedPairs = cntRows[0]?.cnt || 0;
  }

  const mismatches = rows.map((r) => ({
    warehouseId: r.warehouseId,
    productId: r.productId,
    ledgerKg: formatQty(r.ledgerKg),
    cacheKg: formatQty(r.cacheKg),
  }));

  return {
    verifiedAt: new Date().toISOString(),
    matched: mismatches.length === 0,
    checkedPairs,
    mismatchCount: mismatches.length,
    mismatches,
  };
}

module.exports = {
  registerPostMovementHook,
  getInventorySettings,
  lockStockBalancePairs,
  serializeMovement,
  postMovement,
  reverseMovement,
  getProductWarehouseBalance,
  getActiveThresholdMap,
  resolveThresholdKg,
  listStockOverview,
  listStockByWarehouse,
  getProductStockDetail,
  getStockLedger,
  getMovementSummary,
  verifyBalances,
};
