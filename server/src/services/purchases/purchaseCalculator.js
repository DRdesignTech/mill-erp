const { UNIT_TO_KG_FACTOR, PURCHASE_CHARGE_TYPES } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');

function parseStrictDecimal(value, { allowZero = false, maxPlaces = 2 } = {}) {
  if (value === null || value === undefined || value === '') {
    return allowZero ? new Decimal(0) : null;
  }
  const str = typeof value === 'string' ? value.trim() : String(value);
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return null;
  }
  const d = new Decimal(str);
  if (!d.isFinite() || d.isNegative()) return null;
  if (!allowZero && d.isZero()) return null;
  if (d.decimalPlaces() > maxPlaces) return null;
  return d;
}

function formatQty(value) {
  return toDecimal(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
}

/**
 * Pure line weight calculation in KG (no DB access).
 */
function computeLineWeightKg({ quantity, unit, bagWeightKg = null }) {
  const normalizedUnit = String(unit || '').trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(UNIT_TO_KG_FACTOR, normalizedUnit)) {
    throw new AppError('VALIDATION_ERROR', `Invalid unit "${unit}". Must be KG, QUINTAL, TON, or BAG`, [
      { field: 'unit', message: 'Invalid unit' },
    ]);
  }

  const qty = parseStrictDecimal(quantity, { allowZero: false, maxPlaces: 3 });
  if (!qty) {
    throw new AppError('VALIDATION_ERROR', 'Quantity must be greater than zero with at most 3 decimal places', [
      { field: 'quantity', message: 'Must be > 0 (max 3 decimals)' },
    ]);
  }

  let bagWt = null;
  let weightKg;
  if (normalizedUnit === 'BAG') {
    bagWt = parseStrictDecimal(bagWeightKg, { allowZero: false, maxPlaces: 3 });
    if (!bagWt) {
      throw new AppError('VALIDATION_ERROR', 'bagWeightKg must be > 0 (max 3 decimals) when unit is BAG', [
        { field: 'bagWeightKg', message: 'bagWeightKg is required and must be > 0 for BAG unit' },
      ]);
    }
    weightKg = qty.times(bagWt).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  } else {
    const factor = UNIT_TO_KG_FACTOR[normalizedUnit];
    weightKg = qty.times(factor).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    if (bagWeightKg !== null && bagWeightKg !== undefined && bagWeightKg !== '') {
      bagWt = parseStrictDecimal(bagWeightKg, { allowZero: false, maxPlaces: 3 });
    }
  }

  if (!weightKg.gt(0)) {
    throw new AppError('VALIDATION_ERROR', 'Computed weightKg must be greater than zero', [
      { field: 'weightKg', message: 'Weight must be > 0' },
    ]);
  }

  return {
    unit: normalizedUnit,
    quantity: qty,
    bagWeightKg: bagWt,
    weightKg,
  };
}

/**
 * Pure purchase calculation engine (no DB access). Shared by M3 Purchases & M4 Excel Import.
 */
