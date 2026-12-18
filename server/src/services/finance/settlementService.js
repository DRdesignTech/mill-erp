const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { applyPaymentToPurchase } = require('../purchases/purchaseService');

/**
 * Source & Target registries map each document type to:
 *  - lockAndLoad(tx, id): acquires row-level FOR UPDATE lock & returns metadata
 *  - refresh(tx, id): recalculates & persists cached settled amounts + paymentStatus
 */
const SOURCE_HANDLERS = {
  RECEIPT: {
    lockAndLoad: async (tx, id) => {
      const rows = await tx.$queryRaw`
        SELECT "id", "receipt_number", "customer_id", "received_amount", "status"
        FROM "receipts"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `;
      if (!rows || rows.length === 0) {
        throw new AppError('NOT_FOUND', 'Receipt not found');
      }
      const r = rows[0];
      return {
        id: r.id,
        number: r.receipt_number,
        partyId: r.customer_id,
        totalAmount: toDecimal(r.received_amount),
        status: r.status,
      };
    },
    refresh: async (tx, id) => {
      const r = await tx.receipt.findUnique({ where: { id }, select: { id: true, receivedAmount: true } });
      if (!r) return null;
      const agg = await tx.settlement.aggregate({
        where: { sourceType: 'RECEIPT', sourceId: id, status: 'ACTIVE' },
        _sum: { amount: true },
      });
      const allocated = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
      const total = toDecimal(r.receivedAmount).toDecimalPlaces(2);
      const unallocated = Decimal.max(0, total.minus(allocated)).toDecimalPlaces(2);

      return tx.receipt.update({
        where: { id },
        data: {
          allocatedAmount: formatMoney(allocated),
          unallocatedAmount: formatMoney(unallocated),
        },
      });
    },
  },
};

const TARGET_HANDLERS = {
  SALES_INVOICE: {
    lockAndLoad: async (tx, id) => {
      const rows = await tx.$queryRaw`
        SELECT "id", "invoice_number", "customer_id", "grand_total", "status"
        FROM "sales_invoices"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `;
      if (!rows || rows.length === 0) {
        throw new AppError('NOT_FOUND', 'Sales invoice not found');
      }
      const inv = rows[0];
      return {
        id: inv.id,
        number: inv.invoice_number,
        partyId: inv.customer_id,
        totalAmount: toDecimal(inv.grand_total),
        status: inv.status,
      };
    },
    refresh: async (tx, id) => {
      const inv = await tx.salesInvoice.findUnique({
        where: { id },
        select: { id: true, grandTotal: true, status: true },
      });
      if (!inv) return null;
      const agg = await tx.settlement.aggregate({
        where: { targetType: 'SALES_INVOICE', targetId: id, status: 'ACTIVE' },
        _sum: { amount: true },
      });
      const received = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
      const grand = toDecimal(inv.grandTotal).toDecimalPlaces(2);
      const balance = Decimal.max(0, grand.minus(received)).toDecimalPlaces(2);
      const paymentStatus = received.isZero()
        ? 'UNPAID'
        : balance.isZero()
          ? 'PAID'
          : 'PARTIAL';

      return tx.salesInvoice.update({
        where: { id },
        data: {
          receivedAmount: formatMoney(received),
          balanceAmount: formatMoney(balance),
          paymentStatus,
        },
      });
    },
  },

  PURCHASE: {
    lockAndLoad: async (tx, id) => {
      const rows = await tx.$queryRaw`
        SELECT "id", "voucher_number", "vendor_id", "net_payable", "paid_amount", "status"
        FROM "purchases"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `;
      if (!rows || rows.length === 0) {
        throw new AppError('NOT_FOUND', 'Purchase voucher not found');
      }
      const p = rows[0];
      const returnAgg = await tx.purchaseReturn.aggregate({
        where: { purchaseId: id, status: 'APPROVED' },
        _sum: { netAmount: true },
      });
      const returnedAmt = toDecimal(returnAgg._sum.netAmount || 0);
      const effectiveTotal = Decimal.max(0, toDecimal(p.net_payable).minus(returnedAmt)).toDecimalPlaces(2);
      return {
        id: p.id,
        number: p.voucher_number,
        partyId: p.vendor_id,
        totalAmount: effectiveTotal,
        paidAmount: toDecimal(p.paid_amount || 0),
        status: p.status,
      };
    },
    refresh: async (tx, id) => {
      const p = await tx.purchase.findUnique({
        where: { id },
        select: { id: true, paidAmount: true },
      });
      if (!p) return null;
      const agg = await tx.settlement.aggregate({
        where: { targetType: 'PURCHASE', targetId: id, status: 'ACTIVE' },
        _sum: { amount: true },
      });
      const targetPaid = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
      const currentPaid = toDecimal(p.paidAmount || 0).toDecimalPlaces(2);
      const delta = targetPaid.minus(currentPaid).toDecimalPlaces(2);
      if (delta.isZero()) return p;
      return applyPaymentToPurchase(tx, { purchaseId: id, amountDelta: formatMoney(delta) });
    },
  },
};

