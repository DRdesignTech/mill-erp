const { UNIT_TO_KG_FACTOR } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, roundHalfUp, formatMoney } = require('../../utils/money');
const { GST_STATES } = require('../../utils/gstStates');
const { formatQty, parseStrictDecimal } = require('../purchases/purchaseCalculator');

const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Validates Indian 15-character GSTIN format, state code, and Mod-36 checksum.
 * Per M6 spec: invalid format/state is an error; failed checksum is a warning.
 */
function validateGstin(rawGstin) {
  if (rawGstin === null || rawGstin === undefined || String(rawGstin).trim() === '') {
    return { valid: true, stateCode: null, warnings: [] };
  }

  const gstin = String(rawGstin).trim().toUpperCase();
  if (!GSTIN_REGEX.test(gstin)) {
    return {
      valid: false,
      error: 'GSTIN must be a valid 15-character alphanumeric identifier',
      stateCode: null,
      warnings: [],
    };
  }

  const stateCode = gstin.slice(0, 2);
  if (!GST_STATES[stateCode]) {
    return {
      valid: false,
      error: `GSTIN state code "${stateCode}" is invalid`,
      stateCode: null,
      warnings: [],
    };
  }

  let factor = 2;
  let sum = 0;
  for (let i = 13; i >= 0; i -= 1) {
    const codePoint = GSTIN_CHARSET.indexOf(gstin[i]);
    if (codePoint < 0) {
      return { valid: false, error: 'GSTIN contains invalid characters', stateCode, warnings: [] };
    }
    const digit = codePoint * factor;
    factor = factor === 2 ? 1 : 2;
    const quotient = Math.floor(digit / 36);
    const remainder = digit % 36;
    sum += quotient + remainder;
  }

  const checkIndex = (36 - (sum % 36)) % 36;
  const expectedCheckChar = GSTIN_CHARSET[checkIndex];
  const warnings = [];
  if (gstin[14] !== expectedCheckChar) {
    warnings.push({
      code: 'GSTIN_CHECKSUM_WARNING',
      field: 'customerGstin',
      message: `GSTIN check character "${gstin[14]}" does not match expected "${expectedCheckChar}"`,
    });
  }

  return {
    valid: true,
    gstin,
    stateCode,
    checksumValid: gstin[14] === expectedCheckChar,
    warnings,
  };
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n) {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitsToWords(n) {
  if (n === 0) return '';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts = [];
  if (h > 0) parts.push(`${ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

function integerToIndianWords(numBigInt) {
  if (numBigInt === 0n) return 'Zero';

  let remaining = numBigInt;
  const parts = [];

  const croreUnit = 10000000n;
  if (remaining >= croreUnit) {
    const crores = remaining / croreUnit;
    remaining %= croreUnit;
    // Handle amounts >= 100 Crore recursively in Indian system
    const croreWords = crores >= 100n
      ? integerToIndianWords(crores)
      : twoDigitsToWords(Number(crores));
    parts.push(`${croreWords} Crore`);
  }

  const lakhUnit = 100000n;
  if (remaining >= lakhUnit) {
    const lakhs = Number(remaining / lakhUnit);
    remaining %= lakhUnit;
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  }

  const thousandUnit = 1000n;
  if (remaining >= thousandUnit) {
    const thousands = Number(remaining / thousandUnit);
    remaining %= thousandUnit;
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  }

  if (remaining > 0n) {
    parts.push(threeDigitsToWords(Number(remaining)));
  }

  return parts.join(' ').trim();
}

/**
 * Formats an amount (string | number | Decimal) in Indian Rupee words (Crore/Lakh + Paise).
 */
function amountInWordsIndia(value) {
  const d = roundHalfUp(value || 0).abs();
  const formatted = d.toFixed(2);
  const [rupeeStr, paiseStr] = formatted.split('.');
  const rupees = BigInt(rupeeStr);
  const paise = Number.parseInt(paiseStr, 10);

  const rupeeWords = integerToIndianWords(rupees);
  if (paise > 0) {
    return `Rupees ${rupeeWords} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `Rupees ${rupeeWords} Only`;
}

function inferStateCodeFromAddress(address) {
  if (!address) return null;
  const lower = String(address).toLowerCase();
  for (const [code, info] of Object.entries(GST_STATES)) {
    if (lower.includes(info.name)) {
      return code;
    }
  }
  return null;
}

function determinePlaceOfSupplyState({
  explicitPlaceOfSupplyState = null,
  customerGstin = null,
  customerStateCode = null,
  customerState = null,
  shippingAddress = null,
  companyStateCode = '27',
}) {
  if (explicitPlaceOfSupplyState) {
    const padded = String(explicitPlaceOfSupplyState).trim().padStart(2, '0');
    if (GST_STATES[padded]) return padded;
  }
  if (customerGstin && String(customerGstin).trim().length >= 2) {
    const code = String(customerGstin).trim().toUpperCase().slice(0, 2);
    if (GST_STATES[code]) return code;
  }
  if (customerStateCode) {
    const padded = String(customerStateCode).trim().padStart(2, '0');
    if (GST_STATES[padded]) return padded;
  }
  if (customerState) {
    const norm = String(customerState).trim().toLowerCase();
    for (const [code, info] of Object.entries(GST_STATES)) {
      if (info.name === norm || info.abbr === norm) return code;
    }
  }
  const fromShipping = inferStateCodeFromAddress(shippingAddress);
  if (fromShipping) return fromShipping;

  return String(companyStateCode || '27').trim().padStart(2, '0');
}

function computeWeightKg({ quantity, unit, bagWeightKg }) {
  const qty = parseStrictDecimal(quantity, { allowZero: false, maxPlaces: 3 });
  if (!qty) {
    throw new AppError('VALIDATION_ERROR', 'Line quantity must be a positive decimal (up to 3 decimals)');
  }
  const normUnit = String(unit || 'KG').toUpperCase();
  if (!(normUnit in UNIT_TO_KG_FACTOR)) {
    throw new AppError('VALIDATION_ERROR', `Unsupported unit "${unit}". Allowed: KG, QUINTAL, TON, BAG`);
  }

  let resolvedBagWeight = null;
  let weightKg;
  if (normUnit === 'BAG') {
    resolvedBagWeight = parseStrictDecimal(bagWeightKg, { allowZero: false, maxPlaces: 3 });
    if (!resolvedBagWeight) {
      throw new AppError('VALIDATION_ERROR', 'bagWeightKg (> 0) is required when unit is BAG');
    }
    weightKg = qty.times(resolvedBagWeight).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  } else {
    weightKg = qty.times(UNIT_TO_KG_FACTOR[normUnit]).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  }

  return { quantity: qty, unit: normUnit, bagWeightKg: resolvedBagWeight, weightKg };
}

/**
 * Pure GST invoice / credit-debit note / sales return calculator.
 * No DB access. Throws AppError('CALCULATION_MISMATCH') if clientTotals disagrees.
 */
function calculateSalesDocument(input = {}, options = {}) {
  const gstScheme = String(options.gstScheme || 'REGULAR').toUpperCase();
  const companyStateCode = String(options.companyStateCode || '27').trim().padStart(2, '0');
  const chargesTaxable = Boolean(options.chargesTaxable);
  const roundGrandTotalToRupee = options.roundGrandTotalToRupee !== false;

  const isBillOfSupply = gstScheme === 'COMPOSITION' || gstScheme === 'UNREGISTERED';
  const documentTitle = isBillOfSupply ? 'BILL_OF_SUPPLY' : 'TAX_INVOICE';

  const gstinCheck = validateGstin(input.customerGstin);
  if (!gstinCheck.valid) {
    throw new AppError('VALIDATION_ERROR', gstinCheck.error, [
      { field: 'customerGstin', message: gstinCheck.error },
    ]);
  }

  const placeOfSupplyState = determinePlaceOfSupplyState({
    explicitPlaceOfSupplyState: input.placeOfSupplyState,
    customerGstin: gstinCheck.gstin || input.customerGstin,
    customerStateCode: input.customerStateCode,
    customerState: input.customerState,
    shippingAddress: input.shippingAddress,
    companyStateCode,
  });

  const supplyType = placeOfSupplyState === companyStateCode ? 'INTRA' : 'INTER';

  const rawLines = Array.isArray(input.lines) ? input.lines : [];
  if (rawLines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one line item is required', [
      { field: 'lines', message: 'At least one line item is required' },
    ]);
  }

  let subtotalD = new Decimal(0);
  let discountTotalD = new Decimal(0);
  let taxableTotalD = new Decimal(0);
  let cgstTotalD = new Decimal(0);
  let sgstTotalD = new Decimal(0);
  let igstTotalD = new Decimal(0);
  let totalWeightKgD = new Decimal(0);
  let maxGstRate = new Decimal(0);

  const computedLines = rawLines.map((raw, idx) => {
    const wt = computeWeightKg({
      quantity: raw.quantity,
      unit: raw.unit || 'QUINTAL',
      bagWeightKg: raw.bagWeightKg,
    });

    const rateD = parseStrictDecimal(raw.rate, { allowZero: true, maxPlaces: 2 });
    if (!rateD) {
      throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: valid non-negative rate is required`, [
        { field: `lines.${idx}.rate`, message: 'Valid rate is required' },
      ]);
    }

    const lineGrossD = roundHalfUp(wt.quantity.times(rateD));

    let discountPercentD = new Decimal(0);
    let discountAmountD = new Decimal(0);

    if (raw.discountAmount !== undefined && raw.discountAmount !== null && raw.discountAmount !== '') {
      const parsedDisc = parseStrictDecimal(raw.discountAmount, { allowZero: true, maxPlaces: 2 });
      if (!parsedDisc) {
        throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: invalid discountAmount`, [
          { field: `lines.${idx}.discountAmount`, message: 'Must be a valid non-negative decimal' },
        ]);
      }
      discountAmountD = roundHalfUp(parsedDisc);
      if (lineGrossD.gt(0)) {
        discountPercentD = discountAmountD.div(lineGrossD).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      }
    } else if (raw.discountPercent !== undefined && raw.discountPercent !== null && raw.discountPercent !== '') {
      const parsedPct = parseStrictDecimal(raw.discountPercent, { allowZero: true, maxPlaces: 2 });
      if (!parsedPct || parsedPct.gt(100)) {
        throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: discountPercent must be between 0 and 100`, [
          { field: `lines.${idx}.discountPercent`, message: 'Must be between 0 and 100' },
        ]);
      }
      discountPercentD = parsedPct;
      discountAmountD = roundHalfUp(lineGrossD.times(discountPercentD).div(100));
    }

    if (discountAmountD.gt(lineGrossD)) {
      throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: discount cannot exceed line value (${formatMoney(lineGrossD)})`, [
        { field: `lines.${idx}.discountAmount`, message: 'Discount cannot exceed line amount' },
      ]);
    }

    const taxableAmountD = lineGrossD.minus(discountAmountD).toDecimalPlaces(2);

    let gstRateD = new Decimal(0);
    if (!isBillOfSupply) {
      const parsedGst = parseStrictDecimal(raw.gstRate ?? 0, { allowZero: true, maxPlaces: 2 });
      if (!parsedGst || parsedGst.gt(100)) {
        throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: gstRate must be between 0 and 100`, [
          { field: `lines.${idx}.gstRate`, message: 'Invalid gstRate' },
        ]);
      }
      gstRateD = parsedGst;
    }

    if (gstRateD.gt(maxGstRate)) maxGstRate = gstRateD;

    let cgstAmountD = new Decimal(0);
    let sgstAmountD = new Decimal(0);
    let igstAmountD = new Decimal(0);

    if (gstRateD.gt(0) && taxableAmountD.gt(0)) {
      if (supplyType === 'INTRA') {
        const halfRate = gstRateD.div(2);
        cgstAmountD = roundHalfUp(taxableAmountD.times(halfRate).div(100));
        sgstAmountD = roundHalfUp(taxableAmountD.times(halfRate).div(100));
      } else {
        igstAmountD = roundHalfUp(taxableAmountD.times(gstRateD).div(100));
      }
    }

    const lineTotalD = taxableAmountD.plus(cgstAmountD).plus(sgstAmountD).plus(igstAmountD).toDecimalPlaces(2);

    subtotalD = subtotalD.plus(lineGrossD);
    discountTotalD = discountTotalD.plus(discountAmountD);
    taxableTotalD = taxableTotalD.plus(taxableAmountD);
    cgstTotalD = cgstTotalD.plus(cgstAmountD);
    sgstTotalD = sgstTotalD.plus(sgstAmountD);
    igstTotalD = igstTotalD.plus(igstAmountD);
    totalWeightKgD = totalWeightKgD.plus(wt.weightKg);

    return {
      lineNo: idx + 1,
      productId: raw.productId,
      productName: raw.productName || null,
      hsnCode: raw.hsnCode || null,
      warehouseId: raw.warehouseId || null,
      quantity: formatQty(wt.quantity),
      unit: wt.unit,
      bagWeightKg: wt.bagWeightKg ? formatQty(wt.bagWeightKg) : null,
      quantityKg: formatQty(wt.weightKg),
      rate: formatMoney(rateD),
      discountPercent: discountPercentD.toFixed(2),
      discountAmount: formatMoney(discountAmountD),
      taxableAmount: formatMoney(taxableAmountD),
      gstRate: gstRateD.toFixed(2),
      cgstAmount: formatMoney(cgstAmountD),
      sgstAmount: formatMoney(sgstAmountD),
      igstAmount: formatMoney(igstAmountD),
      lineTotal: formatMoney(lineTotalD),
      remarks: raw.remarks ? String(raw.remarks).trim() : null,
    };
  });

  const transportD = parseStrictDecimal(input.transportCharges ?? 0, { allowZero: true, maxPlaces: 2 });
  const loadingD = parseStrictDecimal(input.loadingCharges ?? 0, { allowZero: true, maxPlaces: 2 });
  const juteBoriD = parseStrictDecimal(input.juteBoriCharges ?? 0, { allowZero: true, maxPlaces: 2 });
  const otherD = parseStrictDecimal(input.otherCharges ?? 0, { allowZero: true, maxPlaces: 2 });

  if (!transportD || !loadingD || !juteBoriD || !otherD) {
    throw new AppError('VALIDATION_ERROR', 'Charge amounts must be valid non-negative decimals');
  }

  const chargesTotalD = transportD.plus(loadingD).plus(juteBoriD).plus(otherD).toDecimalPlaces(2);

  if (chargesTaxable && !isBillOfSupply && chargesTotalD.gt(0) && maxGstRate.gt(0)) {
    if (supplyType === 'INTRA') {
      const halfRate = maxGstRate.div(2);
      cgstTotalD = cgstTotalD.plus(roundHalfUp(chargesTotalD.times(halfRate).div(100)));
      sgstTotalD = sgstTotalD.plus(roundHalfUp(chargesTotalD.times(halfRate).div(100)));
    } else {
      igstTotalD = igstTotalD.plus(roundHalfUp(chargesTotalD.times(maxGstRate).div(100)));
    }
  }

  const taxTotalD = cgstTotalD.plus(sgstTotalD).plus(igstTotalD).toDecimalPlaces(2);
  const preRoundGrandD = taxableTotalD.plus(taxTotalD).plus(chargesTotalD).toDecimalPlaces(2);
  const grandTotalD = roundGrandTotalToRupee
    ? preRoundGrandD.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(2)
    : preRoundGrandD;
  const roundOffD = grandTotalD.minus(preRoundGrandD).toDecimalPlaces(2);

  const summary = {
    supplyType,
    placeOfSupplyState,
    documentTitle,
    gstScheme,
    subtotal: formatMoney(subtotalD),
    discountTotal: formatMoney(discountTotalD),
    taxableTotal: formatMoney(taxableTotalD),
    cgstTotal: formatMoney(cgstTotalD),
    sgstTotal: formatMoney(sgstTotalD),
    igstTotal: formatMoney(igstTotalD),
    taxTotal: formatMoney(taxTotalD),
    transportCharges: formatMoney(transportD),
    loadingCharges: formatMoney(loadingD),
    juteBoriCharges: formatMoney(juteBoriD),
    otherCharges: formatMoney(otherD),
    chargesTotal: formatMoney(chargesTotalD),
    roundOff: roundOffD.toFixed(2),
    grandTotal: formatMoney(grandTotalD),
    totalWeightKg: formatQty(totalWeightKgD),
    amountInWords: amountInWordsIndia(grandTotalD),
    warnings: gstinCheck.warnings,
    lines: computedLines,
  };

  if (input.clientTotals) {
    const checks = ['subtotal', 'discountTotal', 'taxableTotal', 'cgstTotal', 'sgstTotal', 'igstTotal', 'chargesTotal', 'roundOff', 'grandTotal'];
    for (const key of checks) {
      if (input.clientTotals[key] !== undefined && input.clientTotals[key] !== null) {
        const expected = toDecimal(summary[key]);
        const provided = toDecimal(input.clientTotals[key]);
        if (!expected.equals(provided)) {
          throw new AppError(
            'CALCULATION_MISMATCH',
            `Client total mismatch for "${key}": expected ${expected.toFixed(2)}, got ${provided.toFixed(2)}`,
            [{ field: `clientTotals.${key}`, message: `Expected ${expected.toFixed(2)}` }]
          );
        }
      }
    }
  }

  return summary;
}

module.exports = {
  validateGstin,
  amountInWordsIndia,
  determinePlaceOfSupplyState,
  computeWeightKg,
  calculateSalesDocument,
};
