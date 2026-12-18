const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { Decimal, toDecimal, formatMoney, roundHalfUp } = require('../../utils/money');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

function serializeValuation(v) {
  if (!v) return null;
  return {
    id: v.id,
    asOnDate: formatCalendarDate(v.asOnDate),
    method: v.method,
    totalValue: formatMoney(v.totalValue),
    notes: v.notes || null,
    createdById: v.createdById || null,
    createdBy: v.createdBy || null,
    approvedById: v.approvedById || null,
    createdAt: v.createdAt,
    ...(Array.isArray(v.lines)
      ? {
          lines: v.lines.map((l) => ({
            id: l.id,
            productId: l.productId,
            product: l.product || null,
            quantityKg: toDecimal(l.quantityKg).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
            ratePerKg: toDecimal(l.ratePerKg).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
            value: formatMoney(l.value),
          })),
        }
      : {}),
  };
}

/**
 * Computes suggested stock valuation as of `asOn` (default today IST):
 * - Quantity per product from append-only `stock_movements` up to `asOn`
 * - Weighted-average net purchase cost/kg from approved non-cancelled `purchases` up to `asOn`
 * - Products with stock > 0 and no approved purchase get rateSource = 'NO_RATE' and ratePerKg = null
 */
async function suggestStockValuation({ asOn = null } = {}) {
  const targetStr = asOn ? String(asOn).trim() : getTodayIstDateString();
  const targetDate = parseCalendarDate(targetStr);
  if (!targetDate) {
    throw new AppError('VALIDATION_ERROR', 'asOn must be a valid YYYY-MM-DD date', [
      { field: 'asOn', message: 'Valid YYYY-MM-DD required' },
    ]);
  }
  const asOnStr = formatCalendarDate(targetDate);

  const stockRows = await prisma.$queryRaw`
    SELECT
      sm."product_id",
      p."code" AS product_code,
      p."name" AS product_name,
      p."unit" AS product_unit,
      pc."name" AS category_name,
      SUM(sm."quantity_kg")::text AS quantity_kg
    FROM "stock_movements" sm
    JOIN "products" p ON p."id" = sm."product_id"
    JOIN "product_categories" pc ON pc."id" = p."category_id"
    WHERE sm."movement_date" <= ${targetDate}::date
    GROUP BY sm."product_id", p."code", p."name", p."unit", pc."name"
    HAVING SUM(sm."quantity_kg") > 0
    ORDER BY p."code" ASC
  `;

  if (stockRows.length === 0) {
    return {
      asOnDate: asOnStr,
      method: 'WEIGHTED_AVERAGE',
      suggestedTotalValue: '0.00',
      missingRateCount: 0,
      warnings: [],
      lines: [],
    };
  }

  const productIds = stockRows.map((r) => r.product_id);
  const costRows = await prisma.$queryRaw`
    SELECT
      pl."product_id",
      COALESCE(SUM(pl."amount"), 0)::text AS total_amount,
      COALESCE(SUM(pl."weight_kg"), 0)::text AS total_weight_kg
    FROM "purchase_lines" pl
    JOIN "purchases" pu ON pu."id" = pl."purchase_id"
    WHERE pl."product_id" = ANY(${productIds}::uuid[])
      AND pu."status" IN ('APPROVED', 'RETURNED')
      AND pu."purchase_date" <= ${targetDate}::date
    GROUP BY pl."product_id"
  `;
  const costMap = new Map(costRows.map((c) => [c.product_id, c]));

  let totalValue = new Decimal(0);
  let missingRateCount = 0;
  const warnings = [];

  const lines = stockRows.map((row) => {
    const qtyKg = toDecimal(row.quantity_kg).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const cost = costMap.get(row.product_id);
    const totWt = cost ? toDecimal(cost.total_weight_kg) : new Decimal(0);
    const totAmt = cost ? toDecimal(cost.total_amount) : new Decimal(0);

    let ratePerKg = null;
    let lineTotal = null;
    let rateSource = 'NO_RATE';

    if (totWt.gt(0) && totAmt.gte(0)) {
      ratePerKg = totAmt.div(totWt).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
      lineTotal = roundHalfUp(qtyKg.times(ratePerKg));
      rateSource = 'WEIGHTED_AVG_PURCHASE';
      totalValue = totalValue.plus(lineTotal);
    } else {
      missingRateCount += 1;
      warnings.push({
        code: 'NO_RATE',
        productId: row.product_id,
        productCode: row.product_code,
        productName: row.product_name,
        message: `No approved purchase rate found up to ${asOnStr} for ${row.product_name} (${row.product_code}); enter manual rate`,
      });
    }

    return {
      productId: row.product_id,
      productCode: row.product_code,
      productName: row.product_name,
      categoryName: row.category_name,
      unit: row.product_unit,
      quantityKg: qtyKg.toFixed(3),
      ratePerKg: ratePerKg !== null ? ratePerKg.toFixed(4) : null,
      totalValue: lineTotal !== null ? formatMoney(lineTotal) : null,
      rateSource,
    };
  });

  return {
    asOnDate: asOnStr,
    method: 'WEIGHTED_AVERAGE',
    suggestedTotalValue: formatMoney(totalValue),
    missingRateCount,
    warnings,
    lines,
  };
}

/**
 * Append-only creation of a finalized stock valuation snapshot.
 */
