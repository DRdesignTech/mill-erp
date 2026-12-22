const { prisma, pool, nextVoucherNumber } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { detectFileSignature } = require('../../utils/filenames');
const { computeLineWeightKg, formatQty, parseStrictDecimal } = require('../purchases/purchaseCalculator');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const fileService = require('../file.service');
const stockService = require('../inventory/stockService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };
const ALLOWED_PICKUP_ATTACHMENT_EXTS = new Set(['pdf', 'jpg', 'png']);

const PICKUP_LIST_INCLUDE = {
  purchase: { select: { id: true, voucherNumber: true, purchaseDate: true, status: true } },
  vendor: { select: { id: true, code: true, name: true, city: true, mobile: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  transporter: { select: { id: true, code: true, name: true, mobile: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  deliveredBy: { select: { id: true, userCode: true, name: true } },
};

const PICKUP_DETAIL_INCLUDE = {
  ...PICKUP_LIST_INCLUDE,
  vehicle: { select: { id: true, vehicleNumber: true, vehicleType: true, driverName: true, driverMobile: true } },
  updatedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, code: true, name: true, unit: true, bagWeightKg: true } },
      purchaseLine: { select: { id: true, lineNo: true, quantity: true, unit: true, weightKg: true } },
    },
  },
  statusHistory: {
    orderBy: { changedAt: 'asc' },
    include: { changedBy: { select: { id: true, userCode: true, name: true } } },
  },
};

function normalizeVehicleNumber(val) {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim().toUpperCase().replace(/\s+/g, ' ');
  return trimmed || null;
}

function canonicalVehicleKey(val) {
  if (!val || typeof val !== 'string') return '';
  return val.trim().toUpperCase().replace(/[\s-]+/g, '');
}

function isPickupOverdue(pickup, todayStr = getTodayIstDateString()) {
  if (!pickup || pickup.status === 'DELIVERED' || pickup.status === 'CANCELLED') return false;
  const exp = formatCalendarDate(pickup.expectedDeliveryDate);
  if (!exp) return false;
  return exp < todayStr;
}

function serializePickup(p, extra = {}) {
  if (!p) return null;
  const todayStr = getTodayIstDateString();
  return {
    id: p.id,
    pickupNumber: p.pickupNumber,
    purchaseId: p.purchaseId,
    purchase: p.purchase
      ? {
          ...p.purchase,
          purchaseDate: formatCalendarDate(p.purchase.purchaseDate),
        }
      : null,
    vendorId: p.vendorId,
    vendor: p.vendor || null,
    warehouseId: p.warehouseId,
    warehouse: p.warehouse || null,
    pickupDate: formatCalendarDate(p.pickupDate),
    expectedDeliveryDate: formatCalendarDate(p.expectedDeliveryDate),
    isOverdue: isPickupOverdue(p, todayStr),
    status: p.status,
    pickupPersonName: p.pickupPersonName,
    pickupPersonMobile: p.pickupPersonMobile,
    transporterId: p.transporterId,
    transporter: p.transporter || null,
    vehicleId: p.vehicleId,
    vehicle: p.vehicle || null,
    vehicleNumber: p.vehicleNumber,
    driverName: p.driverName,
    driverMobile: p.driverMobile,
    orderedWeightKg: formatQty(p.orderedWeightKg),
    actualWeightKg: p.actualWeightKg !== null && p.actualWeightKg !== undefined ? formatQty(p.actualWeightKg) : null,
    varianceKg: p.varianceKg !== null && p.varianceKg !== undefined ? formatQty(p.varianceKg) : null,
    variancePercent: p.variancePercent !== null && p.variancePercent !== undefined ? String(p.variancePercent) : null,
    varianceFlag: Boolean(p.varianceFlag),
    weighbridgeSlipNumber: p.weighbridgeSlipNumber,
    grossWeightKg: p.grossWeightKg !== null && p.grossWeightKg !== undefined ? formatQty(p.grossWeightKg) : null,
    tareWeightKg: p.tareWeightKg !== null && p.tareWeightKg !== undefined ? formatQty(p.tareWeightKg) : null,
    remarks: p.remarks,
    pickedUpAt: p.pickedUpAt,
    inTransitAt: p.inTransitAt,
    deliveredAt: p.deliveredAt,
    deliveredById: p.deliveredById,
    deliveredBy: p.deliveredBy || null,
    cancelledAt: p.cancelledAt,
    cancelledById: p.cancelledById,
    cancelledBy: p.cancelledBy || null,
    cancelReason: p.cancelReason,
    createdById: p.createdById,
    createdBy: p.createdBy || null,
    updatedById: p.updatedById,
    version: p.version,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    ...(p.lines !== undefined
      ? {
          lines: (p.lines || []).map((l) => ({
            id: l.id,
            lineNo: l.lineNo,
            purchaseLineId: l.purchaseLineId,
            productId: l.productId,
            product: l.product || null,
            orderedQuantity: formatQty(l.orderedQuantity),
            unit: l.unit,
            bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? formatQty(l.bagWeightKg) : null,
            orderedWeightKg: formatQty(l.orderedWeightKg),
            actualQuantity: l.actualQuantity !== null && l.actualQuantity !== undefined ? formatQty(l.actualQuantity) : null,
            actualWeightKg: l.actualWeightKg !== null && l.actualWeightKg !== undefined ? formatQty(l.actualWeightKg) : null,
            varianceKg: l.varianceKg !== null && l.varianceKg !== undefined ? formatQty(l.varianceKg) : null,
            varianceReason: l.varianceReason,
          })),
        }
      : {}),
    ...(p.statusHistory !== undefined
      ? {
          statusHistory: (p.statusHistory || []).map((h) => ({
            id: h.id,
            fromStatus: h.fromStatus,
            toStatus: h.toStatus,
            changedById: h.changedById,
            changedBy: h.changedBy || null,
            changedAt: h.changedAt,
            note: h.note,
          })),
        }
      : {}),
    ...(extra.attachments !== undefined ? { attachments: extra.attachments } : {}),
    ...(extra.stockMovements !== undefined ? { stockMovements: extra.stockMovements } : {}),
  };
}

function assertPickupReadScope(pickup, callerCtx) {
  if (!callerCtx) return;
  if (!callerCtx.canViewAll && pickup.createdById !== callerCtx.userId) {
    throw new AppError('FORBIDDEN', 'You can only view pickups you created');
  }
}

async function resolveVehicleAndTransporter(tx, { transporterId, vehicleId, vehicleNumber, driverName, driverMobile, currentPickupId = null }) {
  let resolvedTransporterId = transporterId || null;
  const resolvedVehicleId = vehicleId || null;
  let resolvedVehicleNumber = normalizeVehicleNumber(vehicleNumber);
  let resolvedDriverName = driverName ? driverName.trim() : null;
  let resolvedDriverMobile = driverMobile ? driverMobile.trim() : null;

  if (resolvedVehicleId) {
    const veh = await tx.partyVehicle.findUnique({
      where: { id: resolvedVehicleId },
      include: { party: { select: { id: true, type: true, isActive: true, name: true } } },
    });
    if (!veh || !veh.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Vehicle not found or inactive', [
        { field: 'vehicleId', message: 'Valid active vehicle is required' },
      ]);
    }
    if (resolvedTransporterId && veh.partyId !== resolvedTransporterId) {
      throw new AppError('VALIDATION_ERROR', 'Selected vehicle does not belong to the selected transporter', [
        { field: 'vehicleId', message: 'Vehicle/transporter mismatch' },
      ]);
    }
    resolvedTransporterId = veh.partyId;
    if (!resolvedVehicleNumber) resolvedVehicleNumber = normalizeVehicleNumber(veh.vehicleNumber);
    if (!resolvedDriverName && veh.driverName) resolvedDriverName = veh.driverName;
    if (!resolvedDriverMobile && veh.driverMobile) resolvedDriverMobile = veh.driverMobile;
  }

  if (resolvedTransporterId) {
    const trn = await tx.party.findUnique({
      where: { id: resolvedTransporterId },
      select: { id: true, type: true, isActive: true, name: true },
    });
    if (!trn || trn.type !== 'TRANSPORTER' || !trn.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Transporter not found, inactive, or not a TRANSPORTER party', [
        { field: 'transporterId', message: 'Valid active TRANSPORTER is required' },
      ]);
    }
  }

  const settings = await stockService.getInventorySettings(tx);
  const vKey = canonicalVehicleKey(resolvedVehicleNumber);
  if (vKey && settings.pickups.enforceVehicleSingleActive !== false) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pickup_vehicle_${vKey}`}))`;
    const activeConflict = await tx.pickup.findFirst({
      where: {
        status: { in: ['PENDING', 'PICKED_UP', 'IN_TRANSIT'] },
        ...(currentPickupId ? { id: { not: currentPickupId } } : {}),
        vehicleNumber: { not: null },
      },
      select: { id: true, pickupNumber: true, vehicleNumber: true, status: true },
    });
    // Query specifically by normalized vehicle across active pickups
    const rows = currentPickupId
      ? await tx.$queryRaw`
          SELECT "id", "pickup_number" AS "pickupNumber", "vehicle_number" AS "vehicleNumber", "status"
          FROM "pickups"
          WHERE "id" <> ${currentPickupId}::uuid
            AND "status" IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT')
            AND UPPER(REGEXP_REPLACE(COALESCE(btrim("vehicle_number"), ''), '[\s-]+', '', 'g')) = ${vKey}
          LIMIT 1
        `
      : await tx.$queryRaw`
          SELECT "id", "pickup_number" AS "pickupNumber", "vehicle_number" AS "vehicleNumber", "status"
          FROM "pickups"
          WHERE "status" IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT')
            AND UPPER(REGEXP_REPLACE(COALESCE(btrim("vehicle_number"), ''), '[\s-]+', '', 'g')) = ${vKey}
          LIMIT 1
        `;
    if (rows.length > 0) {
      throw new AppError(
        'VEHICLE_ALREADY_ON_ACTIVE_PICKUP',
        `Vehicle ${resolvedVehicleNumber} is already assigned to active pickup ${rows[0].pickupNumber} (${rows[0].status})`,
        [{ field: 'vehicleNumber', message: `Vehicle is on active pickup ${rows[0].pickupNumber}` }],
        null,
        { conflictingPickupId: rows[0].id, conflictingPickupNumber: rows[0].pickupNumber }
      );
    }
    void activeConflict;
  }

  return {
    transporterId: resolvedTransporterId,
    vehicleId: resolvedVehicleId,
    vehicleNumber: resolvedVehicleNumber,
    driverName: resolvedDriverName,
    driverMobile: resolvedDriverMobile,
  };
}

