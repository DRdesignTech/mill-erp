const { DEFAULT_SETTINGS, UNIT_TO_KG_FACTOR } = require('../../configs/constants');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { getTodayIstDateString, formatCalendarDate } = require('../../utils/dates');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const { calculatePurchase } = require('../purchases/purchaseCalculator');
const { detectDuplicatePurchase } = require('../purchases/purchaseHelpers');
const {
  normalizeDateValue,
  normalizeNumericValue,
  normalizeUnit,
  convertRateToLineUnit,
} = require('./valueNormalizer');
const {
  normalizeEntityName,
  resolveVendorMatch,
  resolveProductMatch,
} = require('./importMatcher');

async function getImportSettings(tx) {
  const rows = await tx.appSetting.findMany({
    where: { key: { in: ['operations', 'purchase', 'import'] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    operations: { ...DEFAULT_SETTINGS.operations, ...(map.operations || {}) },
    purchase: {
      ...DEFAULT_SETTINGS.purchase,
      ...(map.purchase || {}),
      chargeAccountCodes: {
        ...DEFAULT_SETTINGS.purchase.chargeAccountCodes,
        ...(map.purchase?.chargeAccountCodes || {}),
      },
    },
    import: {
      ...DEFAULT_SETTINGS.import,
      ...(map.import || {}),
      headerBlockLabels: {
        ...DEFAULT_SETTINGS.import.headerBlockLabels,
        ...(map.import?.headerBlockLabels || {}),
      },
    },
  };
}

function makeIssue(code, severity, field, message, suggestion = null) {
  const issue = { code, severity, field, message };
  if (suggestion !== null && suggestion !== undefined) {
    issue.suggestion = suggestion;
  }
  return issue;
}

/**
 * Loads recent 30-day purchase line rates per productId for median/outlier comparison.
 */
async function loadHistoricalProductRates(tx, productIds) {
  if (!productIds || productIds.length === 0) return new Map();
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const lines = await tx.purchaseLine.findMany({
    where: {
      productId: { in: [...new Set(productIds)] },
      purchase: {
        status: { in: ['APPROVED', 'PENDING_APPROVAL'] },
        purchaseDate: { gte: cutoff },
      },
    },
    select: { productId: true, unit: true, rate: true },
  });

  const byProductUnit = new Map();
  for (const l of lines) {
    const key = `${l.productId}::${l.unit}`;
    const arr = byProductUnit.get(key) || [];
    arr.push(toDecimal(l.rate));
    byProductUnit.set(key, arr);
  }
  const medianMap = new Map();
  for (const [key, arr] of byProductUnit.entries()) {
    arr.sort((a, b) => a.cmp(b));
    const mid = Math.floor(arr.length / 2);
    const median = arr.length % 2 === 1 ? arr[mid] : arr[mid - 1].plus(arr[mid]).div(2);
    medianMap.set(key, median);
  }
  return medianMap;
}

/**
 * Validates one staged row's mappedData, resolves vendor/product, normalizes dates & numbers.
 */
async function validateStagedRowData(
  tx,
  mappedInput,
  {
    matcherCtx,
    settings,
    fileVendorId = null,
    template = null,
    date1904 = false,
    inferredRateUnit = null,
    fyDateCache = new Map(),
    rateMedianMap = new Map(),
    todayStr = getTodayIstDateString(),
  }
) {
  const issues = [];
  const mapped = { ...mappedInput };
  const dateHint = template?.dateFormat || 'DMY';

  // 1. Vendor match
  const effectiveVendorId = mapped.vendorId || fileVendorId || (template?.vendorSource === 'FILE_VENDOR' ? template?.vendorId : null) || null;
  const vendorRes = resolveVendorMatch(
    { explicitVendorId: effectiveVendorId, rawVendorName: mapped.vendorNameRaw },
    matcherCtx
  );
  if (vendorRes.vendor) {
    mapped.vendorId = vendorRes.vendor.id;
    mapped.vendorCode = vendorRes.vendor.code;
    mapped.vendorName = vendorRes.vendor.name;
    if (!mapped.vendorNameRaw || !String(mapped.vendorNameRaw).trim()) {
      mapped.vendorNameRaw = vendorRes.vendor.name;
    }
    if (vendorRes.viaAlias && !fileVendorId) {
      issues.push(
        makeIssue('ALIAS_USED', 'WARNING', 'vendorName', `Vendor "${mapped.vendorNameRaw}" matched saved alias -> ${vendorRes.vendor.name}`, {
          matchedId: vendorRes.vendor.id,
        })
      );
    }
  } else {
    mapped.vendorId = null;
  }
  if (vendorRes.errorCode) {
    issues.push(
      makeIssue(vendorRes.errorCode, 'ERROR', 'vendorName', vendorRes.message, vendorRes.suggestions)
    );
  }

  // 2. Date validation & FY/Lock check
  const dateNorm = normalizeDateValue(mapped.purchaseDateRaw, {
    date1904,
    twoDigitYearPivot: settings.import.twoDigitYearPivot || 69,
    dateFormatHint: dateHint,
  });
  if (dateNorm.empty) {
    mapped.purchaseDate = null;
    issues.push(makeIssue('INVALID_DATE', 'ERROR', 'date', 'Purchase date is required'));
  } else if (dateNorm.errorCode) {
    mapped.purchaseDate = null;
    issues.push(makeIssue(dateNorm.errorCode, 'ERROR', 'date', dateNorm.message));
  } else {
    mapped.purchaseDate = dateNorm.value;
    if (dateNorm.ambiguous) {
      issues.push(
        makeIssue(
          'DATE_AMBIGUOUS',
          'WARNING',
          'date',
          `Date "${mapped.purchaseDateRaw}" was interpreted as DD/MM/YYYY (${dateNorm.value}); verify day vs month.`
        )
      );
    }
    if (!settings.purchase.allowFutureDate && dateNorm.value > todayStr) {
      issues.push(
        makeIssue('FUTURE_DATE', 'ERROR', 'date', `Purchase date ${dateNorm.value} cannot be in the future`)
      );
    } else {
      let fyCheck = fyDateCache.get(dateNorm.value);
      if (!fyCheck) {
        try {
          await resolveOpenFinancialYearAndCheckLock(tx, dateNorm.value, { checkLock: true });
          fyCheck = { ok: true };
        } catch (err) {
          fyCheck = { ok: false, code: err.code, message: err.message };
        }
        fyDateCache.set(dateNorm.value, fyCheck);
      }
      if (!fyCheck.ok) {
        const mappedCode = fyCheck.code === 'PERIOD_LOCKED' ? 'PERIOD_LOCKED' : 'NO_FINANCIAL_YEAR';
        issues.push(makeIssue(mappedCode, 'ERROR', 'date', fyCheck.message));
      }
    }
  }

  // 3. Product match
  const prodRes = resolveProductMatch(
    {
      explicitProductId: mapped.productId || null,
      rawProductName: mapped.productNameRaw,
      rawCategory: mapped.categoryRaw || null,
    },
    matcherCtx
  );
  if (prodRes.product) {
    mapped.productId = prodRes.product.id;
    mapped.productCode = prodRes.product.code;
    mapped.productName = prodRes.product.name;
    mapped.categoryName = prodRes.product.categoryName;
    if (prodRes.viaAlias) {
      issues.push(
        makeIssue('ALIAS_USED', 'WARNING', 'productName', `Product "${mapped.productNameRaw}" matched saved alias -> ${prodRes.product.name}`, {
          matchedId: prodRes.product.id,
        })
      );
    }
  } else {
    mapped.productId = null;
  }
  if (prodRes.errorCode) {
    issues.push(
      makeIssue(prodRes.errorCode, 'ERROR', 'productName', prodRes.message, prodRes.suggestions)
    );
  }

  // 4. Unit & BagWeight
  const rawUnitText = mapped.unitRaw !== undefined && mapped.unitRaw !== null ? String(mapped.unitRaw).trim() : '';
  let resolvedUnit = null;
  if (mapped.unit && ['KG', 'QUINTAL', 'TON', 'BAG'].includes(mapped.unit)) {
    resolvedUnit = mapped.unit;
  } else if (rawUnitText) {
    resolvedUnit = normalizeUnit(rawUnitText);
    if (!resolvedUnit) {
      issues.push(makeIssue('UNIT_MISSING', 'ERROR', 'unit', `Unrecognized unit "${rawUnitText}"`));
    }
  } else if (prodRes.product?.unit) {
    resolvedUnit = prodRes.product.unit;
  } else {
    issues.push(makeIssue('UNIT_MISSING', 'ERROR', 'unit', 'Unit is required (not found in sheet or matched product)'));
  }
  mapped.unit = resolvedUnit;

  let bagWeightKg = null;
  if (resolvedUnit === 'BAG') {
    const overrideBag = mapped.bagWeightKg ? toDecimal(mapped.bagWeightKg) : null;
    const prodBag = prodRes.product?.bagWeightKg ? toDecimal(prodRes.product.bagWeightKg) : null;
    const chosenBag = overrideBag && overrideBag.gt(0) ? overrideBag : prodBag;
    if (!chosenBag || !chosenBag.gt(0)) {
      issues.push(
        makeIssue('BAG_WEIGHT_MISSING', 'ERROR', 'bagWeightKg', `Unit is BAG but product "${prodRes.product?.name || mapped.productNameRaw || 'Unknown'}" has no bag weight configured`)
      );
    } else {
      bagWeightKg = toDecimal(chosenBag).toFixed(3);
    }
  }
  mapped.bagWeightKg = bagWeightKg;

  // 5. Quantity & Weight
  const qtyNorm = normalizeNumericValue(mapped.quantityRaw, { allowZero: false, allowNegative: false, decimalPlaces: 3 });
  const wtNorm = normalizeNumericValue(mapped.weightRaw, { allowZero: false, allowNegative: false, decimalPlaces: 3 });

  let finalQtyStr = null;
  if (qtyNorm.errorCode) {
    issues.push(makeIssue(qtyNorm.errorCode, 'ERROR', 'quantity', qtyNorm.message));
  } else if (!qtyNorm.empty) {
    finalQtyStr = qtyNorm.value;
  } else if (!wtNorm.empty && !wtNorm.errorCode && resolvedUnit) {
    if (resolvedUnit === 'BAG' && bagWeightKg) {
      finalQtyStr = toDecimal(wtNorm.value).div(toDecimal(bagWeightKg)).toFixed(3);
    } else if (UNIT_TO_KG_FACTOR[resolvedUnit]) {
      finalQtyStr = toDecimal(wtNorm.value).div(UNIT_TO_KG_FACTOR[resolvedUnit]).toFixed(3);
    }
  } else if (wtNorm.errorCode) {
    issues.push(makeIssue(wtNorm.errorCode, 'ERROR', 'weight', wtNorm.message));
  }

  if (!finalQtyStr && !qtyNorm.errorCode) {
    issues.push(makeIssue('INVALID_QUANTITY', 'ERROR', 'quantity', 'Quantity (or weight) must be greater than zero'));
  }
  mapped.quantity = finalQtyStr;

  // 6. Rate, RateUnit & Sheet Amount
  const rateNorm = normalizeNumericValue(mapped.rateRaw, { allowZero: false, allowNegative: false, decimalPlaces: 2 });
  const sheetAmtNorm = normalizeNumericValue(mapped.sheetAmountRaw, { allowZero: true, allowNegative: false, decimalPlaces: 2 });

  if (sheetAmtNorm.errorCode && sheetAmtNorm.errorCode !== 'FORMULA_NO_VALUE') {
    issues.push(makeIssue(sheetAmtNorm.errorCode, 'ERROR', 'amount', sheetAmtNorm.message));
  }
  mapped.sheetAmount = !sheetAmtNorm.empty && !sheetAmtNorm.errorCode ? sheetAmtNorm.value : null;

  let finalRateStr = null;
  if (rateNorm.errorCode) {
    issues.push(makeIssue(rateNorm.errorCode, 'ERROR', 'rate', rateNorm.message));
  } else if (!rateNorm.empty) {
    finalRateStr = rateNorm.value;
    const rawRateUnitText = mapped.rateUnitRaw ? normalizeUnit(mapped.rateUnitRaw) : null;
    const effectiveRateUnit = mapped.rateUnit || rawRateUnitText || inferredRateUnit || resolvedUnit;
    if (effectiveRateUnit && resolvedUnit && effectiveRateUnit !== resolvedUnit) {
      const conv = convertRateToLineUnit(finalRateStr, effectiveRateUnit, resolvedUnit, bagWeightKg);
      if (conv.error) {
        issues.push(makeIssue('BAG_WEIGHT_MISSING', 'ERROR', 'rateUnit', conv.error));
      } else {
        finalRateStr = conv.rate;
        mapped.rateUnit = effectiveRateUnit;
        issues.push(
          makeIssue(
            'UNIT_CONVERTED',
            'WARNING',
            'rate',
            `Rate ${rateNorm.value} per ${effectiveRateUnit} converted to ${finalRateStr} per ${resolvedUnit}`
          )
        );
      }
    }
  } else if (mapped.sheetAmount && finalQtyStr && toDecimal(finalQtyStr).gt(0)) {
    finalRateStr = toDecimal(mapped.sheetAmount).div(toDecimal(finalQtyStr)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
    issues.push(makeIssue('RATE_DERIVED', 'WARNING', 'rate', `Rate ${finalRateStr} was derived from sheet amount / quantity`));
  } else {
    issues.push(makeIssue('INVALID_RATE', 'ERROR', 'rate', 'Rate must be greater than zero'));
  }
  mapped.rate = finalRateStr;

  // 7. Line calculation comparison (never silently overwrite!)
  if (finalQtyStr && finalRateStr) {
    const calcLineAmt = toDecimal(finalQtyStr).times(toDecimal(finalRateStr)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    mapped.calculatedAmount = formatMoney(calcLineAmt);
    if (mapped.sheetAmount !== null) {
      const diff = toDecimal(mapped.sheetAmount).minus(calcLineAmt).abs();
      const tol = toDecimal(settings.import.calculationToleranceRupees || '1.00');
      if (diff.gt(tol)) {
        issues.push(
          makeIssue(
            'CALCULATION_MISMATCH',
            'WARNING',
            'amount',
            `Sheet amount (${mapped.sheetAmount}) differs from quantity × rate (${mapped.calculatedAmount}) by ₹${formatMoney(diff)}`,
            { sheetAmount: mapped.sheetAmount, calculatedAmount: mapped.calculatedAmount }
          )
        );
      }
    }
  } else {
    mapped.calculatedAmount = null;
  }

  // 8. Historical rate outlier check
  if (mapped.productId && mapped.rate && resolvedUnit) {
    const median = rateMedianMap.get(`${mapped.productId}::${resolvedUnit}`);
    if (median && median.gt(0)) {
      const pctDiff = toDecimal(mapped.rate).minus(median).abs().div(median).times(100);
      if (pctDiff.gt(settings.import.rateOutlierPercent || 25)) {
        issues.push(
          makeIssue(
            'RATE_OUT_OF_RANGE',
            'WARNING',
            'rate',
            `Rate ${mapped.rate} differs by ${pctDiff.toFixed(1)}% from 30-day median (${formatMoney(median)} per ${resolvedUnit})`
          )
        );
      }
    }
  }

  // 9. Optional row charges & netAmount
  for (const cKey of ['loading', 'transportation', 'labour', 'commission', 'otherExpenses']) {
    const normC = normalizeNumericValue(mapped[`${cKey}Raw`], { allowZero: true, allowNegative: false, decimalPlaces: 2 });
    if (normC.errorCode) {
      issues.push(makeIssue(normC.errorCode, 'ERROR', cKey, normC.message));
      mapped[cKey] = '0.00';
    } else {
      mapped[cKey] = normC.value || '0.00';
    }
  }
  const netNorm = normalizeNumericValue(mapped.sheetNetAmountRaw, { allowZero: true, allowNegative: false, decimalPlaces: 2 });
  if (netNorm.errorCode) {
    if (netNorm.errorCode !== 'FORMULA_NO_VALUE') {
      issues.push(makeIssue(netNorm.errorCode, 'ERROR', 'netAmount', netNorm.message));
    }
    mapped.sheetNetAmount = null;
  } else {
    mapped.sheetNetAmount = netNorm.empty ? null : netNorm.value;
  }

  const hasErrors = issues.some((i) => i.severity === 'ERROR');
  const hasWarnings = issues.some((i) => i.severity === 'WARNING');
  const rowStatus = hasErrors ? 'ERROR' : hasWarnings ? 'WARNING' : 'VALID';

  return { mapped, issues, rowStatus };
}

/**
 * Computes groupKey for grouping staged rows into purchase vouchers.
 */
function buildGroupKey(mapped, { groupingRule = 'BY_VENDOR_DATE', sheetName, rowNumber }) {
  const vendPart = mapped.vendorId || `raw:${normalizeEntityName(mapped.vendorNameRaw || 'unknown')}`;
  const datePart = mapped.purchaseDate || `rawdate:${String(mapped.purchaseDateRaw || 'missing')}`;
  const billNorm = String(mapped.billNumber || '').trim().toUpperCase();

  if (groupingRule === 'BY_BILL_NUMBER' && billNorm) {
    return `bill:${vendPart}:${datePart}:${billNorm}`;
  }
  if (groupingRule === 'BY_VENDOR_DATE') {
    return `vd:${vendPart}:${datePart}`;
  }
  return `row:${sheetName}:${rowNumber}`;
}

/**
 * Preloads non-cancelled purchases once per file job so 5,000-row duplicate checks run in O(1).
 */
async function preloadDuplicatePurchaseIndex(tx, vendorIds = []) {
  const uniqueVendors = [...new Set(vendorIds.filter(Boolean))];
  if (uniqueVendors.length === 0) {
    return { byVendorBill: new Map(), byVendorSignature: new Map() };
  }
  const existing = await tx.purchase.findMany({
    where: {
      vendorId: { in: uniqueVendors },
      status: { not: 'CANCELLED' },
    },
    select: {
      id: true,
      vendorId: true,
      voucherNumber: true,
      billNumber: true,
      billDate: true,
      netPayable: true,
      status: true,
      lines: { select: { productId: true } },
    },
  });

  const byVendorBill = new Map();
  const byVendorSignature = new Map();
  for (const p of existing) {
    const serialized = {
      id: p.id,
      voucherNumber: p.voucherNumber,
      billNumber: p.billNumber,
      billDate: formatCalendarDate(p.billDate),
      netPayable: formatMoney(p.netPayable),
      status: p.status,
    };
    if (p.billNumber) {
      const k = `${p.vendorId}::${p.billNumber.trim().toLowerCase()}`;
      const list = byVendorBill.get(k) || [];
      list.push({ ...serialized, reason: 'SAME_BILL_NUMBER' });
      byVendorBill.set(k, list);
    }
    if (p.billDate) {
      const prodKey = [...new Set(p.lines.map((l) => l.productId))].sort().join('|');
      const sigKey = `${p.vendorId}::${formatCalendarDate(p.billDate)}::${formatMoney(p.netPayable)}::${prodKey}`;
      const list = byVendorSignature.get(sigKey) || [];
      list.push({ ...serialized, reason: 'SAME_BILL_DATE_AMOUNT_PRODUCTS' });
      byVendorSignature.set(sigKey, list);
    }
  }
  return { byVendorBill, byVendorSignature };
}

function lookupPreloadedDuplicates(dupIndex, { vendorId, billNumber, billDate, netPayable, productIds }) {
  const matches = new Map();
  if (billNumber) {
    const k = `${vendorId}::${billNumber.trim().toLowerCase()}`;
    for (const m of dupIndex.byVendorBill.get(k) || []) {
      matches.set(m.id, m);
    }
  }
  if (billDate && netPayable !== undefined && netPayable !== null) {
    const prodKey = [...new Set(productIds)].sort().join('|');
    const sigKey = `${vendorId}::${billDate}::${formatMoney(netPayable)}::${prodKey}`;
    for (const m of dupIndex.byVendorSignature.get(sigKey) || []) {
      if (!matches.has(m.id)) {
        matches.set(m.id, m);
      }
    }
  }
  return Array.from(matches.values());
}

/**
 * Validates and totals a group of rows using M3 calculatePurchase + detectDuplicatePurchase.
 */
async function evaluateGroup(tx, groupRows, { settings, inFileSeenKeys, existingSkipStatus = null, preloadedDupIndex = null }) {
  const allIssues = [];
  for (const r of groupRows) {
    for (const iss of r.issues || []) {
      allIssues.push({ ...iss, rowNumber: r.rowNumber });
    }
  }

  const first = groupRows[0]?.mappedData || {};
  const vendorId = first.vendorId || null;
  const purchaseDate = first.purchaseDate || null;
  const billNumber = first.billNumber ? String(first.billNumber).trim() : null;

  // Detect mixed vendor or date inside same bill group
  for (const r of groupRows.slice(1)) {
    const m = r.mappedData || {};
    if ((m.vendorId || null) !== vendorId || (m.purchaseDate || null) !== purchaseDate) {
      allIssues.push(
        makeIssue('GROUP_CONFLICT', 'ERROR', 'vendorName', `Row ${r.rowNumber} has a different vendor or date than row ${groupRows[0].rowNumber} in the same group`)
      );
    }
  }

  // Charges aggregation across rows in group
  const chargeSums = {
    LOADING: new Decimal(0),
    TRANSPORTATION: new Decimal(0),
    LABOUR: new Decimal(0),
    COMMISSION: new Decimal(0),
    OTHER: new Decimal(0),
  };
  let sheetAmountSum = new Decimal(0);
  let hasSheetAmount = false;
  let sheetNetSum = new Decimal(0);
  let hasSheetNet = false;

  for (const r of groupRows) {
    const m = r.mappedData || {};
    chargeSums.LOADING = chargeSums.LOADING.plus(m.loading || '0.00');
    chargeSums.TRANSPORTATION = chargeSums.TRANSPORTATION.plus(m.transportation || '0.00');
    chargeSums.LABOUR = chargeSums.LABOUR.plus(m.labour || '0.00');
    chargeSums.COMMISSION = chargeSums.COMMISSION.plus(m.commission || '0.00');
    chargeSums.OTHER = chargeSums.OTHER.plus(m.otherExpenses || '0.00');
    if (m.sheetAmount !== null && m.sheetAmount !== undefined) {
      sheetAmountSum = sheetAmountSum.plus(m.sheetAmount);
      hasSheetAmount = true;
    }
    if (m.sheetNetAmount !== null && m.sheetNetAmount !== undefined) {
      sheetNetSum = sheetNetSum.plus(m.sheetNetAmount);
      hasSheetNet = true;
    }
  }

  const chargesInput = [];
  for (const [chargeType, sumDec] of Object.entries(chargeSums)) {
    if (sumDec.gt(0)) {
      chargesInput.push({
        chargeType,
        amount: formatMoney(sumDec),
        direction: chargeType === 'COMMISSION' ? settings.purchase.commissionDirection : 'ADD',
      });
    }
  }

  // Build valid lines for M3 calculator if possible
  const canCalculate = groupRows.every((r) => {
    const m = r.mappedData || {};
    return m.productId && m.quantity && m.rate && m.unit && (m.unit !== 'BAG' || m.bagWeightKg);
  });

  let calcTotals = {
    subtotal: '0.00',
    chargesAdd: formatMoney(chargesInput.filter((c) => c.direction === 'ADD').reduce((s, c) => s.plus(c.amount), new Decimal(0))),
    chargesDeduct: formatMoney(chargesInput.filter((c) => c.direction === 'DEDUCT').reduce((s, c) => s.plus(c.amount), new Decimal(0))),
    taxTotal: '0.00',
    roundOff: '0.00',
    netPayable: '0.00',
  };

  if (canCalculate) {
    const calc = calculatePurchase(
      {
        lines: groupRows.map((r) => {
          const m = r.mappedData;
          return {
            productId: m.productId,
            quantity: m.quantity,
            unit: m.unit,
            bagWeightKg: m.bagWeightKg || null,
            rate: m.rate,
            taxRate: '0',
          };
        }),
        charges: chargesInput,
      },
      {
        commissionDirection: settings.purchase.commissionDirection,
        roundNetPayableToRupee: settings.purchase.roundNetPayableToRupee,
      }
    );
    calcTotals = calc.totals;

    if (hasSheetNet) {
      const diff = sheetNetSum.minus(calc.totals.netPayable).abs();
      const tol = toDecimal(settings.import.calculationToleranceRupees || '1.00');
      if (diff.gt(tol)) {
        allIssues.push(
          makeIssue(
            'CALCULATION_MISMATCH',
            'WARNING',
            'netAmount',
            `Sheet net amount (${formatMoney(sheetNetSum)}) differs from calculated net payable (${calc.totals.netPayable}) by ₹${formatMoney(diff)}`,
            { sheetAmount: formatMoney(sheetNetSum), calculatedAmount: calc.totals.netPayable }
          )
        );
      }
    }
  }

  // Duplicate checks
  let duplicateDetected = false;
  if (vendorId && purchaseDate && billNumber) {
    const dupKey = `${vendorId}::${purchaseDate}::${billNumber.toUpperCase()}`;
    if (inFileSeenKeys.has(dupKey)) {
      duplicateDetected = true;
      allIssues.push(
        makeIssue('DUPLICATE_IN_FILE', 'WARNING', 'billNumber', `Duplicate bill "${billNumber}" for same vendor & date within this file`)
      );
    } else {
      inFileSeenKeys.add(dupKey);
    }
  } else if (canCalculate && vendorId && purchaseDate) {
    const firstProd = first.productId;
    const lineKey = `line:${vendorId}:${purchaseDate}:${firstProd}:${first.quantity}:${first.rate}`;
    if (inFileSeenKeys.has(lineKey)) {
      duplicateDetected = true;
      allIssues.push(
        makeIssue('DUPLICATE_IN_FILE', 'WARNING', 'productName', 'Identical vendor, date, product, quantity, and rate appears earlier in this file')
      );
    } else {
      inFileSeenKeys.add(lineKey);
    }
  }

  if (vendorId && purchaseDate) {
    const productIdsForDup = groupRows.map((r) => r.mappedData?.productId).filter(Boolean);
    const existingDups = preloadedDupIndex
      ? lookupPreloadedDuplicates(preloadedDupIndex, {
          vendorId,
          billNumber,
          billDate: purchaseDate,
          netPayable: calcTotals.netPayable,
          productIds: productIdsForDup,
        })
      : await detectDuplicatePurchase(tx, {
          vendorId,
          billNumber,
          billDate: purchaseDate,
          netPayable: calcTotals.netPayable,
          productIds: productIdsForDup,
        });
    if (existingDups.length > 0) {
      duplicateDetected = true;
      allIssues.push(
        makeIssue(
          'DUPLICATE_EXISTING',
          'WARNING',
          billNumber ? 'billNumber' : 'netAmount',
          `Matches existing purchase ${existingDups.map((d) => d.voucherNumber || d.id).join(', ')}`,
          existingDups
        )
      );
    }
  }

  const hasErrors = allIssues.some((i) => i.severity === 'ERROR') || groupRows.some((r) => r.status === 'ERROR');
  const hasWarnings = allIssues.some((i) => i.severity === 'WARNING') || groupRows.some((r) => r.status === 'WARNING');

  let groupStatus = hasErrors ? 'ERROR' : hasWarnings ? 'WARNING' : 'VALID';
  if (existingSkipStatus === 'SKIPPED' || existingSkipStatus === 'REJECTED' || existingSkipStatus === 'IMPORTED') {
    groupStatus = existingSkipStatus;
  }

  return {
    vendorId,
    vendorNameRaw: first.vendorNameRaw || first.vendorName || null,
    purchaseDate,
    billNumber,
    subtotal: calcTotals.subtotal,
    chargesAdd: calcTotals.chargesAdd,
    chargesDeduct: calcTotals.chargesDeduct,
    taxTotal: calcTotals.taxTotal,
    roundOff: calcTotals.roundOff,
    netPayable: calcTotals.netPayable,
    sheetAmountTotal: hasSheetAmount ? formatMoney(sheetAmountSum) : hasSheetNet ? formatMoney(sheetNetSum) : null,
    charges: chargesInput,
    groupIssues: allIssues,
    groupStatus,
    duplicateDetected,
  };
}

module.exports = {
  getImportSettings,
  loadHistoricalProductRates,
  preloadDuplicatePurchaseIndex,
  validateStagedRowData,
  buildGroupKey,
  evaluateGroup,
};