function registerSourceHandler(sourceType, handler) {
  SOURCE_HANDLERS[sourceType] = handler;
}

function registerTargetHandler(targetType, handler) {
  TARGET_HANDLERS[targetType] = handler;
}

function getSourceHandler(sourceType) {
  const h = SOURCE_HANDLERS[sourceType];
  if (!h) {
    throw new AppError('VALIDATION_ERROR', `Unsupported settlement sourceType "${sourceType}"`);
  }
  return h;
}

function getTargetHandler(targetType) {
  const h = TARGET_HANDLERS[targetType];
  if (!h) {
    throw new AppError('VALIDATION_ERROR', `Unsupported settlement targetType "${targetType}"`);
  }
  return h;
}

async function lockSourceAndTargetOrdered(tx, { sourceType, sourceId, targetType, targetId }) {
  const srcKey = `S:${sourceType}:${sourceId}`;
  const tgtKey = `T:${targetType}:${targetId}`;
  const srcHandler = getSourceHandler(sourceType);
  const tgtHandler = getTargetHandler(targetType);

  let sourceDoc;
  let targetDoc;
  if (srcKey.localeCompare(tgtKey) <= 0) {
    sourceDoc = await srcHandler.lockAndLoad(tx, sourceId);
    targetDoc = await tgtHandler.lockAndLoad(tx, targetId);
  } else {
    targetDoc = await tgtHandler.lockAndLoad(tx, targetId);
    sourceDoc = await srcHandler.lockAndLoad(tx, sourceId);
  }
  return { sourceDoc, targetDoc, srcHandler, tgtHandler };
}

async function getUnallocated(tx, sourceType, sourceId) {
  const handler = getSourceHandler(sourceType);
  const doc = await handler.lockAndLoad(tx, sourceId);
  const agg = await tx.settlement.aggregate({
    where: { sourceType, sourceId, status: 'ACTIVE' },
    _sum: { amount: true },
  });
  const allocated = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
  return {
    totalAmount: doc.totalAmount,
    allocatedAmount: allocated,
    unallocatedAmount: Decimal.max(0, doc.totalAmount.minus(allocated)).toDecimalPlaces(2),
    doc,
  };
}

async function getBalance(tx, targetType, targetId) {
  const handler = getTargetHandler(targetType);
  const doc = await handler.lockAndLoad(tx, targetId);
  const agg = await tx.settlement.aggregate({
    where: { targetType, targetId, status: 'ACTIVE' },
    _sum: { amount: true },
  });
  const settled = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
  return {
    totalAmount: doc.totalAmount,
    settledAmount: settled,
    balanceAmount: Decimal.max(0, doc.totalAmount.minus(settled)).toDecimalPlaces(2),
    doc,
  };
}

/**
 * Allocates `amount` from an APPROVED source (e.g. RECEIPT) to an APPROVED target (e.g. SALES_INVOICE)
 * inside caller transaction using deterministic row-level FOR UPDATE locks.
 */