function calculatePurchase(input, options = {}) {
  const {
    commissionDirection = 'ADD',
    roundNetPayableToRupee = true,
  } = options;

  const rawLines = input?.lines;
  const rawCharges = input?.charges || [];

  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one purchase line is required', [
      { field: 'lines', message: 'At least one line is required' },
    ]);
  }

  const fieldErrors = [];
  const computedLines = [];
  let subtotal = new Decimal(0);
  let taxTotal = new Decimal(0);

  rawLines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const unit = String(line?.unit || '').trim().toUpperCase();

    if (!Object.prototype.hasOwnProperty.call(UNIT_TO_KG_FACTOR, unit)) {
      fieldErrors.push({ field: `lines.${idx}.unit`, message: 'Unit must be KG, QUINTAL, TON, or BAG' });
      return;
    }

    const qty = parseStrictDecimal(line?.quantity, { allowZero: false, maxPlaces: 3 });
    if (!qty) {
      fieldErrors.push({ field: `lines.${idx}.quantity`, message: 'Quantity must be > 0 with at most 3 decimal places' });
    }

    const rate = parseStrictDecimal(line?.rate, { allowZero: false, maxPlaces: 2 });
    if (!rate) {
      fieldErrors.push({ field: `lines.${idx}.rate`, message: 'Rate must be > 0 with at most 2 decimal places' });
    }

    const taxRate = parseStrictDecimal(line?.taxRate ?? '0', { allowZero: true, maxPlaces: 2 });
    if (!taxRate || taxRate.gt(100)) {
      fieldErrors.push({ field: `lines.${idx}.taxRate`, message: 'taxRate must be between 0 and 100 (max 2 decimals)' });
    }

    let bagWt = null;
    if (unit === 'BAG') {
      bagWt = parseStrictDecimal(line?.bagWeightKg, { allowZero: false, maxPlaces: 3 });
      if (!bagWt) {
        fieldErrors.push({ field: `lines.${idx}.bagWeightKg`, message: 'bagWeightKg must be > 0 (max 3 decimals) when unit is BAG' });
      }
    }

    if (fieldErrors.some((e) => e.field.startsWith(`lines.${idx}.`))) {
      return;
    }

    const weightInfo = computeLineWeightKg({ quantity: qty, unit, bagWeightKg: bagWt });
    const amount = qty.times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const taxAmount = amount.times(taxRate).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    subtotal = subtotal.plus(amount);
    taxTotal = taxTotal.plus(taxAmount);

    computedLines.push({
      lineNo,
      productId: line.productId,
      quantity: formatQty(qty),
      unit,
      bagWeightKg: weightInfo.bagWeightKg ? formatQty(weightInfo.bagWeightKg) : null,
      weightKg: formatQty(weightInfo.weightKg),
      rate: formatMoney(rate),
      amount: formatMoney(amount),
      taxRate: formatMoney(taxRate),
      taxAmount: formatMoney(taxAmount),
      remarks: line.remarks ? String(line.remarks).trim() : null,
      _expectedClientCheck: {
        weightKg: weightInfo.weightKg,
        amount,
        taxAmount,
      },
    });
  });

  const computedCharges = [];
  let chargesAdd = new Decimal(0);
  let chargesDeduct = new Decimal(0);

  rawCharges.forEach((chg, idx) => {
    const lineNo = idx + 1;
    const chargeType = String(chg?.chargeType || '').trim().toUpperCase();
    if (!PURCHASE_CHARGE_TYPES.includes(chargeType)) {
      fieldErrors.push({
        field: `charges.${idx}.chargeType`,
        message: `chargeType must be one of: ${PURCHASE_CHARGE_TYPES.join(', ')}`,
      });
      return;
    }

    const amt = parseStrictDecimal(chg?.amount, { allowZero: false, maxPlaces: 2 });
    if (!amt) {
      fieldErrors.push({
        field: `charges.${idx}.amount`,
        message: 'Charge amount must be > 0 with at most 2 decimal places',
      });
      return;
    }

    let direction = chg?.direction ? String(chg.direction).trim().toUpperCase() : null;
    if (!direction) {
      direction = chargeType === 'COMMISSION' ? String(commissionDirection || 'ADD').toUpperCase() : 'ADD';
    }
    if (direction !== 'ADD' && direction !== 'DEDUCT') {
      fieldErrors.push({
        field: `charges.${idx}.direction`,
        message: 'direction must be ADD or DEDUCT',
      });
      return;
    }

    if (direction === 'ADD') {
      chargesAdd = chargesAdd.plus(amt);
    } else {
      chargesDeduct = chargesDeduct.plus(amt);
    }

    computedCharges.push({
      lineNo,
      chargeType,
      amount: formatMoney(amt),
      direction,
      remarks: chg.remarks ? String(chg.remarks).trim() : null,
    });
  });

  if (fieldErrors.length > 0) {
    throw new AppError('VALIDATION_ERROR', 'Purchase line or charge validation failed', fieldErrors);
  }

  subtotal = subtotal.toDecimalPlaces(2);
  taxTotal = taxTotal.toDecimalPlaces(2);
  chargesAdd = chargesAdd.toDecimalPlaces(2);
  chargesDeduct = chargesDeduct.toDecimalPlaces(2);

  const rawNet = subtotal.plus(taxTotal).plus(chargesAdd).minus(chargesDeduct).toDecimalPlaces(2);
  if (rawNet.isNegative() || rawNet.isZero()) {
    throw new AppError('VALIDATION_ERROR', 'Net payable must be greater than zero after deductions', [
      { field: 'chargesDeduct', message: 'Deductions cannot make net payable zero or negative' },
    ]);
  }

  const netPayable = roundNetPayableToRupee
    ? rawNet.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(2)
    : rawNet;
  const roundOff = netPayable.minus(rawNet).toDecimalPlaces(2);

  const result = {
    lines: computedLines.map(({ _expectedClientCheck, ...rest }) => rest),
    charges: computedCharges,
    totals: {
      subtotal: formatMoney(subtotal),
      chargesAdd: formatMoney(chargesAdd),
      chargesDeduct: formatMoney(chargesDeduct),
      taxTotal: formatMoney(taxTotal),
      roundOff: roundOff.toFixed(2),
      netPayable: formatMoney(netPayable),
      rawNetPayable: formatMoney(rawNet),
    },
  };

  // Validate optional client-supplied totals and reject mismatches
  if (input?.clientTotals || rawLines.some((l) => l.amount !== undefined || l.taxAmount !== undefined || l.weightKg !== undefined)) {
    assertClientTotalsMatch(input, result, computedLines);
  }

  return result;
}