async function buildAndValidatePickupLines(tx, { purchaseId, rawLines, excludePickupId = null }) {
  // Lock purchase row & lines to prevent concurrent double-picking races
  await tx.$executeRaw`SELECT "id" FROM "purchases" WHERE "id" = ${purchaseId}::uuid FOR UPDATE`;

  const purchase = await tx.purchase.findUnique({
    where: { id: purchaseId },
    include: {
      vendor: { select: { id: true, name: true, isActive: true } },
      lines: { orderBy: { lineNo: 'asc' } },
    },
  });

  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  if (purchase.status !== 'APPROVED') {
    throw new AppError(
      'PURCHASE_NOT_APPROVED',
      `Pickups can only be created against APPROVED purchases (current status: ${purchase.status})`
    );
  }

  const pLineMap = new Map(purchase.lines.map((l) => [l.id, l]));
  const existingLines = await tx.pickupLine.findMany({
    where: {
      pickup: {
        purchaseId,
        status: { in: ['PENDING', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'] },
        ...(excludePickupId ? { id: { not: excludePickupId } } : {}),
      },
    },
    select: { purchaseLineId: true, orderedQuantity: true },
  });

  const allocatedByLine = new Map();
  for (const el of existingLines) {
    const prev = allocatedByLine.get(el.purchaseLineId) || new Decimal(0);
    allocatedByLine.set(el.purchaseLineId, prev.plus(toDecimal(el.orderedQuantity)));
  }

  const settings = await stockService.getInventorySettings(tx);
  const incomingByLine = new Map();
  const built = [];

  for (let i = 0; i < (rawLines || []).length; i += 1) {
    const raw = rawLines[i];
    const orig = pLineMap.get(raw.purchaseLineId);
    if (!orig) {
      throw new AppError('VALIDATION_ERROR', `Pickup line ${i + 1}: purchaseLineId does not belong to this purchase`, [
        { field: `lines.${i}.purchaseLineId`, message: 'Invalid purchaseLineId for this purchase' },
      ]);
    }

    const reqQty = parseStrictDecimal(raw.orderedQuantity ?? raw.quantity, { allowZero: false, maxPlaces: 3 });
    if (!reqQty) {
      throw new AppError('VALIDATION_ERROR', `Pickup line ${i + 1}: orderedQuantity must be > 0 (max 3 decimals)`, [
        { field: `lines.${i}.orderedQuantity`, message: 'Quantity must be > 0' },
      ]);
    }

    const already = allocatedByLine.get(orig.id) || new Decimal(0);
    const prevIncoming = incomingByLine.get(orig.id) || new Decimal(0);
    const totalRequested = already.plus(prevIncoming).plus(reqQty);
    const maxQty = toDecimal(orig.quantity);

    if (totalRequested.gt(maxQty)) {
      const remaining = Decimal.max(0, maxQty.minus(already).minus(prevIncoming));
      throw new AppError(
        'PICKUP_QTY_EXCEEDED',
        `Pickup line ${i + 1}: ordered quantity (${formatQty(reqQty)}) exceeds remaining unpicked quantity (${formatQty(remaining)} ${orig.unit})`,
        [{ field: `lines.${i}.orderedQuantity`, message: `Remaining quantity is ${formatQty(remaining)}` }],
        null,
        {
          purchaseLineId: orig.id,
          purchasedQuantity: formatQty(maxQty),
          alreadyPickedQuantity: formatQty(already),
          remainingQuantity: formatQty(remaining),
        }
      );
    }
    incomingByLine.set(orig.id, prevIncoming.plus(reqQty));

    const bagWt = orig.bagWeightKg !== null && orig.bagWeightKg !== undefined
      ? String(orig.bagWeightKg)
      : (orig.unit === 'BAG' ? String(settings.operations.bagWeightKg || 50) : null);

    const wt = computeLineWeightKg({
      quantity: formatQty(reqQty),
      unit: orig.unit,
      bagWeightKg: bagWt,
    });

    built.push({
      lineNo: i + 1,
      purchaseLineId: orig.id,
      productId: orig.productId,
      orderedQuantity: formatQty(reqQty),
      unit: orig.unit,
      bagWeightKg: wt.bagWeightKg ? formatQty(wt.bagWeightKg) : null,
      orderedWeightKg: formatQty(wt.weightKg),
    });
  }

  const orderedWeightTotal = built.reduce(
    (sum, l) => sum.plus(toDecimal(l.orderedWeightKg)),
    new Decimal(0)
  );

  return { purchase, lines: built, orderedWeightTotal };
}

async function fetchFullPickup(tx, id) {
  const client = tx || prisma;
  const pickup = await client.pickup.findUnique({
    where: { id },
    include: PICKUP_DETAIL_INCLUDE,
  });
  if (!pickup) {
    throw new AppError('NOT_FOUND', 'Pickup not found');
  }
  const [attachments, stockMovements] = await Promise.all([
    client.attachment.findMany({
      where: { ownerType: 'PICKUP', ownerId: id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { uploadedBy: { select: { id: true, userCode: true, name: true } } },
    }),
    client.stockMovement.findMany({
      where: { sourceId: id, sourceType: { in: ['PICKUP', 'REVERSAL', 'PURCHASE_CANCEL'] } },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  return serializePickup(pickup, {
    attachments,
    stockMovements: stockMovements.map(stockService.serializeMovement),
  });
}

async function createPickup(data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const pickupDate = parseCalendarDate(data.pickupDate);
    if (!pickupDate) {
      throw new AppError('VALIDATION_ERROR', 'pickupDate must be a valid YYYY-MM-DD date');
    }

    let expectedDeliveryDate = null;
    if (data.expectedDeliveryDate) {
      expectedDeliveryDate = parseCalendarDate(data.expectedDeliveryDate);
      if (!expectedDeliveryDate) {
        throw new AppError('VALIDATION_ERROR', 'expectedDeliveryDate must be a valid YYYY-MM-DD date');
      }
      if (formatCalendarDate(expectedDeliveryDate) < formatCalendarDate(pickupDate)) {
        throw new AppError('VALIDATION_ERROR', 'expectedDeliveryDate cannot be earlier than pickupDate', [
          { field: 'expectedDeliveryDate', message: 'Must be on or after pickupDate' },
        ]);
      }
    }

    const warehouse = await tx.warehouse.findUnique({ where: { id: data.warehouseId } });
    if (!warehouse || !warehouse.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Warehouse not found or inactive', [
        { field: 'warehouseId', message: 'Valid active warehouse is required' },
      ]);
    }

    const { purchase, lines, orderedWeightTotal } = await buildAndValidatePickupLines(tx, {
      purchaseId: data.purchaseId,
      rawLines: data.lines,
    });

    const vehInfo = await resolveVehicleAndTransporter(tx, {
      transporterId: data.transporterId,
      vehicleId: data.vehicleId,
      vehicleNumber: data.vehicleNumber,
      driverName: data.driverName,
      driverMobile: data.driverMobile,
    });

    const settings = await stockService.getInventorySettings(tx);
    const fyStartMonth = settings.operations.financialYearStartMonth || 4;
    const pickupNumber = await nextVoucherNumber(tx, 'PKP', pickupDate, fyStartMonth);

    let created;
    try {
      created = await tx.pickup.create({
        data: {
          pickupNumber,
          purchaseId: purchase.id,
          vendorId: purchase.vendorId,
          warehouseId: warehouse.id,
          pickupDate,
          expectedDeliveryDate,
          status: 'PENDING',
          pickupPersonName: data.pickupPersonName.trim(),
          pickupPersonMobile: data.pickupPersonMobile ? data.pickupPersonMobile.trim() : null,
          transporterId: vehInfo.transporterId,
          vehicleId: vehInfo.vehicleId,
          vehicleNumber: vehInfo.vehicleNumber,
          driverName: vehInfo.driverName,
          driverMobile: vehInfo.driverMobile,
          orderedWeightKg: formatQty(orderedWeightTotal),
          remarks: data.remarks ? data.remarks.trim() : null,
          createdById: actorUserId,
          updatedById: actorUserId,
          lines: { create: lines },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'PENDING',
              changedById: actorUserId,
              note: 'Pickup created',
            },
          },
        },
      });
    } catch (err) {
      if (String(err?.message || '').includes('VEHICLE_ALREADY_ON_ACTIVE_PICKUP')) {
        throw new AppError('VEHICLE_ALREADY_ON_ACTIVE_PICKUP', 'Vehicle is already assigned to another active pickup');
      }
      throw err;
    }

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.PICKUP_CREATED,
      entityType: 'PICKUP',
      entityId: created.id,
      payload: {
        pickupNumber,
        purchaseId: purchase.id,
        purchaseNumber: purchase.voucherNumber,
        vendorId: purchase.vendorId,
        warehouseId: warehouse.id,
        orderedWeightKg: formatQty(orderedWeightTotal),
        createdById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PICKUP_CREATED',
      entityType: 'pickup',
      entityId: created.id,
      after: {
        pickupNumber,
        purchaseId: purchase.id,
        warehouseId: warehouse.id,
        orderedWeightKg: formatQty(orderedWeightTotal),
        vehicleNumber: vehInfo.vehicleNumber,
      },
      ip,
      requestId,
    });

    return fetchFullPickup(tx, created.id);
  }, TX_OPTS);
}

