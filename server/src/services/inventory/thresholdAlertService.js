const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal } = require('../../utils/money');
const { parsePagination } = require('../../utils/pagination');
const { formatQty, parseStrictDecimal } = require('../purchases/purchaseCalculator');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const stockService = require('./stockService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

async function evaluateAlertTarget(tx, { warehouseId = null, productId, currentKg, thresholdKg, isActiveThreshold = true }) {
  const lockKey = `alert_${warehouseId || 'GLOBAL'}_${productId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

  const activeAlert = await tx.stockAlert.findFirst({
    where: {
      warehouseId: warehouseId || null,
      productId,
      status: { in: ['OPEN', 'ACKNOWLEDGED'] },
    },
  });

  const now = new Date();
  const minDec = toDecimal(thresholdKg || 0);
  const curDec = toDecimal(currentKg || 0);
  const isBreached = Boolean(isActiveThreshold) && minDec.gt(0) && curDec.lte(minDec);

  if (isBreached) {
    if (!activeAlert) {
      const created = await tx.stockAlert.create({
        data: {
          warehouseId: warehouseId || null,
          productId,
          currentKg: formatQty(curDec),
          thresholdKg: formatQty(minDec),
          status: 'OPEN',
          firstTriggeredAt: now,
          lastCheckedAt: now,
        },
      });
      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.STOCK_LOW_ALERT_TRIGGERED,
        entityType: 'STOCK_ALERT',
        entityId: created.id,
        payload: {
          alertId: created.id,
          warehouseId: warehouseId || null,
          productId,
          currentKg: formatQty(curDec),
          thresholdKg: formatQty(minDec),
        },
      });
      return { triggered: 1, resolved: 0, alertId: created.id };
    }

    await tx.stockAlert.update({
      where: { id: activeAlert.id },
      data: {
        currentKg: formatQty(curDec),
        thresholdKg: formatQty(minDec),
        lastCheckedAt: now,
      },
    });
    return { triggered: 0, resolved: 0, alertId: activeAlert.id };
  }

  if (activeAlert) {
    await tx.stockAlert.update({
      where: { id: activeAlert.id },
      data: {
        status: 'RESOLVED',
        currentKg: formatQty(curDec),
        lastCheckedAt: now,
        resolvedAt: now,
      },
    });
    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.STOCK_LOW_ALERT_RESOLVED,
      entityType: 'STOCK_ALERT',
      entityId: activeAlert.id,
      payload: {
        alertId: activeAlert.id,
        warehouseId: warehouseId || null,
        productId,
        currentKg: formatQty(curDec),
        thresholdKg: formatQty(minDec),
      },
    });
    return { triggered: 0, resolved: 1, alertId: activeAlert.id };
  }

  return { triggered: 0, resolved: 0, alertId: null };
}

/**
 * Evaluates warehouse-specific AND global thresholds for a given productId (and optional warehouseId).
 */
async function evaluateProductAlerts(tx, productId, warehouseIds = []) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { id: true, minStock: true, isActive: true },
  });
  if (!product) return { checked: 0, triggered: 0, resolved: 0 };

  const thresholds = await tx.stockThreshold.findMany({
    where: { productId },
  });

  const whThresholds = thresholds.filter((t) => t.warehouseId !== null);
  const globalThr = thresholds.find((t) => t.warehouseId === null) || null;

  let triggered = 0;
  let resolved = 0;
  let checked = 0;

  // 1. Evaluate warehouse-specific thresholds
  const targetWhIds = new Set([
    ...warehouseIds.filter(Boolean),
    ...whThresholds.map((t) => t.warehouseId),
  ]);

  for (const whId of targetWhIds) {
    const thr = whThresholds.find((t) => t.warehouseId === whId);
    if (!thr) continue;
    const bal = await stockService.getProductWarehouseBalance(tx, whId, productId);
    const res = await evaluateAlertTarget(tx, {
      warehouseId: whId,
      productId,
      currentKg: bal,
      thresholdKg: thr.minStockKg,
      isActiveThreshold: Boolean(product.isActive && thr.isActive),
    });
    checked += 1;
    triggered += res.triggered;
    resolved += res.resolved;
  }

  // 2. Evaluate global (all-warehouse sum) threshold
  const allWhBals = await tx.stockBalance.findMany({
    where: { productId, warehouse: { isActive: true } },
    select: { quantityKg: true },
  });
  const totalKg = allWhBals.reduce((s, b) => s.plus(toDecimal(b.quantityKg)), new Decimal(0));

  const effectiveGlobalThreshold = globalThr
    ? (globalThr.isActive ? globalThr.minStockKg : '0')
    : (product.minStock || '0');
  const isGlobalActive = Boolean(product.isActive) && (globalThr ? globalThr.isActive : toDecimal(product.minStock || 0).gt(0));

  const gRes = await evaluateAlertTarget(tx, {
    warehouseId: null,
    productId,
    currentKg: totalKg,
    thresholdKg: effectiveGlobalThreshold,
    isActiveThreshold: isGlobalActive,
  });
  checked += 1;
  triggered += gRes.triggered;
  resolved += gRes.resolved;

  return { checked, triggered, resolved };
}

// Register post-movement hook on stockService for immediate low-stock & auto-resolve updates
stockService.registerPostMovementHook(async (tx, movements) => {
  const byProd = new Map();
  for (const m of movements || []) {
    if (!byProd.has(m.productId)) byProd.set(m.productId, new Set());
    byProd.get(m.productId).add(m.warehouseId);
  }
  for (const [productId, whSet] of byProd.entries()) {
    await evaluateProductAlerts(tx, productId, [...whSet]);
  }
});

/**
 * Full sweep across all active products & thresholds (used by POST /stock/alerts/check & LOW_STOCK_CHECK job).
 */
async function runLowStockCheck() {
  return prisma.$transaction(async (tx) => {
    const [thresholdRows, productsWithMin, openAlerts] = await Promise.all([
      tx.stockThreshold.findMany({ select: { productId: true, warehouseId: true } }),
      tx.product.findMany({ where: { minStock: { gt: 0 } }, select: { id: true } }),
      tx.stockAlert.findMany({ where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } }, select: { productId: true, warehouseId: true } }),
    ]);

    const whByProd = new Map();
    const addTarget = (productId, warehouseId) => {
      if (!whByProd.has(productId)) whByProd.set(productId, new Set());
      if (warehouseId) whByProd.get(productId).add(warehouseId);
    };

    for (const t of thresholdRows) addTarget(t.productId, t.warehouseId);
    for (const p of productsWithMin) addTarget(p.id, null);
    for (const a of openAlerts) addTarget(a.productId, a.warehouseId);

    let checkedCount = 0;
    let triggeredCount = 0;
    let resolvedCount = 0;

    for (const [productId, whSet] of whByProd.entries()) {
      const r = await evaluateProductAlerts(tx, productId, [...whSet]);
      checkedCount += r.checked;
      triggeredCount += r.triggered;
      resolvedCount += r.resolved;
    }

    const openAlertsCount = await tx.stockAlert.count({
      where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
    });

    return {
      checkedAt: new Date().toISOString(),
      checkedCount,
      triggeredCount,
      resolvedCount,
      openAlertsCount,
    };
  }, TX_OPTS);
}

async function listThresholds(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.productId) where.productId = query.productId;
  if (query.warehouseId) where.warehouseId = query.warehouseId;
  if (query.isActive === 'true') where.isActive = true;
  if (query.isActive === 'false') where.isActive = false;

  const [rows, total] = await Promise.all([
    prisma.stockThreshold.findMany({
      where,
      include: {
        product: { select: { id: true, code: true, name: true, unit: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        updatedBy: { select: { id: true, userCode: true, name: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.stockThreshold.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouseId,
      warehouse: r.warehouse || null,
      productId: r.productId,
      product: r.product,
      minStockKg: formatQty(r.minStockKg),
      isActive: r.isActive,
      updatedById: r.updatedById,
      updatedBy: r.updatedBy || null,
      updatedAt: r.updatedAt,
    })),
    total,
    page,
    pageSize,
  };
}

async function upsertThreshold(data, { actorUserId, ip = null, requestId = null }) {
  const minQty = parseStrictDecimal(data.minStockKg, { allowZero: true, maxPlaces: 3 });
  if (!minQty) {
    throw new AppError('VALIDATION_ERROR', 'minStockKg must be >= 0 (max 3 decimals)');
  }

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: data.productId }, select: { id: true, name: true } });
    if (!product) {
      throw new AppError('NOT_FOUND', 'Product not found');
    }

    const whId = data.warehouseId || null;
    if (whId) {
      const wh = await tx.warehouse.findUnique({ where: { id: whId }, select: { id: true, name: true } });
      if (!wh) {
        throw new AppError('NOT_FOUND', 'Warehouse not found');
      }
    }

    const existing = await tx.stockThreshold.findFirst({
      where: { warehouseId: whId, productId: data.productId },
    });

    const isActive = data.isActive !== undefined ? Boolean(data.isActive) : true;
    const saved = existing
      ? await tx.stockThreshold.update({
          where: { id: existing.id },
          data: {
            minStockKg: formatQty(minQty),
            isActive,
            updatedById: actorUserId,
          },
          include: {
            product: { select: { id: true, code: true, name: true, unit: true } },
            warehouse: { select: { id: true, code: true, name: true } },
          },
        })
      : await tx.stockThreshold.create({
          data: {
            warehouseId: whId,
            productId: data.productId,
            minStockKg: formatQty(minQty),
            isActive,
            updatedById: actorUserId,
          },
          include: {
            product: { select: { id: true, code: true, name: true, unit: true } },
            warehouse: { select: { id: true, code: true, name: true } },
          },
        });

    if (!whId) {
      await tx.product.update({
        where: { id: data.productId },
        data: { minStock: formatQty(minQty), updatedById: actorUserId },
      });
    }

    await evaluateProductAlerts(tx, data.productId, whId ? [whId] : []);

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_THRESHOLD_UPDATED',
      entityType: 'stock_threshold',
      entityId: saved.id,
      before: existing ? { minStockKg: formatQty(existing.minStockKg), isActive: existing.isActive } : null,
      after: { warehouseId: whId, productId: data.productId, minStockKg: formatQty(minQty), isActive },
      ip,
      requestId,
    });

    return {
      id: saved.id,
      warehouseId: saved.warehouseId,
      warehouse: saved.warehouse || null,
      productId: saved.productId,
      product: saved.product,
      minStockKg: formatQty(saved.minStockKg),
      isActive: saved.isActive,
      updatedById: saved.updatedById,
      updatedAt: saved.updatedAt,
    };
  }, TX_OPTS);
}

async function listAlerts(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.status) {
    where.status = query.status;
  } else if (query.activeOnly === 'true') {
    where.status = { in: ['OPEN', 'ACKNOWLEDGED'] };
  }
  if (query.productId) where.productId = query.productId;
  if (query.warehouseId) where.warehouseId = query.warehouseId;

  const [rows, total] = await Promise.all([
    prisma.stockAlert.findMany({
      where,
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, code: true, name: true, unit: true } },
        acknowledgedBy: { select: { id: true, userCode: true, name: true } },
      },
      orderBy: [{ status: 'asc' }, { firstTriggeredAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.stockAlert.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouseId,
      warehouse: r.warehouse || null,
      productId: r.productId,
      product: r.product,
      currentKg: formatQty(r.currentKg),
      thresholdKg: formatQty(r.thresholdKg),
      status: r.status,
      firstTriggeredAt: r.firstTriggeredAt,
      lastCheckedAt: r.lastCheckedAt,
      acknowledgedById: r.acknowledgedById,
      acknowledgedBy: r.acknowledgedBy || null,
      acknowledgedAt: r.acknowledgedAt,
      resolvedAt: r.resolvedAt,
    })),
    total,
    page,
    pageSize,
  };
}

async function acknowledgeAlert(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.stockAlert.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Stock alert not found');
    }
    if (existing.status === 'RESOLVED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Alert is already RESOLVED');
    }

    const updated = await tx.stockAlert.update({
      where: { id },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedById: actorUserId,
        acknowledgedAt: new Date(),
      },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, code: true, name: true, unit: true } },
        acknowledgedBy: { select: { id: true, userCode: true, name: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_ALERT_ACKNOWLEDGED',
      entityType: 'stock_alert',
      entityId: id,
      before: { status: existing.status },
      after: { status: 'ACKNOWLEDGED' },
      ip,
      requestId,
    });

    return {
      id: updated.id,
      warehouseId: updated.warehouseId,
      warehouse: updated.warehouse || null,
      productId: updated.productId,
      product: updated.product,
      currentKg: formatQty(updated.currentKg),
      thresholdKg: formatQty(updated.thresholdKg),
      status: updated.status,
      firstTriggeredAt: updated.firstTriggeredAt,
      lastCheckedAt: updated.lastCheckedAt,
      acknowledgedById: updated.acknowledgedById,
      acknowledgedBy: updated.acknowledgedBy || null,
      acknowledgedAt: updated.acknowledgedAt,
      resolvedAt: updated.resolvedAt,
    };
  }, TX_OPTS);
}

module.exports = {
  evaluateProductAlerts,
  runLowStockCheck,
  listThresholds,
  upsertThreshold,
  listAlerts,
  acknowledgeAlert,
};
