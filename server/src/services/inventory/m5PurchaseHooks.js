const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal } = require('../../utils/money');
const { formatCalendarDate } = require('../../utils/dates');
const { formatQty } = require('../purchases/purchaseCalculator');
const { registerPostApprovalHook } = require('../approvals/approvalService');
const { registerPurchaseCancelledHook } = require('../purchases/purchaseService');
const {
  registerPurchaseReturnSubmitHook,
  registerPurchaseReturnCancelledHook,
} = require('../purchases/purchaseReturnService');
const stockService = require('./stockService');
const { cancelPickupInTx } = require('../pickups/pickupService');

/**
 * Computes received weightKg (from DELIVERED pickups) minus net un-reversed stock deductions
 * already posted by earlier approved PURCHASE_RETURN entries for one purchaseLineId.
 */
async function getReceivedNotYetReturnedKg(tx, purchaseLineId, excludeReturnId = null) {
  const deliveredLines = await tx.pickupLine.findMany({
    where: {
      purchaseLineId,
      pickup: { status: 'DELIVERED' },
    },
    select: { actualWeightKg: true },
  });

  const receivedKg = deliveredLines.reduce(
    (sum, l) => sum.plus(toDecimal(l.actualWeightKg || 0)),
    new Decimal(0)
  );
  if (receivedKg.lte(0)) {
    return new Decimal(0);
  }

  const priorReturnLines = await tx.purchaseReturnLine.findMany({
    where: {
      purchaseLineId,
      purchaseReturn: {
        status: 'APPROVED',
        ...(excludeReturnId ? { id: { not: excludeReturnId } } : {}),
      },
    },
    select: { id: true },
  });

  let alreadyReturnedFromStockKg = new Decimal(0);
  if (priorReturnLines.length > 0) {
    const movs = await tx.stockMovement.findMany({
      where: {
        sourceType: 'PURCHASE_RETURN',
        sourceLineId: { in: priorReturnLines.map((rl) => rl.id) },
        reversedBy: null,
      },
      select: { quantityKg: true },
    });
    alreadyReturnedFromStockKg = movs.reduce(
      (sum, m) => sum.plus(toDecimal(m.quantityKg).abs()),
      new Decimal(0)
    );
  }

  return Decimal.max(0, receivedKg.minus(alreadyReturnedFromStockKg));
}

// 1. Submit check: require warehouseId on return lines when inventory is enabled AND material was already received
registerPurchaseReturnSubmitHook(async (tx, purchaseReturn) => {
  const settings = await stockService.getInventorySettings(tx);
  if (settings.inventory.enabled === false) return;

  for (let i = 0; i < (purchaseReturn.lines || []).length; i += 1) {
    const line = purchaseReturn.lines[i];
    if (line.warehouseId) continue;

    const receivedAvailable = await getReceivedNotYetReturnedKg(tx, line.purchaseLineId, purchaseReturn.id);
    if (receivedAvailable.gt(0)) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Return line ${line.lineNo || i + 1}: warehouseId is required because ${formatQty(receivedAvailable)} KG of this item has already been received into a godown`,
        [{ field: `lines.${i}.warehouseId`, message: 'warehouseId is required when material has been received' }]
      );
    }
  }
});

// 2. Approval hook: deduct min(returnedKg, receivedKgNotYetReturned) from warehouse stock
registerPostApprovalHook('PURCHASE_RETURN', async (tx, { entityId, actorUserId }, context) => {
  const settings = await stockService.getInventorySettings(tx);
  if (settings.inventory.enabled === false) return;

  const ret = await tx.purchaseReturn.findUnique({
    where: { id: entityId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!ret) return;

  const lockPairs = ret.lines
    .filter((l) => Boolean(l.warehouseId))
    .map((l) => ({ warehouseId: l.warehouseId, productId: l.productId }));
  if (lockPairs.length > 0) {
    await stockService.lockStockBalancePairs(tx, lockPairs);
  }

  const returnDateStr = formatCalendarDate(ret.returnDate);

  for (const line of ret.lines) {
    const receivedAvailable = await getReceivedNotYetReturnedKg(tx, line.purchaseLineId, ret.id);
    if (receivedAvailable.lte(0)) {
      // Material was never delivered into stock yet, so zero stock movement needed
      continue;
    }

    if (!line.warehouseId) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Return line ${line.lineNo}: warehouseId is required to deduct received stock`
      );
    }

    const deductKg = Decimal.min(toDecimal(line.weightKg), receivedAvailable).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    if (deductKg.lte(0)) continue;

    // Proportional enteredQuantity if partial receipt vs full return
    let enteredQty = toDecimal(line.quantity);
    const lineWt = toDecimal(line.weightKg);
    if (deductKg.lt(lineWt) && lineWt.gt(0)) {
      enteredQty = enteredQty.times(deductKg).div(lineWt).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
      if (enteredQty.lte(0)) enteredQty = new Decimal('0.001');
    }

    await stockService.postMovement(
      tx,
      {
        postingKey: `PURCHASE_RETURN:${ret.id}:STOCK:${line.id}`,
        movementDate: returnDateStr,
        warehouseId: line.warehouseId,
        productId: line.productId,
        movementType: 'PURCHASE_RETURN',
        enteredQuantity: formatQty(enteredQty),
        enteredUnit: line.unit,
        bagWeightKg: line.bagWeightKg ? String(line.bagWeightKg) : null,
        explicitQuantityKg: formatQty(deductKg.negated()),
        sourceType: 'PURCHASE_RETURN',
        sourceId: ret.id,
        sourceLineId: line.id,
        sourceNumber: ret.voucherNumber,
        reason: `Purchase Return ${ret.voucherNumber}`,
        createdById: actorUserId,
      },
      { ip: context.ip || null, requestId: context.requestId || null }
    );
  }
});