function assertClientTotalsMatch(input, computedResult, computedLines) {
  const diffs = [];
  const clientTotals = input?.clientTotals || {};
  const totalFields = ['subtotal', 'chargesAdd', 'chargesDeduct', 'taxTotal', 'roundOff', 'netPayable'];

  for (const field of totalFields) {
    if (clientTotals[field] === undefined || clientTotals[field] === null || clientTotals[field] === '') continue;
    const expected = toDecimal(computedResult.totals[field]);
    let received;
    try {
      received = toDecimal(clientTotals[field]);
    } catch {
      diffs.push({
        field: `clientTotals.${field}`,
        message: `Invalid decimal value "${clientTotals[field]}"`,
        expected: computedResult.totals[field],
        received: String(clientTotals[field]),
      });
      continue;
    }
    if (!expected.equals(received)) {
      diffs.push({
        field: `clientTotals.${field}`,
        message: `Mismatch on ${field}: expected ${expected.toFixed(2)}, got ${received.toFixed(2)}`,
        expected: expected.toFixed(2),
        received: received.toFixed(2),
        difference: received.minus(expected).toFixed(2),
      });
    }
  }

  (input?.lines || []).forEach((raw, idx) => {
    const comp = computedLines[idx];
    if (!comp) return;
    if (raw.weightKg !== undefined && raw.weightKg !== null && raw.weightKg !== '') {
      const rec = toDecimal(raw.weightKg);
      if (!comp._expectedClientCheck.weightKg.equals(rec)) {
        diffs.push({
          field: `lines.${idx}.weightKg`,
          message: `Mismatch on line ${idx + 1} weightKg: expected ${comp.weightKg}, got ${rec.toFixed(3)}`,
          expected: comp.weightKg,
          received: rec.toFixed(3),
        });
      }
    }
    if (raw.amount !== undefined && raw.amount !== null && raw.amount !== '') {
      const rec = toDecimal(raw.amount);
      if (!comp._expectedClientCheck.amount.equals(rec)) {
        diffs.push({
          field: `lines.${idx}.amount`,
          message: `Mismatch on line ${idx + 1} amount: expected ${comp.amount}, got ${rec.toFixed(2)}`,
          expected: comp.amount,
          received: rec.toFixed(2),
        });
      }
    }
    if (raw.taxAmount !== undefined && raw.taxAmount !== null && raw.taxAmount !== '') {
      const rec = toDecimal(raw.taxAmount);
      if (!comp._expectedClientCheck.taxAmount.equals(rec)) {
        diffs.push({
          field: `lines.${idx}.taxAmount`,
          message: `Mismatch on line ${idx + 1} taxAmount: expected ${comp.taxAmount}, got ${rec.toFixed(2)}`,
          expected: comp.taxAmount,
          received: rec.toFixed(2),
        });
      }
    }
  });

  if (diffs.length > 0) {
    throw new AppError(
      'CALCULATION_MISMATCH',
      'Client-submitted calculations do not match server recomputation',
      diffs,
      null,
      { differences: diffs }
    );
  }
}

/**
 * Pure calculation for purchase returns (no DB access).
 */
