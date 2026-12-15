const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, parseCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');

async function getPurchaseAndApprovalSettings(tx) {
  const rows = await tx.appSetting.findMany({
    where: { key: { in: ['company', 'operations', 'purchase', 'approval'] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  return {
    company: { ...DEFAULT_SETTINGS.company, ...(map.company || {}) },
    operations: { ...DEFAULT_SETTINGS.operations, ...(map.operations || {}) },
    purchase: {
      ...DEFAULT_SETTINGS.purchase,
      ...(map.purchase || {}),
      chargeAccountCodes: {
        ...DEFAULT_SETTINGS.purchase.chargeAccountCodes,
        ...(map.purchase?.chargeAccountCodes || {}),
      },
    },
    approval: { ...DEFAULT_SETTINGS.approval, ...(map.approval || {}) },
  };
}

/**
 * Validates calendar date, optional no-future-date rule, open Financial Year,
 * and (when checkLock=true) Books Lock Date.
 */
async function validateBusinessDate(tx, dateInput, { allowFutureDate = false, checkLock = true, fieldName = 'purchaseDate' } = {}) {
  const parsed = parseCalendarDate(dateInput);
  if (!parsed) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be a valid YYYY-MM-DD date`, [
      { field: fieldName, message: 'Valid YYYY-MM-DD date required' },
    ]);
  }
  const dateStr = formatCalendarDate(parsed);
  const todayStr = getTodayIstDateString();
  if (!allowFutureDate && dateStr > todayStr) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} (${dateStr}) cannot be in the future`, [
      { field: fieldName, message: 'Future dates are not allowed' },
    ]);
  }

  if (checkLock) {
    await resolveOpenFinancialYearAndCheckLock(tx, dateStr);
  } else {
    const fy = await tx.financialYear.findFirst({
      where: {
        startDate: { lte: parsed },
        endDate: { gte: parsed },
      },
    });
    if (!fy) {
      throw new AppError('NO_FINANCIAL_YEAR', `Date ${dateStr} does not fall within any configured financial year`);
    }
    if (fy.isClosed) {
      throw new AppError('PERIOD_LOCKED', `Financial year ${fy.label} is closed`);
    }
  }

  return { parsedDate: parsed, dateStr };
}

/**
 * Verifies vendor is active VENDOR and products are active; enriches line defaults (bagWeightKg).
 */
async function preparePurchaseLinesAndVendor(tx, { vendorId, lines, defaultBagWeightKg = 50 }) {
  const vendor = await tx.party.findUnique({
    where: { id: vendorId },
    select: { id: true, code: true, name: true, type: true, state: true, gstin: true, isActive: true },
  });
  if (!vendor || vendor.type !== 'VENDOR') {
    throw new AppError('VALIDATION_ERROR', 'Vendor not found or party is not a VENDOR', [
      { field: 'vendorId', message: 'Valid active VENDOR party is required' },
    ]);
  }
  if (!vendor.isActive) {
    throw new AppError('VALIDATION_ERROR', `Vendor "${vendor.name}" is inactive and cannot be used`, [
      { field: 'vendorId', message: 'Vendor is inactive' },
    ]);
  }

  const productIds = [...new Set((lines || []).map((l) => l.productId).filter(Boolean))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    include: { category: { select: { id: true, code: true, name: true } } },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  const enrichedLines = [];
  for (let i = 0; i < (lines || []).length; i += 1) {
    const raw = lines[i];
    const prod = productMap.get(raw.productId);
    if (!prod) {
      throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: product not found`, [
        { field: `lines.${i}.productId`, message: 'Product does not exist' },
      ]);
    }
    if (!prod.isActive) {
      throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: product "${prod.name}" is inactive`, [
        { field: `lines.${i}.productId`, message: 'Product is inactive' },
      ]);
    }

    const unit = String(raw.unit || prod.unit || 'KG').trim().toUpperCase();
    let bagWeightKg = raw.bagWeightKg;
    if (unit === 'BAG' && (bagWeightKg === null || bagWeightKg === undefined || bagWeightKg === '')) {
      bagWeightKg = prod.bagWeightKg !== null && prod.bagWeightKg !== undefined
        ? String(prod.bagWeightKg)
        : String(defaultBagWeightKg);
    }

    enrichedLines.push({
      ...raw,
      unit,
      bagWeightKg,
      taxRate: raw.taxRate !== undefined && raw.taxRate !== null && raw.taxRate !== ''
        ? raw.taxRate
        : (prod.gstRate !== null && prod.gstRate !== undefined ? String(prod.gstRate) : '0'),
    });
  }

  return { vendor, enrichedLines, productMap };
}

/**
 * Reusable duplicate-purchase detector (used by M3 Create/Submit and M4 Excel Import).
 */
async function detectDuplicatePurchase(
  tx,
  {
    vendorId,
    billNumber = null,
    billDate = null,
    netPayable,
    productIds = [],
    excludePurchaseId = null,
  }
) {
  const matches = new Map();

  const normalizedBill = typeof billNumber === 'string' ? billNumber.trim() : '';
  if (normalizedBill) {
    const billMatches = await tx.purchase.findMany({
      where: {
        vendorId,
        status: { not: 'CANCELLED' },
        ...(excludePurchaseId ? { id: { not: excludePurchaseId } } : {}),
        billNumber: { equals: normalizedBill, mode: 'insensitive' },
      },
      select: { id: true, voucherNumber: true, billNumber: true, billDate: true, netPayable: true, status: true },
    });
    for (const m of billMatches) {
      matches.set(m.id, { ...m, reason: 'SAME_BILL_NUMBER' });
    }
  }

  const parsedBillDate = billDate ? parseCalendarDate(billDate) : null;
  if (parsedBillDate && netPayable !== undefined && netPayable !== null) {
    const netStr = formatMoney(netPayable);
    const sameDateAmt = await tx.purchase.findMany({
      where: {
        vendorId,
        status: { not: 'CANCELLED' },
        ...(excludePurchaseId ? { id: { not: excludePurchaseId } } : {}),
        billDate: parsedBillDate,
        netPayable: netStr,
      },
      select: {
        id: true,
        voucherNumber: true,
        billNumber: true,
        billDate: true,
        netPayable: true,
        status: true,
        lines: { select: { productId: true } },
      },
    });

    const incomingSetKey = [...new Set(productIds)].sort().join('|');
    for (const candidate of sameDateAmt) {
      const candidateKey = [...new Set(candidate.lines.map((l) => l.productId))].sort().join('|');
      if (candidateKey === incomingSetKey && !matches.has(candidate.id)) {
        matches.set(candidate.id, {
          id: candidate.id,
          voucherNumber: candidate.voucherNumber,
          billNumber: candidate.billNumber,
          billDate: candidate.billDate,
          netPayable: candidate.netPayable,
          status: candidate.status,
          reason: 'SAME_BILL_DATE_AMOUNT_PRODUCTS',
        });
      }
    }
  }

  return Array.from(matches.values()).map((m) => ({
    id: m.id,
    voucherNumber: m.voucherNumber,
    billNumber: m.billNumber,
    billDate: formatCalendarDate(m.billDate),
    netPayable: formatMoney(m.netPayable),
    status: m.status,
    reason: m.reason,
  }));
}

async function checkAndHandleDuplicatePurchase(
  tx,
  {
    vendorId,
    billNumber,
    billDate,
    netPayable,
    productIds,
    excludePurchaseId = null,
    confirmDuplicate = false,
    actorUserId = null,
    ip = null,
    requestId = null,
  }
) {
  const matches = await detectDuplicatePurchase(tx, {
    vendorId,
    billNumber,
    billDate,
    netPayable,
    productIds,
    excludePurchaseId,
  });

  if (matches.length === 0) return [];

  if (!confirmDuplicate) {
    throw new AppError(
      'DUPLICATE_SUSPECTED',
      'A non-cancelled purchase for this vendor already matches the bill number or bill date/amount/products. Re-submit with confirmDuplicate: true to proceed.',
      null,
      null,
      {
        matchingPurchaseIds: matches.map((m) => m.id),
        matches,
      }
    );
  }

  await logActivity(tx, {
    userId: actorUserId,
    action: 'DUPLICATE_PURCHASE_CONFIRMED',
    entityType: 'purchase',
    entityId: excludePurchaseId || null,
    after: {
      vendorId,
      billNumber: billNumber || null,
      billDate: billDate ? formatCalendarDate(billDate) : null,
      netPayable: formatMoney(netPayable),
      matchingPurchaseIds: matches.map((m) => m.id),
    },
    ip,
    requestId,
  });

  await emitDomainEvent(tx, {
    type: DOMAIN_EVENT_TYPES.DUPLICATE_PURCHASE_SUSPECTED,
    entityType: 'PURCHASE',
    entityId: excludePurchaseId || vendorId,
    payload: {
      vendorId,
      billNumber: billNumber || null,
      billDate: billDate ? formatCalendarDate(billDate) : null,
      netPayable: formatMoney(netPayable),
      matchingPurchaseIds: matches.map((m) => m.id),
      confirmedByUserId: actorUserId,
    },
  });

  return matches;
}

/**
 * Splits a single GST taxTotal into CGST+SGST (intra-state) or IGST (inter-state).
 */
function splitTaxForVendorState(taxTotal, vendor, companySettings) {
  const total = toDecimal(taxTotal || 0).toDecimalPlaces(2);
  if (!total.gt(0)) {
    return { cgstAmount: '0.00', sgstAmount: '0.00', igstAmount: '0.00' };
  }

  const companyCode = companySettings?.stateCode ? String(companySettings.stateCode).trim() : null;
  const vendorCode = vendor?.gstin && vendor.gstin.length >= 2 ? vendor.gstin.slice(0, 2) : null;
  const companyState = companySettings?.state ? String(companySettings.state).trim().toLowerCase() : null;
  const vendorState = vendor?.state ? String(vendor.state).trim().toLowerCase() : null;

  let isInterState = false;
  if (vendorCode && companyCode) {
    isInterState = vendorCode !== companyCode;
  } else if (vendorState && companyState) {
    isInterState = vendorState !== companyState;
  }

  if (isInterState) {
    return {
      cgstAmount: '0.00',
      sgstAmount: '0.00',
      igstAmount: formatMoney(total),
    };
  }

  const cgst = total.div(2).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const sgst = total.minus(cgst).toDecimalPlaces(2);
  return {
    cgstAmount: formatMoney(cgst),
    sgstAmount: formatMoney(sgst),
    igstAmount: '0.00',
  };
}

module.exports = {
  getPurchaseAndApprovalSettings,
  validateBusinessDate,
  preparePurchaseLinesAndVendor,
  detectDuplicatePurchase,
  checkAndHandleDuplicatePurchase,
  splitTaxForVendorState,
};