async function listPickups(query = {}, callerCtx = { canViewAll: true, userId: null }) {
  const { page, pageSize, skip } = parsePagination(query);
  const conditions = [];
  const params = [];
  const addParam = (val) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (!callerCtx.canViewAll || query.scope === 'mine') {
    conditions.push(`p.created_by_id = ${addParam(callerCtx.userId)}::uuid`);
  }
  if (query.purchaseId) conditions.push(`p.purchase_id = ${addParam(query.purchaseId)}::uuid`);
  if (query.vendorId) conditions.push(`p.vendor_id = ${addParam(query.vendorId)}::uuid`);
  if (query.warehouseId) conditions.push(`p.warehouse_id = ${addParam(query.warehouseId)}::uuid`);
  if (query.transporterId) conditions.push(`p.transporter_id = ${addParam(query.transporterId)}::uuid`);
  if (query.status) conditions.push(`p.status = ${addParam(query.status)}`);
  if (query.varianceOnly === 'true') conditions.push(`p.variance_flag = true`);
  if (query.overdueOnly === 'true') {
    const todayP = addParam(getTodayIstDateString());
    conditions.push(`p.status IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT') AND p.expected_delivery_date < ${todayP}::date`);
  }
  if (query.pickupPerson && query.pickupPerson.trim()) {
    conditions.push(`p.pickup_person_name ILIKE ${addParam(`%${query.pickupPerson.trim()}%`)}`);
  }
  if (query.vehicleNumber && query.vehicleNumber.trim()) {
    conditions.push(`p.vehicle_number ILIKE ${addParam(`%${query.vehicleNumber.trim()}%`)}`);
  }
  if (query.from) {
    const f = parseCalendarDate(query.from);
    if (f) conditions.push(`p.pickup_date >= ${addParam(query.from)}::date`);
  }
  if (query.to) {
    const t = parseCalendarDate(query.to);
    if (t) conditions.push(`p.pickup_date <= ${addParam(query.to)}::date`);
  }
  if (query.q && query.q.trim()) {
    const termP = addParam(`%${query.q.trim()}%`);
    conditions.push(`(
      p.pickup_number ILIKE ${termP}
      OR p.pickup_person_name ILIKE ${termP}
      OR p.vehicle_number ILIKE ${termP}
      OR v.name ILIKE ${termP}
      OR pur.voucher_number ILIKE ${termP}
    )`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitP = addParam(pageSize);
  const offsetP = addParam(skip);

  // Single PostgreSQL round-trip (eliminates Prisma nested relation query fan-out)
  const sql = `
    SELECT
      p.id,
      p.pickup_number AS "pickupNumber",
      p.purchase_id AS "purchaseId",
      CASE WHEN pur.id IS NOT NULL THEN json_build_object(
        'id', pur.id, 'voucherNumber', pur.voucher_number,
        'purchaseDate', pur.purchase_date, 'status', pur.status
      ) ELSE NULL END AS purchase,
      p.vendor_id AS "vendorId",
      CASE WHEN v.id IS NOT NULL THEN json_build_object(
        'id', v.id, 'code', v.code, 'name', v.name, 'city', v.city, 'mobile', v.mobile
      ) ELSE NULL END AS vendor,
      p.warehouse_id AS "warehouseId",
      CASE WHEN w.id IS NOT NULL THEN json_build_object(
        'id', w.id, 'code', w.code, 'name', w.name
      ) ELSE NULL END AS warehouse,
      p.pickup_date AS "pickupDate",
      p.expected_delivery_date AS "expectedDeliveryDate",
      p.status,
      p.pickup_person_name AS "pickupPersonName",
      p.pickup_person_mobile AS "pickupPersonMobile",
      p.transporter_id AS "transporterId",
      CASE WHEN tr.id IS NOT NULL THEN json_build_object(
        'id', tr.id, 'code', tr.code, 'name', tr.name, 'mobile', tr.mobile
      ) ELSE NULL END AS transporter,
      p.vehicle_id AS "vehicleId",
      p.vehicle_number AS "vehicleNumber",
      p.driver_name AS "driverName",
      p.driver_mobile AS "driverMobile",
      p.ordered_weight_kg AS "orderedWeightKg",
      p.actual_weight_kg AS "actualWeightKg",
      p.variance_kg AS "varianceKg",
      p.variance_percent AS "variancePercent",
      p.variance_flag AS "varianceFlag",
      p.weighbridge_slip_number AS "weighbridgeSlipNumber",
      p.gross_weight_kg AS "grossWeightKg",
      p.tare_weight_kg AS "tareWeightKg",
      p.remarks,
      p.picked_up_at AS "pickedUpAt",
      p.in_transit_at AS "inTransitAt",
      p.delivered_at AS "deliveredAt",
      p.delivered_by_id AS "deliveredById",
      CASE WHEN du.id IS NOT NULL THEN json_build_object('id', du.id, 'userCode', du.user_code, 'name', du.name) ELSE NULL END AS "deliveredBy",
      p.cancelled_at AS "cancelledAt",
      p.cancelled_by_id AS "cancelledById",
      p.cancel_reason AS "cancelReason",
      p.created_by_id AS "createdById",
      CASE WHEN cu.id IS NOT NULL THEN json_build_object('id', cu.id, 'userCode', cu.user_code, 'name', cu.name) ELSE NULL END AS "createdBy",
      p.updated_by_id AS "updatedById",
      p.version,
      p.created_at AS "createdAt",
      p.updated_at AS "updatedAt",
      COALESCE((
        SELECT json_agg(
          json_build_object(
            'id', pl.id,
            'lineNo', pl.line_no,
            'purchaseLineId', pl.purchase_line_id,
            'productId', pl.product_id,
            'product', CASE WHEN pr.id IS NOT NULL THEN json_build_object('id', pr.id, 'code', pr.code, 'name', pr.name, 'unit', pr.unit) ELSE NULL END,
            'orderedQuantity', pl.ordered_quantity,
            'unit', pl.unit,
            'bagWeightKg', pl.bag_weight_kg,
            'orderedWeightKg', pl.ordered_weight_kg,
            'actualQuantity', pl.actual_quantity,
            'actualWeightKg', pl.actual_weight_kg,
            'varianceKg', pl.variance_kg,
            'varianceReason', pl.variance_reason
          ) ORDER BY pl.line_no ASC
        )
        FROM pickup_lines pl
        LEFT JOIN products pr ON pr.id = pl.product_id
        WHERE pl.pickup_id = p.id
      ), '[]'::json) AS lines,
      COUNT(*) OVER()::int AS _total
    FROM pickups p
    LEFT JOIN purchases pur ON pur.id = p.purchase_id
    LEFT JOIN parties v ON v.id = p.vendor_id
    LEFT JOIN warehouses w ON w.id = p.warehouse_id
    LEFT JOIN parties tr ON tr.id = p.transporter_id
    LEFT JOIN users cu ON cu.id = p.created_by_id
    LEFT JOIN users du ON du.id = p.delivered_by_id
    ${whereSql}
    ORDER BY p.pickup_date DESC, p.created_at DESC
    LIMIT ${limitP} OFFSET ${offsetP}
  `;

  const res = await pool.query(sql, params);
  const total = res.rows.length > 0 ? res.rows[0]._total : 0;
  const items = res.rows.map((r) => serializePickup(r));
  return { items, total, page, pageSize };
}

async function getPickupById(id, callerCtx = { canViewAll: true, userId: null }) {
  const pickup = await fetchFullPickup(prisma, id);
  assertPickupReadScope(pickup, callerCtx);
  return pickup;
}

async function updatePickup(id, data, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "pickups" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.pickup.findUnique({ where: { id }, include: { lines: true } });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Pickup not found');
    }
    if (!canViewAll && existing.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only update pickups you created');
    }
    if (existing.version !== data.version) {
      throw new AppError('VERSION_CONFLICT', 'Pickup was modified by another request. Reload and retry.');
    }
    if (!['PENDING', 'PICKED_UP'].includes(existing.status)) {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot edit pickup in status ${existing.status}`);
    }
    if (data.lines && existing.status !== 'PENDING') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Pickup lines can only be changed while status is PENDING');
    }

    const pickupDate = data.pickupDate ? parseCalendarDate(data.pickupDate) : existing.pickupDate;
    if (!pickupDate) {
      throw new AppError('VALIDATION_ERROR', 'Invalid pickupDate');
    }
    let expectedDeliveryDate = existing.expectedDeliveryDate;
    if (data.expectedDeliveryDate !== undefined) {
      expectedDeliveryDate = data.expectedDeliveryDate ? parseCalendarDate(data.expectedDeliveryDate) : null;
      if (data.expectedDeliveryDate && !expectedDeliveryDate) {
        throw new AppError('VALIDATION_ERROR', 'Invalid expectedDeliveryDate');
      }
      if (expectedDeliveryDate && formatCalendarDate(expectedDeliveryDate) < formatCalendarDate(pickupDate)) {
        throw new AppError('VALIDATION_ERROR', 'expectedDeliveryDate cannot precede pickupDate');
      }
    }

    let warehouseId = existing.warehouseId;
    if (data.warehouseId && data.warehouseId !== existing.warehouseId) {
      const wh = await tx.warehouse.findUnique({ where: { id: data.warehouseId } });
      if (!wh || !wh.isActive) {
        throw new AppError('VALIDATION_ERROR', 'Target warehouse not found or inactive');
      }
      warehouseId = wh.id;
    }

    const vehInfo = await resolveVehicleAndTransporter(tx, {
      transporterId: data.transporterId !== undefined ? data.transporterId : existing.transporterId,
      vehicleId: data.vehicleId !== undefined ? data.vehicleId : existing.vehicleId,
      vehicleNumber: data.vehicleNumber !== undefined ? data.vehicleNumber : existing.vehicleNumber,
      driverName: data.driverName !== undefined ? data.driverName : existing.driverName,
      driverMobile: data.driverMobile !== undefined ? data.driverMobile : existing.driverMobile,
      currentPickupId: id,
    });

    let orderedWeightKg = existing.orderedWeightKg;
    if (data.lines) {
      const rebuilt = await buildAndValidatePickupLines(tx, {
        purchaseId: existing.purchaseId,
        rawLines: data.lines,
        excludePickupId: id,
      });
      await tx.pickupLine.deleteMany({ where: { pickupId: id } });
      await tx.pickupLine.createMany({
        data: rebuilt.lines.map((l) => ({ ...l, pickupId: id })),
      });
      orderedWeightKg = formatQty(rebuilt.orderedWeightTotal);
    }

    await tx.pickup.update({
      where: { id },
      data: {
        warehouseId,
        pickupDate,
        expectedDeliveryDate,
        pickupPersonName: data.pickupPersonName !== undefined ? data.pickupPersonName.trim() : existing.pickupPersonName,
        pickupPersonMobile: data.pickupPersonMobile !== undefined ? (data.pickupPersonMobile?.trim() || null) : existing.pickupPersonMobile,
        transporterId: vehInfo.transporterId,
        vehicleId: vehInfo.vehicleId,
        vehicleNumber: vehInfo.vehicleNumber,
        driverName: vehInfo.driverName,
        driverMobile: vehInfo.driverMobile,
        orderedWeightKg,
        remarks: data.remarks !== undefined ? (data.remarks?.trim() || null) : existing.remarks,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PICKUP_UPDATED',
      entityType: 'pickup',
      entityId: id,
      before: {
        warehouseId: existing.warehouseId,
        vehicleNumber: existing.vehicleNumber,
        orderedWeightKg: formatQty(existing.orderedWeightKg),
      },
      after: {
        warehouseId,
        vehicleNumber: vehInfo.vehicleNumber,
        orderedWeightKg: formatQty(orderedWeightKg),
      },
      ip,
      requestId,
    });

    return fetchFullPickup(tx, id);
  }, TX_OPTS);
}

async function transitionPickupStatus(
  id,
  { expectedFromStatus, targetStatus, note = null, vehicleNumber = undefined, driverName = undefined, driverMobile = undefined },
  { actorUserId, canViewAll = true, ip = null, requestId = null }
) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "pickups" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.pickup.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Pickup not found');
    }
    if (!canViewAll && existing.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only update pickups you created');
    }
    if (existing.status !== expectedFromStatus) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Pickup ${existing.pickupNumber} must be in ${expectedFromStatus} to transition to ${targetStatus} (current: ${existing.status})`
      );
    }

    const patch = {
      status: targetStatus,
      updatedById: actorUserId,
      version: { increment: 1 },
    };

    if (targetStatus === 'PICKED_UP') {
      patch.pickedUpAt = new Date();
    } else if (targetStatus === 'IN_TRANSIT') {
      patch.inTransitAt = new Date();
    }

    if (vehicleNumber !== undefined || driverName !== undefined || driverMobile !== undefined) {
      const vehInfo = await resolveVehicleAndTransporter(tx, {
        transporterId: existing.transporterId,
        vehicleId: existing.vehicleId,
        vehicleNumber: vehicleNumber !== undefined ? vehicleNumber : existing.vehicleNumber,
        driverName: driverName !== undefined ? driverName : existing.driverName,
        driverMobile: driverMobile !== undefined ? driverMobile : existing.driverMobile,
        currentPickupId: id,
      });
      patch.vehicleNumber = vehInfo.vehicleNumber;
      patch.driverName = vehInfo.driverName;
      patch.driverMobile = vehInfo.driverMobile;
    }

    await tx.pickup.update({ where: { id }, data: patch });
    await tx.pickupStatusHistory.create({
      data: {
        pickupId: id,
        fromStatus: existing.status,
        toStatus: targetStatus,
        changedById: actorUserId,
        note: note || `Moved to ${targetStatus}`,
      },
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.PICKUP_STATUS_CHANGED,
      entityType: 'PICKUP',
      entityId: id,
      payload: {
        pickupNumber: existing.pickupNumber,
        fromStatus: existing.status,
        toStatus: targetStatus,
        actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: `PICKUP_${targetStatus}`,
      entityType: 'pickup',
      entityId: id,
      before: { status: existing.status },
      after: { status: targetStatus, note },
      ip,
      requestId,
    });

    return fetchFullPickup(tx, id);
  }, TX_OPTS);
}