async function allocate(
  tx,
  { sourceType, sourceId, targetType, targetId, amount, actorUserId = null }
) {
  const amtD = toDecimal(amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (!amtD.gt(0)) {
    throw new AppError('VALIDATION_ERROR', 'Allocation amount must be greater than zero', [
      { field: 'amount', message: 'Amount must be > 0' },
    ]);
  }

  const { sourceDoc, targetDoc, srcHandler, tgtHandler } = await lockSourceAndTargetOrdered(tx, {
    sourceType,
    sourceId,
    targetType,
    targetId,
  });

  if (sourceDoc.status !== 'APPROVED') {
    throw new AppError('INVALID_STATE_TRANSITION', `${sourceType} must be APPROVED to allocate`);
  }
  if (targetDoc.status !== 'APPROVED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot allocate against ${targetType} in status ${targetDoc.status}`);
  }
  if (sourceDoc.partyId !== targetDoc.partyId) {
    throw new AppError('PARTY_MISMATCH', 'Source and target documents belong to different parties');
  }

  const [srcAgg, tgtAgg] = await Promise.all([
    tx.settlement.aggregate({
      where: { sourceType, sourceId, status: 'ACTIVE' },
      _sum: { amount: true },
    }),
    tx.settlement.aggregate({
      where: { targetType, targetId, status: 'ACTIVE' },
      _sum: { amount: true },
    }),
  ]);

  const unallocated = sourceDoc.totalAmount.minus(toDecimal(srcAgg._sum.amount || 0)).toDecimalPlaces(2);
  if (amtD.gt(unallocated)) {
    throw new AppError(
      'ALLOCATION_EXCEEDS_BALANCE',
      `Allocation ₹${formatMoney(amtD)} exceeds ${sourceType} unallocated balance ₹${formatMoney(unallocated)}`
    );
  }

  const targetBalance = targetDoc.totalAmount.minus(toDecimal(tgtAgg._sum.amount || 0)).toDecimalPlaces(2);
  if (amtD.gt(targetBalance)) {
    throw new AppError(
      'ALLOCATION_EXCEEDS_BALANCE',
      `Allocation ₹${formatMoney(amtD)} exceeds ${targetType} remaining balance ₹${formatMoney(targetBalance)}`
    );
  }

  const settlement = await tx.settlement.create({
    data: {
      sourceType,
      sourceId,
      targetType,
      targetId,
      partyId: targetDoc.partyId,
      amount: formatMoney(amtD),
      status: 'ACTIVE',
      createdById: actorUserId,
    },
  });

  await srcHandler.refresh(tx, sourceId);
  await tgtHandler.refresh(tx, targetId);

  return settlement;
}

async function reverseAllocation(tx, settlementId, { reason, actorUserId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Deallocation/reversal reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required (min 3 characters)' },
    ]);
  }

  const existing = await tx.settlement.findUnique({ where: { id: settlementId } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Settlement allocation not found');
  }
  if (existing.status === 'REVERSED') {
    throw new AppError('ALREADY_REVERSED', 'Settlement allocation has already been reversed');
  }

  const { srcHandler, tgtHandler } = await lockSourceAndTargetOrdered(tx, {
    sourceType: existing.sourceType,
    sourceId: existing.sourceId,
    targetType: existing.targetType,
    targetId: existing.targetId,
  });

  const updated = await tx.settlement.update({
    where: { id: settlementId },
    data: {
      status: 'REVERSED',
      reversedAt: new Date(),
      reversedById: actorUserId,
      reverseReason: trimmedReason,
    },
  });

  await srcHandler.refresh(tx, existing.sourceId);
  await tgtHandler.refresh(tx, existing.targetId);

  return updated;
}

async function reverseAllForSource(tx, sourceType, sourceId, { reason, actorUserId = null }) {
  const actives = await tx.settlement.findMany({
    where: { sourceType, sourceId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
  });

  const reversed = [];
  for (const s of actives) {
    reversed.push(await reverseAllocation(tx, s.id, { reason, actorUserId }));
  }
  return reversed;
}

module.exports = {
  allocate,
  reverseAllocation,
  reverseAllForSource,
  getUnallocated,
  getBalance,
  registerSourceHandler,
  registerTargetHandler,
};