// 3. Purchase return cancellation hook: reverse outward PURCHASE_RETURN stock movements back into godown
registerPurchaseReturnCancelledHook(async (tx, purchaseReturn, { actorUserId, reason, reversalDate, ip, requestId }) => {
  const movements = await tx.stockMovement.findMany({
    where: {
      sourceType: 'PURCHASE_RETURN',
      sourceId: purchaseReturn.id,
      reversedBy: null,
    },
    orderBy: { createdAt: 'asc' },
  });
  if (movements.length === 0) return;

  await stockService.lockStockBalancePairs(
    tx,
    movements.map((m) => ({ warehouseId: m.warehouseId, productId: m.productId }))
  );

  for (const mov of movements) {
    await stockService.reverseMovement(
      tx,
      {
        movementId: mov.id,
        postingKey: `PURCHASE_RETURN:${purchaseReturn.id}:CANCEL_REV:${mov.id}`,
        reversalDate: reversalDate || formatCalendarDate(purchaseReturn.returnDate),
        sourceType: 'REVERSAL',
        sourceId: purchaseReturn.id,
        sourceLineId: mov.sourceLineId,
        sourceNumber: purchaseReturn.voucherNumber,
        reason: `Purchase return ${purchaseReturn.voucherNumber} cancelled: ${reason}`,
        createdById: actorUserId,
      },
      { ip, requestId }
    );
  }
});

// 4. Approved purchase cancellation hook: cancel open pickups & reverse delivered pickup receipts
registerPurchaseCancelledHook(async (tx, purchase, { actorUserId, reason, ip, requestId }) => {
  const pickups = await tx.pickup.findMany({
    where: { purchaseId: purchase.id },
    orderBy: { createdAt: 'asc' },
  });

  for (const pickup of pickups) {
    if (['PENDING', 'PICKED_UP', 'IN_TRANSIT'].includes(pickup.status)) {
      await cancelPickupInTx(tx, pickup, {
        reason: `Purchase cancelled: ${reason}`,
        actorUserId,
        ip,
        requestId,
      });
    }
  }

  const deliveredPickupIds = pickups.filter((p) => p.status === 'DELIVERED').map((p) => p.id);
  if (deliveredPickupIds.length === 0) return;

  const receiptMovements = await tx.stockMovement.findMany({
    where: {
      sourceType: 'PICKUP',
      sourceId: { in: deliveredPickupIds },
      movementType: 'PICKUP_RECEIPT',
      reversedBy: null,
    },
    orderBy: { createdAt: 'asc' },
  });
  if (receiptMovements.length === 0) return;

  await stockService.lockStockBalancePairs(
    tx,
    receiptMovements.map((m) => ({ warehouseId: m.warehouseId, productId: m.productId }))
  );

  const cancelDateStr = formatCalendarDate(purchase.purchaseDate);
  for (const mov of receiptMovements) {
    await stockService.reverseMovement(
      tx,
      {
        movementId: mov.id,
        postingKey: `PURCHASE:${purchase.id}:CANCEL_REV:${mov.id}`,
        reversalDate: cancelDateStr,
        sourceType: 'PURCHASE_CANCEL',
        sourceId: purchase.id,
        sourceLineId: mov.sourceLineId,
        sourceNumber: purchase.voucherNumber,
        reason: `Purchase ${purchase.voucherNumber} cancelled: ${reason}`,
        createdById: actorUserId,
      },
      { ip, requestId, insufficientErrorCode: 'INSUFFICIENT_STOCK_TO_REVERSE' }
    );
  }
});

module.exports = {
  getReceivedNotYetReturnedKg,
};