function computeVarianceMetrics(orderedTotal, actualTotal, pickupSettings) {
  const varianceKg = actualTotal.minus(orderedTotal).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const absVarianceKg = varianceKg.abs();
  const variancePercent = orderedTotal.gt(0)
    ? varianceKg.div(orderedTotal).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : new Decimal(0);
  const absPercent = variancePercent.abs();

  const pctLimit = toDecimal(pickupSettings.varianceFlagPercent ?? 2);
  const kgLimit = toDecimal(pickupSettings.varianceFlagKg ?? 100);
  const varianceFlag = absVarianceKg.gte(kgLimit) || absPercent.gte(pctLimit);

  return {
    varianceKg,
    variancePercent,
    varianceFlag,
  };
}

function validateWeighbridgeAndLineQuantities(pickup, lineInputs, { grossWeightKg, tareWeightKg }, pickupSettings) {
  const lineInputMap = new Map(
    (lineInputs || []).map((l) => [l.pickupLineId || l.id, l])
  );
  if (lineInputMap.size === 0) {
    throw new AppError('VALIDATION_ERROR', 'lines with actualQuantity per pickup line are required');
  }

  let actualTotalKg = new Decimal(0);
  const lineComputations = [];

  for (const pLine of pickup.lines) {
    const inp = lineInputMap.get(pLine.id);
    if (!inp) {
      throw new AppError('VALIDATION_ERROR', `Actual quantity is required for pickup line ${pLine.lineNo}`, [
        { field: 'lines', message: `Missing actualQuantity for line ${pLine.id}` },
      ]);
    }
    const actualQty = parseStrictDecimal(inp.actualQuantity, { allowZero: true, maxPlaces: 3 });
    if (!actualQty) {
      throw new AppError('VALIDATION_ERROR', `Line ${pLine.lineNo}: actualQuantity must be >= 0 (max 3 decimals)`);
    }

    let actualWtKg = new Decimal(0);
    if (actualQty.gt(0)) {
      const wt = computeLineWeightKg({
        quantity: formatQty(actualQty),
        unit: pLine.unit,
        bagWeightKg: pLine.bagWeightKg ? String(pLine.bagWeightKg) : null,
      });
      actualWtKg = wt.weightKg;
    }
    const lineVarianceKg = actualWtKg.minus(toDecimal(pLine.orderedWeightKg)).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    actualTotalKg = actualTotalKg.plus(actualWtKg);

    lineComputations.push({
      pickupLine: pLine,
      actualQty,
      actualWtKg,
      lineVarianceKg,
      varianceReason: inp.varianceReason ? inp.varianceReason.trim() : null,
    });
  }

  let parsedGross = null;
  let parsedTare = null;
  if (grossWeightKg !== undefined && grossWeightKg !== null && grossWeightKg !== '') {
    parsedGross = parseStrictDecimal(grossWeightKg, { allowZero: false, maxPlaces: 3 });
    if (!parsedGross) {
      throw new AppError('VALIDATION_ERROR', 'grossWeightKg must be > 0 (max 3 decimals)');
    }
  }
  if (tareWeightKg !== undefined && tareWeightKg !== null && tareWeightKg !== '') {
    parsedTare = parseStrictDecimal(tareWeightKg, { allowZero: true, maxPlaces: 3 });
    if (!parsedTare) {
      throw new AppError('VALIDATION_ERROR', 'tareWeightKg must be >= 0 (max 3 decimals)');
    }
  }

  if (parsedGross && parsedTare) {
    if (parsedTare.gt(parsedGross)) {
      throw new AppError('WEIGHBRIDGE_MISMATCH', 'tareWeightKg cannot exceed grossWeightKg', [
        { field: 'tareWeightKg', message: 'Tare weight exceeds gross weight' },
      ]);
    }
    const wbNetKg = parsedGross.minus(parsedTare);
    const tolKg = toDecimal(pickupSettings.weighbridgeToleranceKg ?? 25);
    const diff = wbNetKg.minus(actualTotalKg).abs();
    if (diff.gt(tolKg)) {
      throw new AppError(
        'WEIGHBRIDGE_MISMATCH',
        `Weighbridge net weight (${formatQty(wbNetKg)} KG) differs from line actual weights (${formatQty(actualTotalKg)} KG) by ${formatQty(diff)} KG, exceeding tolerance of ${formatQty(tolKg)} KG`
      );
    }
  }

  return {
    lineComputations,
    actualTotalKg,
    parsedGross,
    parsedTare,
  };
}