function calculatePurchaseReturn(lines, options = {}) {
  const { roundNetPayableToRupee = true, clientTotals = null } = options;

  if (!Array.isArray(lines) || lines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one purchase return line is required', [
      { field: 'lines', message: 'At least one line is required' },
    ]);
  }

  const fieldErrors = [];
  const computedLines = [];
  let subtotal = new Decimal(0);
  let taxTotal = new Decimal(0);

  lines.forEach((line, idx) => {
    const qty = parseStrictDecimal(line?.quantity, { allowZero: false, maxPlaces: 3 });
    if (!qty) {
      fieldErrors.push({ field: `lines.${idx}.quantity`, message: 'Quantity must be > 0 (max 3 decimals)' });
    }
    const rate = parseStrictDecimal(line?.rate, { allowZero: false, maxPlaces: 2 });
    if (!rate) {
      fieldErrors.push({ field: `lines.${idx}.rate`, message: 'Rate must be > 0 (max 2 decimals)' });
    }
    const taxRate = parseStrictDecimal(line?.taxRate ?? '0', { allowZero: true, maxPlaces: 2 });
    if (!taxRate || taxRate.gt(100)) {
      fieldErrors.push({ field: `lines.${idx}.taxRate`, message: 'taxRate must be between 0 and 100' });
    }

    if (fieldErrors.some((e) => e.field.startsWith(`lines.${idx}.`))) return;

    const weightInfo = computeLineWeightKg({
      quantity: qty,
      unit: line.unit,
      bagWeightKg: line.bagWeightKg,
    });
    const amount = qty.times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const taxAmount = amount.times(taxRate).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    subtotal = subtotal.plus(amount);
    taxTotal = taxTotal.plus(taxAmount);

    computedLines.push({
      lineNo: idx + 1,
      purchaseLineId: line.purchaseLineId,
      productId: line.productId,
      ...(line.warehouseId ? { warehouseId: line.warehouseId } : {}),
      quantity: formatQty(qty),
      unit: weightInfo.unit,
      bagWeightKg: weightInfo.bagWeightKg ? formatQty(weightInfo.bagWeightKg) : null,
      weightKg: formatQty(weightInfo.weightKg),
      rate: formatMoney(rate),
      amount: formatMoney(amount),
      taxRate: formatMoney(taxRate),
      taxAmount: formatMoney(taxAmount),
      remarks: line.remarks ? String(line.remarks).trim() : null,
    });
  });

  if (fieldErrors.length > 0) {
    throw new AppError('VALIDATION_ERROR', 'Purchase return line validation failed', fieldErrors);
  }

  subtotal = subtotal.toDecimalPlaces(2);
  taxTotal = taxTotal.toDecimalPlaces(2);
  const rawNet = subtotal.plus(taxTotal).toDecimalPlaces(2);
  const netAmount = roundNetPayableToRupee
    ? rawNet.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(2)
    : rawNet;
  const roundOff = netAmount.minus(rawNet).toDecimalPlaces(2);

  const result = {
    lines: computedLines,
    totals: {
      subtotal: formatMoney(subtotal),
      taxTotal: formatMoney(taxTotal),
      roundOff: roundOff.toFixed(2),
      netAmount: formatMoney(netAmount),
    },
  };

  if (clientTotals) {
    const diffs = [];
    for (const field of ['subtotal', 'taxTotal', 'roundOff', 'netAmount']) {
      if (clientTotals[field] === undefined || clientTotals[field] === null) continue;
      const expected = toDecimal(result.totals[field]);
      const received = toDecimal(clientTotals[field]);
      if (!expected.equals(received)) {
        diffs.push({
          field: `clientTotals.${field}`,
          message: `Mismatch on ${field}: expected ${expected.toFixed(2)}, got ${received.toFixed(2)}`,
          expected: expected.toFixed(2),
          received: received.toFixed(2),
        });
      }
    }
    if (diffs.length > 0) {
      throw new AppError('CALCULATION_MISMATCH', 'Client totals do not match server calculations', diffs, null, { differences: diffs });
    }
  }

  return result;
}

module.exports = {
  parseStrictDecimal,
  formatQty,
  computeLineWeightKg,
  calculatePurchase,
  calculatePurchaseReturn,
};