async function createStockValuation(data, { actorUserId, ip = null, requestId = null }) {
  const parsedDate = parseCalendarDate(data.asOnDate);
  if (!parsedDate) {
    throw new AppError('VALIDATION_ERROR', 'asOnDate must be a valid YYYY-MM-DD date', [
      { field: 'asOnDate', message: 'Valid YYYY-MM-DD required' },
    ]);
  }
  const asOnStr = formatCalendarDate(parsedDate);

  const rawLines = Array.isArray(data.lines) ? data.lines : [];
  const seenProducts = new Set();

  const created = await prisma.$transaction(async (tx) => {
    const fy = await tx.financialYear.findFirst({
      where: {
        startDate: { lte: parsedDate },
        endDate: { gte: parsedDate },
      },
    });
    if (fy && fy.isClosed) {
      throw new AppError('PERIOD_LOCKED', `Financial year ${fy.label} is closed; cannot create stock valuation on ${asOnStr}`);
    }

    const productIds = rawLines.map((l) => l.productId).filter(Boolean);
    const products = productIds.length
      ? await tx.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, code: true, name: true },
        })
      : [];
    const productMap = new Map(products.map((p) => [p.id, p]));

    let grandTotal = new Decimal(0);
    const preparedLines = [];

    for (let i = 0; i < rawLines.length; i++) {
      const l = rawLines[i];
      if (!productMap.has(l.productId)) {
        throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: product not found`, [
          { field: `lines.${i}.productId`, message: 'Product does not exist' },
        ]);
      }
      if (seenProducts.has(l.productId)) {
        throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: duplicate productId in valuation`, [
          { field: `lines.${i}.productId`, message: 'Duplicate product' },
        ]);
      }
      seenProducts.add(l.productId);

      const qtyKg = toDecimal(l.quantityKg);
      const rate = toDecimal(l.ratePerKg);
      if (!qtyKg.isFinite() || qtyKg.isNegative()) {
        throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: quantityKg must be >= 0`, [
          { field: `lines.${i}.quantityKg`, message: 'Must be >= 0' },
        ]);
      }
      if (!rate.isFinite() || rate.isNegative()) {
        throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: ratePerKg must be >= 0`, [
          { field: `lines.${i}.ratePerKg`, message: 'Must be >= 0' },
        ]);
      }

      const qtyRounded = qtyKg.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
      const rateRounded = rate.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
      const lineTotal = roundHalfUp(qtyRounded.times(rateRounded));
      grandTotal = grandTotal.plus(lineTotal);

      preparedLines.push({
        productId: l.productId,
        quantityKg: qtyRounded.toFixed(3),
        ratePerKg: rateRounded.toFixed(4),
        value: formatMoney(lineTotal),
      });
    }

    const row = await tx.stockValuation.create({
      data: {
        asOnDate: parsedDate,
        method: data.method || 'WEIGHTED_AVERAGE',
        totalValue: formatMoney(grandTotal),
        notes: data.notes ? String(data.notes).trim() : null,
        createdById: actorUserId,
        approvedById: actorUserId,
        lines: {
          create: preparedLines,
        },
      },
      include: {
        createdBy: { select: { id: true, userCode: true, name: true } },
        lines: {
          include: {
            product: { select: { id: true, code: true, name: true, unit: true } },
          },
          orderBy: { product: { code: 'asc' } },
        },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'STOCK_VALUATION_CREATED',
      entityType: 'stock_valuation',
      entityId: row.id,
      after: {
        asOnDate: asOnStr,
        method: row.method,
        totalValue: formatMoney(row.totalValue),
        lineCount: preparedLines.length,
      },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.STOCK_VALUATION_RECORDED,
      entityType: 'STOCK_VALUATION',
      entityId: row.id,
      payload: {
        valuationId: row.id,
        asOnDate: asOnStr,
        method: row.method,
        totalValue: formatMoney(row.totalValue),
        lineCount: preparedLines.length,
      },
    });

    return row;
  }, TX_OPTS);

  return serializeValuation(created);
}

async function listStockValuations(query = {}) {
  const { page, pageSize, skip, take } = parsePagination(
    query,
    ['asOnDate', 'createdAt', 'totalValue'],
    '-asOnDate'
  );

  const where = {};
  if (query.from || query.to) {
    where.asOnDate = {};
    if (query.from) where.asOnDate.gte = parseCalendarDate(query.from);
    if (query.to) where.asOnDate.lte = parseCalendarDate(query.to);
  }

  const [items, total] = await Promise.all([
    prisma.stockValuation.findMany({
      where,
      skip,
      take,
      orderBy: [{ asOnDate: 'desc' }, { createdAt: 'desc' }],
      include: {
        createdBy: { select: { id: true, userCode: true, name: true } },
        _count: { select: { lines: true } },
      },
    }),
    prisma.stockValuation.count({ where }),
  ]);

  return {
    items: items.map((v) => ({
      ...serializeValuation(v),
      lineCount: v._count?.lines || 0,
    })),
    meta: { page, pageSize, total },
  };
}

async function getStockValuationById(id) {
  const v = await prisma.stockValuation.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, userCode: true, name: true } },
      lines: {
        include: {
          product: { select: { id: true, code: true, name: true, unit: true } },
        },
        orderBy: { product: { code: 'asc' } },
      },
    },
  });
  if (!v) {
    throw new AppError('NOT_FOUND', 'Stock valuation not found');
  }
  return serializeValuation(v);
}

async function getLatestStockValuationAt(txOrPrisma, targetDate) {
  return (txOrPrisma || prisma).stockValuation.findFirst({
    where: {
      asOnDate: { lte: targetDate },
    },
    orderBy: [{ asOnDate: 'desc' }, { createdAt: 'desc' }],
  });
}

module.exports = {
  suggestStockValuation,
  createStockValuation,
  listStockValuations,
  getStockValuationById,
  getLatestStockValuationAt,
};