async function deliverPickup(id, data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "pickups" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const pickup = await tx.pickup.findUnique({
      where: { id },
      include: {
        lines: { orderBy: { lineNo: 'asc' } },
      },
    });
    if (!pickup) {
      throw new AppError('NOT_FOUND', 'Pickup not found');
    }
    if (pickup.status === 'DELIVERED') {
      throw new AppError('ALREADY_DELIVERED', `Pickup ${pickup.pickupNumber} has already been delivered`);
    }
    if (pickup.status !== 'IN_TRANSIT') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Pickup ${pickup.pickupNumber} must be IN_TRANSIT before delivery (current: ${pickup.status})`
      );
    }

    const deliveryDateStr = data.deliveryDate || getTodayIstDateString();
    const deliveryDateParsed = parseCalendarDate(deliveryDateStr);
    if (!deliveryDateParsed) {
      throw new AppError('VALIDATION_ERROR', 'deliveryDate must be a valid YYYY-MM-DD date');
    }
    if (deliveryDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'deliveryDate cannot be in the future');
    }

    const settings = await stockService.getInventorySettings(tx);
    await resolveOpenFinancialYearAndCheckLock(tx, deliveryDateStr);

    const { lineComputations, actualTotalKg, parsedGross, parsedTare } = validateWeighbridgeAndLineQuantities(
      pickup,
      data.lines,
      { grossWeightKg: data.grossWeightKg, tareWeightKg: data.tareWeightKg },
      settings.pickups
    );

    const orderedTotal = toDecimal(pickup.orderedWeightKg);
    const variance = computeVarianceMetrics(orderedTotal, actualTotalKg, settings.pickups);

    // Pre-lock all (warehouseId, productId) pairs cleanly before writing movements
    await stockService.lockStockBalancePairs(
      tx,
      lineComputations.map((c) => ({ warehouseId: pickup.warehouseId, productId: c.pickupLine.productId }))
    );

    // 1. Bulk-update all pickup lines in ONE SQL query instead of N sequential updates
    const lineUpdatesPayload = lineComputations.map((item) => ({
      id: item.pickupLine.id,
      actual_quantity: formatQty(item.actualQty),
      actual_weight_kg: formatQty(item.actualWtKg),
      variance_kg: formatQty(item.lineVarianceKg),
      variance_reason: item.varianceReason || null,
    }));
    await tx.$executeRaw`
      UPDATE "pickup_lines" AS pl
      SET
        "actual_quantity" = v.actual_quantity::numeric(14,3),
        "actual_weight_kg" = v.actual_weight_kg::numeric(14,3),
        "variance_kg" = v.variance_kg::numeric(14,3),
        "variance_reason" = v.variance_reason
      FROM jsonb_to_recordset(${JSON.stringify(lineUpdatesPayload)}::jsonb) AS v(
        id uuid,
        actual_quantity text,
        actual_weight_kg text,
        variance_kg text,
        variance_reason text
      )
      WHERE pl."id" = v.id
    `;

    // 2. Bulk-insert all PICKUP_RECEIPT stock movements in ONE createMany (PostgreSQL AFTER INSERT
    // trigger maintains stock_balances atomically in this exact same transaction).
    if (settings.inventory.enabled !== false) {
      const movementsToInsert = lineComputations
        .filter((item) => item.actualWtKg.gt(0))
        .map((item) => ({
          movementDate: deliveryDateParsed,
          warehouseId: pickup.warehouseId,
          productId: item.pickupLine.productId,
          quantityKg: formatQty(item.actualWtKg),
          movementType: 'PICKUP_RECEIPT',
          enteredQuantity: formatQty(item.actualQty),
          enteredUnit: String(item.pickupLine.unit || 'KG').trim().toUpperCase(),
          sourceType: 'PICKUP',
          sourceId: pickup.id,
          sourceLineId: item.pickupLine.id,
          sourceNumber: pickup.pickupNumber,
          postingKey: `PICKUP:${pickup.id}:RECEIPT:${item.pickupLine.id}`,
          reversesMovementId: null,
          reason: `Pickup delivery receipt (${pickup.pickupNumber})`,
          createdById: actorUserId,
        }));

      if (movementsToInsert.length > 0) {
        const allowNegative = Boolean(settings.inventory.allowNegativeStock);
        await tx.$executeRaw`SELECT set_config('app.allow_negative_stock', ${allowNegative ? 'on' : 'off'}, true)`;
        await tx.stockMovement.createMany({
          data: movementsToInsert,
          skipDuplicates: true,
        });
      }
    }

    await tx.pickup.update({
      where: { id },
      data: {
        status: 'DELIVERED',
        actualWeightKg: formatQty(actualTotalKg),
        varianceKg: formatQty(variance.varianceKg),
        variancePercent: variance.variancePercent.toFixed(2),
        varianceFlag: variance.varianceFlag,
        weighbridgeSlipNumber: data.weighbridgeSlipNumber ? data.weighbridgeSlipNumber.trim() : pickup.weighbridgeSlipNumber,
        grossWeightKg: parsedGross ? formatQty(parsedGross) : pickup.grossWeightKg,
        tareWeightKg: parsedTare ? formatQty(parsedTare) : pickup.tareWeightKg,
        remarks: data.remarks ? data.remarks.trim() : pickup.remarks,
        deliveredAt: new Date(),
        deliveredById: actorUserId,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await tx.pickupStatusHistory.create({
      data: {
        pickupId: id,
        fromStatus: 'IN_TRANSIT',
        toStatus: 'DELIVERED',
        changedById: actorUserId,
        note: `Delivered on ${deliveryDateStr}; actual ${formatQty(actualTotalKg)} KG (variance ${formatQty(variance.varianceKg)} KG)`,
      },
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.PICKUP_DELIVERED,
      entityType: 'PICKUP',
      entityId: id,
      payload: {
        pickupNumber: pickup.pickupNumber,
        purchaseId: pickup.purchaseId,
        warehouseId: pickup.warehouseId,
        orderedWeightKg: formatQty(orderedTotal),
        actualWeightKg: formatQty(actualTotalKg),
        varianceKg: formatQty(variance.varianceKg),
        deliveredById: actorUserId,
      },
    });

    if (variance.varianceFlag) {
      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.PICKUP_VARIANCE_FLAGGED,
        entityType: 'PICKUP',
        entityId: id,
        payload: {
          pickupNumber: pickup.pickupNumber,
          purchaseId: pickup.purchaseId,
          orderedWeightKg: formatQty(orderedTotal),
          actualWeightKg: formatQty(actualTotalKg),
          varianceKg: formatQty(variance.varianceKg),
          variancePercent: variance.variancePercent.toFixed(2),
        },
      });
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PICKUP_DELIVERED',
      entityType: 'pickup',
      entityId: id,
      before: { status: 'IN_TRANSIT' },
      after: {
        status: 'DELIVERED',
        actualWeightKg: formatQty(actualTotalKg),
        varianceKg: formatQty(variance.varianceKg),
        varianceFlag: variance.varianceFlag,
      },
      ip,
      requestId,
    });

    return fetchFullPickup(tx, id);
  }, TX_OPTS);
}

async function cancelPickupInTx(tx, pickup, { reason, actorUserId, ip = null, requestId = null }) {
  if (!['PENDING', 'PICKED_UP', 'IN_TRANSIT'].includes(pickup.status)) {
    if (pickup.status === 'DELIVERED') {
      throw new AppError('ALREADY_DELIVERED', `Delivered pickup ${pickup.pickupNumber} cannot be cancelled`);
    }
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel pickup in status ${pickup.status}`);
  }

  await tx.pickup.update({
    where: { id: pickup.id },
    data: {
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelledById: actorUserId,
      cancelReason: reason,
      updatedById: actorUserId,
      version: { increment: 1 },
    },
  });

  await tx.pickupStatusHistory.create({
    data: {
      pickupId: pickup.id,
      fromStatus: pickup.status,
      toStatus: 'CANCELLED',
      changedById: actorUserId,
      note: reason,
    },
  });

  await emitDomainEvent(tx, {
    type: DOMAIN_EVENT_TYPES.PICKUP_CANCELLED,
    entityType: 'PICKUP',
    entityId: pickup.id,
    payload: {
      pickupNumber: pickup.pickupNumber,
      purchaseId: pickup.purchaseId,
      previousStatus: pickup.status,
      reason,
      cancelledById: actorUserId,
    },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'PICKUP_CANCELLED',
    entityType: 'pickup',
    entityId: pickup.id,
    before: { status: pickup.status },
    after: { status: 'CANCELLED', reason },
    ip,
    requestId,
  });
}

