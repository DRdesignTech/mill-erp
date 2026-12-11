import { convertToKg } from '@/utils/formatters';

/**
 * Compute stock on hand (in KG) per product + warehouse from:
 * - opening stock entries
 * - delivered pickups (adds actualWeightKg once)
 * - approved manual inward movements
 * - issued/paid/partially-paid invoices (reduces stock once)
 * - approved outward / dispatch movements
 * - stock transfers (reduces source, adds destination)
 * - stock adjustments (+/-)
 * - approved purchase returns (reduces stock)
 * - approved sales returns (adds stock)
 * - production batches (reduces raw material, adds finished goods + by-products)
 */
export function computeStockBalances({
  products = [],
  warehouses = [],
  openingStock = [],
  pickups = [],
  invoices = [],
  stockMovements = [],
  purchaseReturns = [],
  salesNotes = [],
  productionBatches = [],
  bagWeightKg = 50,
}) {
  const byProductWarehouse = {};
  const byProduct = {};
  const movementsList = [];

  const ensureEntry = (productId, warehouseId) => {
    const key = `${productId}__${warehouseId}`;
    if (!byProductWarehouse[key]) {
      byProductWarehouse[key] = { productId, warehouseId, qtyKg: 0 };
    }
    if (!byProduct[productId]) {
      byProduct[productId] = 0;
    }
    return key;
  };

  const applyDelta = (productId, warehouseId, deltaKg, meta) => {
    if (!productId || !warehouseId || !deltaKg) return;
    const key = ensureEntry(productId, warehouseId);
    byProductWarehouse[key].qtyKg = Math.round((byProductWarehouse[key].qtyKg + deltaKg) * 1000) / 1000;
    byProduct[productId] = Math.round((byProduct[productId] + deltaKg) * 1000) / 1000;
    if (meta) {
      movementsList.push({ ...meta, productId, warehouseId, deltaKg });
    }
  };

  const defaultWh = warehouses[0]?.id || 'wh-1';

  // 1. Opening stock
  openingStock.forEach((op) => {
    const kg = Number(op.qtyKg) || convertToKg(op.quantity, op.unit || 'KG', bagWeightKg);
    applyDelta(op.productId, op.warehouseId || defaultWh, kg, {
      id: `op-${op.id}`,
      date: op.date || '2026-04-01',
      type: 'Opening Stock',
      reference: 'OPENING',
      remarks: 'Opening balance',
    });
  });

  // 2. Delivered pickups (actualWeightKg increases stock once)
  pickups.forEach((pkp) => {
    if (pkp.status === 'Delivered') {
      const kg = Number(pkp.actualWeightKg) || convertToKg(pkp.quantity, pkp.unit || 'Quintal', bagWeightKg);
      applyDelta(pkp.productId, pkp.warehouseId || defaultWh, kg, {
        id: `pkp-${pkp.id}`,
        date: pkp.deliveredAt ? pkp.deliveredAt.slice(0, 10) : pkp.pickupDate,
        type: 'Purchase Inward',
        reference: pkp.pickupNumber,
        remarks: `Delivered from ${pkp.pickupLocation || 'market'}`,
      });
    }
  });

  // 3. Sales invoices (Issued / Partially Paid / Paid reduce stock once)
  invoices.forEach((inv) => {
    if (inv.status !== 'Draft' && inv.status !== 'Cancelled') {
      (inv.lines || []).forEach((line, idx) => {
        const kg = Number(line.weightKg) || convertToKg(line.quantity, line.unit || 'Quintal', bagWeightKg);
        applyDelta(line.productId, line.warehouseId || inv.warehouseId || defaultWh, -kg, {
          id: `inv-${inv.id}-${idx}`,
          date: inv.date,
          type: 'Sales Dispatch',
          reference: inv.invoiceNumber,
          remarks: `Dispatched to customer`,
        });
      });
    }
  });

  // 4. Explicit movements (Inward, Outward, Transfer, Adjustment)
  stockMovements.forEach((mv) => {
    const kg = Number(mv.qtyKg) || convertToKg(mv.quantity, mv.unit || 'KG', bagWeightKg);
    if (mv.movementType === 'Inward') {
      applyDelta(mv.productId, mv.warehouseId || defaultWh, kg, {
        id: mv.id,
        date: mv.date,
        type: 'Manual Inward',
        reference: mv.reference || mv.id,
        remarks: mv.remarks,
      });
    } else if (mv.movementType === 'Outward' || mv.movementType === 'Dispatch') {
      applyDelta(mv.productId, mv.warehouseId || defaultWh, -kg, {
        id: mv.id,
        date: mv.date,
        type: mv.movementType,
        reference: mv.reference || mv.id,
        remarks: mv.remarks,
      });
    } else if (mv.movementType === 'Transfer') {
      applyDelta(mv.productId, mv.fromWarehouseId || defaultWh, -kg, {
        id: `${mv.id}-out`,
        date: mv.date,
        type: 'Transfer Out',
        reference: mv.reference || mv.id,
        remarks: mv.remarks,
      });
      applyDelta(mv.productId, mv.toWarehouseId || defaultWh, kg, {
        id: `${mv.id}-in`,
        date: mv.date,
        type: 'Transfer In',
        reference: mv.reference || mv.id,
        remarks: mv.remarks,
      });
    } else if (mv.movementType === 'Adjustment') {
      const signedKg = mv.direction === 'Decrease' ? -Math.abs(kg) : Math.abs(kg);
      applyDelta(mv.productId, mv.warehouseId || defaultWh, signedKg, {
        id: mv.id,
        date: mv.date,
        type: 'Stock Adjustment',
        reference: mv.reference || mv.id,
        remarks: mv.reason || mv.remarks,
      });
    }
  });

  // 5. Purchase Returns (reduce stock)
  purchaseReturns.forEach((pr) => {
    if (pr.status === 'Approved') {
      const kg = Number(pr.qtyKg) || convertToKg(pr.quantity, pr.unit || 'Quintal', bagWeightKg);
      applyDelta(pr.productId, pr.warehouseId || defaultWh, -kg, {
        id: `pr-${pr.id}`,
        date: pr.date,
        type: 'Purchase Return',
        reference: pr.returnNumber,
        remarks: pr.reason,
      });
    }
  });

  // 6. Sales Returns (increase stock)
  salesNotes.forEach((note) => {
    if (note.noteType === 'Sales Return' && note.status !== 'Cancelled' && note.productId) {
      const kg = Number(note.qtyKg) || convertToKg(note.quantity, note.unit || 'Quintal', bagWeightKg);
      applyDelta(note.productId, note.warehouseId || defaultWh, kg, {
        id: `sr-${note.id}`,
        date: note.date,
        type: 'Sales Return',
        reference: note.noteNumber,
        remarks: note.reason,
      });
    }
  });

  // 7. Production Batches (Completed)
  productionBatches.forEach((batch) => {
    if (batch.status === 'Completed') {
      applyDelta(batch.rawProductId, batch.warehouseId || defaultWh, -(Number(batch.rawInputKg) || 0), {
        id: `prod-in-${batch.id}`,
        date: batch.date,
        type: 'Milling Issue',
        reference: batch.batchNumber,
        remarks: 'Issued for milling',
      });
      applyDelta(batch.finishedProductId, batch.warehouseId || defaultWh, Number(batch.finishedOutputKg) || 0, {
        id: `prod-out-${batch.id}`,
        date: batch.date,
        type: 'Milling Output',
        reference: batch.batchNumber,
        remarks: 'Finished goods produced',
      });
      (batch.byProducts || []).forEach((bp, idx) => {
        if (bp.productId && bp.qtyKg > 0) {
          applyDelta(bp.productId, batch.warehouseId || defaultWh, Number(bp.qtyKg) || 0, {
            id: `prod-bp-${batch.id}-${idx}`,
            date: batch.date,
            type: 'By-Product Output',
            reference: batch.batchNumber,
            remarks: bp.name,
          });
        }
      });
    }
  });

  // Ensure every product has an entry
  const productStocks = products.map((p) => {
    const qtyKg = byProduct[p.id] || 0;
    const minStockKg = Number(p.minStockKg) || 0;
    return {
      ...p,
      qtyKg,
      qtyQuintals: Math.round((qtyKg / 100) * 1000) / 1000,
      isLowStock: qtyKg <= minStockKg,
      stockValuePaise: Math.round((qtyKg / 100) * (Number(p.defaultRatePerQuintalPaise) || 0)),
    };
  });

  return {
    byProduct,
    byProductWarehouse,
    productStocks,
    movementsList: movementsList.sort((a, b) => String(b.date).localeCompare(String(a.date))),
  };
}