async function cancelPickup(id, { reason }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "pickups" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const pickup = await tx.pickup.findUnique({ where: { id } });
    if (!pickup) {
      throw new AppError('NOT_FOUND', 'Pickup not found');
    }

    await cancelPickupInTx(tx, pickup, { reason: trimmedReason, actorUserId, ip, requestId });
    return fetchFullPickup(tx, id);
  }, TX_OPTS);
}

/**
 * Owner-only correction of a DELIVERED pickup receipt.
 * Appends new PICKUP_RECEIPT movement(s) + REVERSAL movement(s) for prior un-reversed receipts inside one transaction.
 */
async function correctDeliveredReceipt(id, data, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof data.reason === 'string' ? data.reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Correction reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "pickups" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const pickup = await tx.pickup.findUnique({
      where: { id },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!pickup) {
      throw new AppError('NOT_FOUND', 'Pickup not found');
    }
    if (pickup.status !== 'DELIVERED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Receipt correction is only allowed for DELIVERED pickups (current: ${pickup.status})`
      );
    }

    const correctionDateStr = data.correctionDate || getTodayIstDateString();
    const correctionDateParsed = parseCalendarDate(correctionDateStr);
    if (!correctionDateParsed) {
      throw new AppError('VALIDATION_ERROR', 'correctionDate must be YYYY-MM-DD');
    }
    if (correctionDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'correctionDate cannot be in the future');
    }

    const settings = await stockService.getInventorySettings(tx);
    await resolveOpenFinancialYearAndCheckLock(tx, correctionDateStr);

    const { lineComputations, actualTotalKg, parsedGross, parsedTare } = validateWeighbridgeAndLineQuantities(
      pickup,
      data.lines,
      { grossWeightKg: data.grossWeightKg, tareWeightKg: data.tareWeightKg },
      settings.pickups
    );

    const roundTag = `v${pickup.version}`;
    await stockService.lockStockBalancePairs(
      tx,
      lineComputations.map((c) => ({ warehouseId: pickup.warehouseId, productId: c.pickupLine.productId }))
    );

    for (const item of lineComputations) {
      const pLine = item.pickupLine;
      const prevActualKg = toDecimal(pLine.actualWeightKg || 0);
      if (item.actualWtKg.eq(prevActualKg)) {
        await tx.pickupLine.update({
          where: { id: pLine.id },
          data: {
            actualQuantity: formatQty(item.actualQty),
            actualWeightKg: formatQty(item.actualWtKg),
            varianceKg: formatQty(item.lineVarianceKg),
            varianceReason: item.varianceReason ?? pLine.varianceReason,
          },
        });
        continue;
      }

      // Find any un-reversed PICKUP_RECEIPT movement for this pickup line
      const activeReceiptMovements = await tx.stockMovement.findMany({
        where: {
          sourceType: 'PICKUP',
          sourceId: pickup.id,
          sourceLineId: pLine.id,
          movementType: 'PICKUP_RECEIPT',
          reversedBy: null,
        },
        orderBy: { createdAt: 'asc' },
      });

      if (settings.inventory.enabled !== false) {
        // Post replacement PICKUP_RECEIPT first when > 0, then reverse prior receipt(s) so net negative check validates exact resulting stock
        if (item.actualWtKg.gt(0)) {
          await stockService.postMovement(
            tx,
            {
              postingKey: `PICKUP:${pickup.id}:CORRECT_NEW:${roundTag}:${pLine.id}`,
              movementDate: correctionDateStr,
              warehouseId: pickup.warehouseId,
              productId: pLine.productId,
              movementType: 'PICKUP_RECEIPT',
              enteredQuantity: formatQty(item.actualQty),
              enteredUnit: pLine.unit,
              bagWeightKg: pLine.bagWeightKg ? String(pLine.bagWeightKg) : null,
              sourceType: 'PICKUP',
              sourceId: pickup.id,
              sourceLineId: pLine.id,
              sourceNumber: pickup.pickupNumber,
              reason: `Receipt correction (${pickup.pickupNumber}): ${trimmedReason}`,
              createdById: actorUserId,
            },
            { ip, requestId }
          );
        }

        for (const oldMov of activeReceiptMovements) {
          await stockService.reverseMovement(
            tx,
            {
              movementId: oldMov.id,
              postingKey: `PICKUP:${pickup.id}:CORRECT_REV:${roundTag}:${oldMov.id}`,
              reversalDate: correctionDateStr,
              sourceType: 'REVERSAL',
              sourceId: pickup.id,
              sourceLineId: pLine.id,
              sourceNumber: pickup.pickupNumber,
              reason: `Receipt correction reversal (${pickup.pickupNumber}): ${trimmedReason}`,
              createdById: actorUserId,
            },
            { ip, requestId, insufficientErrorCode: 'INSUFFICIENT_STOCK_TO_REVERSE' }
          );
        }
      }

      await tx.pickupLine.update({
        where: { id: pLine.id },
        data: {
          actualQuantity: formatQty(item.actualQty),
          actualWeightKg: formatQty(item.actualWtKg),
          varianceKg: formatQty(item.lineVarianceKg),
          varianceReason: item.varianceReason ?? pLine.varianceReason,
        },
      });
    }

    const orderedTotal = toDecimal(pickup.orderedWeightKg);
    const variance = computeVarianceMetrics(orderedTotal, actualTotalKg, settings.pickups);

    await tx.pickup.update({
      where: { id },
      data: {
        actualWeightKg: formatQty(actualTotalKg),
        varianceKg: formatQty(variance.varianceKg),
        variancePercent: variance.variancePercent.toFixed(2),
        varianceFlag: variance.varianceFlag,
        weighbridgeSlipNumber: data.weighbridgeSlipNumber !== undefined ? (data.weighbridgeSlipNumber?.trim() || null) : pickup.weighbridgeSlipNumber,
        grossWeightKg: parsedGross ? formatQty(parsedGross) : pickup.grossWeightKg,
        tareWeightKg: parsedTare ? formatQty(parsedTare) : pickup.tareWeightKg,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await tx.pickupStatusHistory.create({
      data: {
        pickupId: id,
        fromStatus: 'DELIVERED',
        toStatus: 'DELIVERED',
        changedById: actorUserId,
        note: `Receipt corrected from ${formatQty(pickup.actualWeightKg || 0)} KG to ${formatQty(actualTotalKg)} KG: ${trimmedReason}`,
      },
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.PICKUP_RECEIPT_CORRECTED,
      entityType: 'PICKUP',
      entityId: id,
      payload: {
        pickupNumber: pickup.pickupNumber,
        previousActualKg: formatQty(pickup.actualWeightKg || 0),
        correctedActualKg: formatQty(actualTotalKg),
        reason: trimmedReason,
        correctedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PICKUP_RECEIPT_CORRECTED',
      entityType: 'pickup',
      entityId: id,
      before: { actualWeightKg: formatQty(pickup.actualWeightKg || 0), varianceKg: formatQty(pickup.varianceKg || 0) },
      after: { actualWeightKg: formatQty(actualTotalKg), varianceKg: formatQty(variance.varianceKg), reason: trimmedReason },
      ip,
      requestId,
    });

    return fetchFullPickup(tx, id);
  }, TX_OPTS);
}

async function uploadPickupAttachment(pickupId, file, { kind = 'weighbridge_slip', actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const pickup = await prisma.pickup.findUnique({
    where: { id: pickupId },
    select: { id: true, status: true, createdById: true },
  });
  if (!pickup) {
    throw new AppError('NOT_FOUND', 'Pickup not found');
  }
  if (!canViewAll && pickup.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only attach files to pickups you created');
  }
  if (pickup.status === 'CANCELLED') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Cannot attach files to a CANCELLED pickup');
  }
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('VALIDATION_ERROR', 'File is required');
  }

  const settings = await stockService.getInventorySettings(prisma);
  const maxMb = Number(settings.pickups.attachmentMaxMb || 10);
  if (file.buffer.length > Math.floor(maxMb * 1024 * 1024)) {
    throw new AppError('PAYLOAD_TOO_LARGE', `Attachment exceeds maximum size of ${maxMb} MB`);
  }
  const signature = detectFileSignature(file.buffer, file.originalname);
  if (!signature || !ALLOWED_PICKUP_ATTACHMENT_EXTS.has(signature.ext)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid file type. Allowed actual types: PDF, JPG, JPEG, PNG');
  }

  return fileService.uploadFile({
    file,
    ownerType: 'PICKUP',
    ownerId: pickupId,
    kind: kind || 'weighbridge_slip',
    actorUserId,
    ip,
    requestId,
  });
}

async function deletePickupAttachment(pickupId, attId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const pickup = await prisma.pickup.findUnique({
    where: { id: pickupId },
    select: { id: true, status: true, createdById: true },
  });
  if (!pickup) {
    throw new AppError('NOT_FOUND', 'Pickup not found');
  }
  if (!canViewAll && pickup.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only remove attachments from pickups you created');
  }
  if (pickup.status === 'CANCELLED') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Cannot modify attachments on a CANCELLED pickup');
  }
  const att = await prisma.attachment.findFirst({
    where: { id: attId, ownerType: 'PICKUP', ownerId: pickupId, deletedAt: null },
  });
  if (!att) {
    throw new AppError('NOT_FOUND', 'Attachment not found on this pickup');
  }
  const deleted = await fileService.softDeleteAttachment(attId, { actorUserId, ip, requestId });
  await logActivity(prisma, {
    userId: actorUserId,
    action: 'PICKUP_ATTACHMENT_REMOVED',
    entityType: 'pickup',
    entityId: pickupId,
    before: { attachmentId: attId, originalName: att.originalName },
    ip,
    requestId,
  });
  return deleted;
}

/**
 * GET /purchases/:id/receipt-summary: Ordered vs picked up vs delivered vs returned vs remaining per purchase line.
 */
async function getPurchaseReceiptSummary(purchaseId) {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: {
      vendor: { select: { id: true, code: true, name: true } },
      lines: {
        orderBy: { lineNo: 'asc' },
        include: { product: { select: { id: true, code: true, name: true, unit: true } } },
      },
    },
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }

  const [pickupLines, approvedReturnLines, pickups] = await Promise.all([
    prisma.pickupLine.findMany({
      where: {
        pickup: { purchaseId, status: { not: 'CANCELLED' } },
      },
      include: {
        pickup: { select: { id: true, pickupNumber: true, status: true, pickupDate: true, deliveredAt: true, warehouseId: true } },
      },
    }),
    prisma.purchaseReturnLine.findMany({
      where: { purchaseReturn: { purchaseId, status: 'APPROVED' } },
      select: { purchaseLineId: true, quantity: true, weightKg: true },
    }),
    prisma.pickup.findMany({
      where: { purchaseId },
      include: PICKUP_LIST_INCLUDE,
      orderBy: [{ pickupDate: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);

  const byPurchaseLine = new Map();
  for (const pl of pickupLines) {
    if (!byPurchaseLine.has(pl.purchaseLineId)) {
      byPurchaseLine.set(pl.purchaseLineId, {
        allocatedQty: new Decimal(0),
        allocatedKg: new Decimal(0),
        deliveredActualQty: new Decimal(0),
        deliveredActualKg: new Decimal(0),
        inFlightQty: new Decimal(0),
        inFlightKg: new Decimal(0),
      });
    }
    const acc = byPurchaseLine.get(pl.purchaseLineId);
    const ordQty = toDecimal(pl.orderedQuantity);
    const ordKg = toDecimal(pl.orderedWeightKg);
    acc.allocatedQty = acc.allocatedQty.plus(ordQty);
    acc.allocatedKg = acc.allocatedKg.plus(ordKg);
    if (pl.pickup.status === 'DELIVERED') {
      acc.deliveredActualQty = acc.deliveredActualQty.plus(toDecimal(pl.actualQuantity || 0));
      acc.deliveredActualKg = acc.deliveredActualKg.plus(toDecimal(pl.actualWeightKg || 0));
    } else {
      acc.inFlightQty = acc.inFlightQty.plus(ordQty);
      acc.inFlightKg = acc.inFlightKg.plus(ordKg);
    }
  }

  const returnedByLine = new Map();
  for (const rl of approvedReturnLines) {
    const prev = returnedByLine.get(rl.purchaseLineId) || new Decimal(0);
    returnedByLine.set(rl.purchaseLineId, prev.plus(toDecimal(rl.weightKg)));
  }

  const lines = purchase.lines.map((line) => {
    const stats = byPurchaseLine.get(line.id) || {
      allocatedQty: new Decimal(0),
      allocatedKg: new Decimal(0),
      deliveredActualQty: new Decimal(0),
      deliveredActualKg: new Decimal(0),
      inFlightQty: new Decimal(0),
      inFlightKg: new Decimal(0),
    };
    const purQty = toDecimal(line.quantity);
    const purKg = toDecimal(line.weightKg);
    const returnedKg = returnedByLine.get(line.id) || new Decimal(0);
    const remainingToPickQty = Decimal.max(0, purQty.minus(stats.allocatedQty));
    const remainingToPickKg = Decimal.max(0, purKg.minus(stats.allocatedKg));

    return {
      purchaseLineId: line.id,
      lineNo: line.lineNo,
      productId: line.productId,
      product: line.product,
      unit: line.unit,
      orderedQuantity: formatQty(purQty),
      orderedWeightKg: formatQty(purKg),
      allocatedQuantity: formatQty(stats.allocatedQty),
      allocatedWeightKg: formatQty(stats.allocatedKg),
      inFlightQuantity: formatQty(stats.inFlightQty),
      inFlightWeightKg: formatQty(stats.inFlightKg),
      deliveredActualQuantity: formatQty(stats.deliveredActualQty),
      deliveredActualWeightKg: formatQty(stats.deliveredActualKg),
      approvedReturnedWeightKg: formatQty(returnedKg),
      remainingToPickQuantity: formatQty(remainingToPickQty),
      remainingToPickWeightKg: formatQty(remainingToPickKg),
    };
  });

  return {
    purchaseId: purchase.id,
    voucherNumber: purchase.voucherNumber,
    status: purchase.status,
    vendor: purchase.vendor,
    lines,
    pickups: pickups.map((p) => serializePickup(p)),
  };
}

/**
 * Pickup history & summary endpoints (by person, vehicle, vendor, product).
 */
async function getPickupsSummary(query = {}, callerCtx = { canViewAll: true, userId: null }) {
  const conditions = [];
  const params = [];
  const addParam = (val) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (!callerCtx.canViewAll || query.scope === 'mine') {
    conditions.push(`created_by_id = ${addParam(callerCtx.userId)}::uuid`);
  }
  if (query.warehouseId) conditions.push(`warehouse_id = ${addParam(query.warehouseId)}::uuid`);
  if (query.from && parseCalendarDate(query.from)) {
    conditions.push(`pickup_date >= ${addParam(query.from)}::date`);
  }
  if (query.to && parseCalendarDate(query.to)) {
    conditions.push(`pickup_date <= ${addParam(query.to)}::date`);
  }
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const todayP = addParam(getTodayIstDateString());

  // Single SQL aggregate round-trip replacing 5 separate Prisma groupBy/count queries
  const sql = `
    WITH filtered AS (
      SELECT status, expected_delivery_date, variance_flag, pickup_person_name, vehicle_number, ordered_weight_kg, actual_weight_kg
      FROM pickups
      ${whereSql}
    )
    SELECT
      (SELECT json_build_object(
        'PENDING', COUNT(*) FILTER (WHERE status = 'PENDING')::int,
        'PICKED_UP', COUNT(*) FILTER (WHERE status = 'PICKED_UP')::int,
        'IN_TRANSIT', COUNT(*) FILTER (WHERE status = 'IN_TRANSIT')::int,
        'DELIVERED', COUNT(*) FILTER (WHERE status = 'DELIVERED')::int,
        'CANCELLED', COUNT(*) FILTER (WHERE status = 'CANCELLED')::int
      ) FROM filtered) AS "countsByStatus",
      (SELECT COUNT(*)::int FROM filtered WHERE status IN ('PENDING', 'PICKED_UP', 'IN_TRANSIT') AND expected_delivery_date < ${todayP}::date) AS "overdueCount",
      (SELECT COUNT(*)::int FROM filtered WHERE variance_flag = true) AS "varianceFlaggedCount",
      COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT pickup_person_name AS "pickupPersonName", COUNT(*)::int AS "pickupCount",
                 COALESCE(SUM(ordered_weight_kg), 0) AS "orderedWeightKg",
                 COALESCE(SUM(actual_weight_kg), 0) AS "actualWeightKg"
          FROM filtered
          GROUP BY pickup_person_name
          ORDER BY COUNT(*) DESC
          LIMIT 20
        ) t
      ), '[]'::json) AS "byPerson",
      COALESCE((
        SELECT json_agg(row_to_json(v)) FROM (
          SELECT vehicle_number AS "vehicleNumber", COUNT(*)::int AS "pickupCount",
                 COALESCE(SUM(ordered_weight_kg), 0) AS "orderedWeightKg",
                 COALESCE(SUM(actual_weight_kg), 0) AS "actualWeightKg"
          FROM filtered
          WHERE vehicle_number IS NOT NULL
          GROUP BY vehicle_number
          ORDER BY COUNT(*) DESC
          LIMIT 20
        ) v
      ), '[]'::json) AS "byVehicle"
  `;

  const res = await pool.query(sql, params);
  const row = res.rows[0] || {};
  return {
    countsByStatus: row.countsByStatus || { PENDING: 0, PICKED_UP: 0, IN_TRANSIT: 0, DELIVERED: 0, CANCELLED: 0 },
    overdueCount: row.overdueCount || 0,
    varianceFlaggedCount: row.varianceFlaggedCount || 0,
    byPerson: (row.byPerson || []).map((r) => ({
      ...r,
      orderedWeightKg: formatQty(r.orderedWeightKg || 0),
      actualWeightKg: formatQty(r.actualWeightKg || 0),
    })),
    byVehicle: (row.byVehicle || []).map((r) => ({
      ...r,
      orderedWeightKg: formatQty(r.orderedWeightKg || 0),
      actualWeightKg: formatQty(r.actualWeightKg || 0),
    })),
  };
}

async function getPickupHistory(dimension, query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const fromDate = query.from ? parseCalendarDate(query.from) : null;
  const toDate = query.to ? parseCalendarDate(query.to) : null;
  const where = {};
  if (fromDate || toDate) {
    where.pickupDate = {};
    if (fromDate) where.pickupDate.gte = fromDate;
    if (toDate) where.pickupDate.lte = toDate;
  }
  if (query.status) where.status = query.status;

  if (dimension === 'person') {
    if (query.pickupPerson && query.pickupPerson.trim()) {
      where.pickupPersonName = { contains: query.pickupPerson.trim(), mode: 'insensitive' };
    }
    const grouped = await prisma.pickup.groupBy({
      by: ['pickupPersonName', 'pickupPersonMobile'],
      where,
      _count: { id: true },
      _sum: { orderedWeightKg: true, actualWeightKg: true, varianceKg: true },
      orderBy: { _count: { id: 'desc' } },
    });
    const items = grouped.map((g) => ({
      pickupPersonName: g.pickupPersonName,
      pickupPersonMobile: g.pickupPersonMobile,
      pickupCount: g._count.id,
      orderedWeightKg: formatQty(g._sum.orderedWeightKg || 0),
      actualWeightKg: formatQty(g._sum.actualWeightKg || 0),
      varianceKg: formatQty(g._sum.varianceKg || 0),
    }));
    return { items: items.slice(skip, skip + pageSize), total: items.length, page, pageSize };
  }

  if (dimension === 'vehicle') {
    if (query.vehicleNumber && query.vehicleNumber.trim()) {
      where.vehicleNumber = { contains: query.vehicleNumber.trim(), mode: 'insensitive' };
    }
    const grouped = await prisma.pickup.groupBy({
      by: ['vehicleNumber', 'transporterId'],
      where: { ...where, vehicleNumber: where.vehicleNumber || { not: null } },
      _count: { id: true },
      _sum: { orderedWeightKg: true, actualWeightKg: true, varianceKg: true },
      orderBy: { _count: { id: 'desc' } },
    });
    const trnIds = [...new Set(grouped.map((g) => g.transporterId).filter(Boolean))];
    const trns = trnIds.length > 0
      ? await prisma.party.findMany({ where: { id: { in: trnIds } }, select: { id: true, code: true, name: true } })
      : [];
    const trnMap = new Map(trns.map((t) => [t.id, t]));
    const items = grouped.map((g) => ({
      vehicleNumber: g.vehicleNumber,
      transporterId: g.transporterId,
      transporter: g.transporterId ? (trnMap.get(g.transporterId) || null) : null,
      pickupCount: g._count.id,
      orderedWeightKg: formatQty(g._sum.orderedWeightKg || 0),
      actualWeightKg: formatQty(g._sum.actualWeightKg || 0),
      varianceKg: formatQty(g._sum.varianceKg || 0),
    }));
    return { items: items.slice(skip, skip + pageSize), total: items.length, page, pageSize };
  }

  if (dimension === 'vendor') {
    if (query.vendorId) where.vendorId = query.vendorId;
    const grouped = await prisma.pickup.groupBy({
      by: ['vendorId'],
      where,
      _count: { id: true },
      _sum: { orderedWeightKg: true, actualWeightKg: true, varianceKg: true },
      orderBy: { _count: { id: 'desc' } },
    });
    const vIds = grouped.map((g) => g.vendorId);
    const vendors = vIds.length > 0
      ? await prisma.party.findMany({ where: { id: { in: vIds } }, select: { id: true, code: true, name: true } })
      : [];
    const vMap = new Map(vendors.map((v) => [v.id, v]));
    const items = grouped.map((g) => ({
      vendorId: g.vendorId,
      vendor: vMap.get(g.vendorId) || null,
      pickupCount: g._count.id,
      orderedWeightKg: formatQty(g._sum.orderedWeightKg || 0),
      actualWeightKg: formatQty(g._sum.actualWeightKg || 0),
      varianceKg: formatQty(g._sum.varianceKg || 0),
    }));
    return { items: items.slice(skip, skip + pageSize), total: items.length, page, pageSize };
  }

  // product dimension
  const lineWhere = {};
  if (query.productId) lineWhere.productId = query.productId;
  if (Object.keys(where).length > 0) lineWhere.pickup = where;

  const grouped = await prisma.pickupLine.groupBy({
    by: ['productId'],
    where: lineWhere,
    _count: { id: true },
    _sum: { orderedWeightKg: true, actualWeightKg: true, varianceKg: true },
    orderBy: { _count: { id: 'desc' } },
  });
  const pIds = grouped.map((g) => g.productId);
  const prods = pIds.length > 0
    ? await prisma.product.findMany({ where: { id: { in: pIds } }, select: { id: true, code: true, name: true, unit: true } })
    : [];
  const pMap = new Map(prods.map((p) => [p.id, p]));
  const items = grouped.map((g) => ({
    productId: g.productId,
    product: pMap.get(g.productId) || null,
    lineCount: g._count.id,
    orderedWeightKg: formatQty(g._sum.orderedWeightKg || 0),
    actualWeightKg: formatQty(g._sum.actualWeightKg || 0),
    varianceKg: formatQty(g._sum.varianceKg || 0),
  }));
  return { items: items.slice(skip, skip + pageSize), total: items.length, page, pageSize };
}

module.exports = {
  serializePickup,
  createPickup,
  listPickups,
  getPickupById,
  updatePickup,
  transitionPickupStatus,
  deliverPickup,
  cancelPickup,
  cancelPickupInTx,
  correctDeliveredReceipt,
  uploadPickupAttachment,
  deletePickupAttachment,
  getPurchaseReceiptSummary,
  getPickupsSummary,
  getPickupHistory,
};
