const crypto = require('crypto');
const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { checkFreightLoadingRatio, loadFinanceGuardSettings } = require('../accounting/phase2aGuards');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { sha256Hex } = require('../../utils/crypto');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const postingService = require('../accounting/postingService');
const { buildSalesInvoicePostingLines } = require('../accounting/postingRules/salesInvoicePostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const { createInvoiceDispatchesInTx, reverseInvoiceDispatchesInTx } = require('../inventory/stockDocumentService');
const financeAttachmentService = require('../finance/financeAttachmentService');
const settlementService = require('../finance/settlementService');
const { calculateSalesDocument, amountInWordsIndia } = require('./gstCalculator');
const { generateInvoicePdfWithPrisma } = require('./invoicePdfService');

const TX_OPTS = { maxWait: 30000, timeout: 45000 };

const INVOICE_LIST_INCLUDE = {
  customer: { select: { id: true, code: true, name: true, state: true, stateCode: true, gstin: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
  salesReturns: {
    where: { status: 'APPROVED' },
    select: { id: true, status: true, totalAmount: true },
  },
};

const INVOICE_DETAIL_INCLUDE = {
  customer: {
    select: {
      id: true,
      code: true,
      name: true,
      mobile: true,
      email: true,
      state: true,
      stateCode: true,
      gstin: true,
      billingAddress: true,
      shippingAddress: true,
      creditLimit: true,
      paymentTermsDays: true,
    },
  },
  createdBy: { select: { id: true, userCode: true, name: true } },
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  creditLimitOverrideBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
  dispatchDocument: { select: { id: true, documentNumber: true, status: true, warehouseId: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, code: true, name: true, unit: true, hsnCode: true, gstRate: true, bagWeightKg: true } },
      warehouse: { select: { id: true, code: true, name: true } },
    },
  },
  salesReturns: {
    where: { status: 'APPROVED' },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      returnNumber: true,
      returnDate: true,
      status: true,
      totalAmount: true,
      reason: true,
      lines: {
        orderBy: { lineNo: 'asc' },
        select: {
          id: true,
          invoiceLineId: true,
          productId: true,
          quantity: true,
          unit: true,
          weightKg: true,
          lineTotal: true,
          product: { select: { id: true, code: true, name: true } },
        },
      },
    },
  },
  shareLinks: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      expiresAt: true,
      maxDownloads: true,
      downloadCount: true,
      isRevoked: true,
      revokedAt: true,
      createdAt: true,
      lastAccessedAt: true,
    },
  },
};

function addCalendarDays(dateStr, days) {
  const d = parseCalendarDate(dateStr);
  if (!d) return null;
  const next = new Date(d.getTime() + Number(days || 0) * 86400000);
  return next;
}

function serializeSalesInvoice(inv, extra = {}) {
  if (!inv) return null;
  const approvedReturns = (inv.salesReturns || []).filter((r) => r.status === 'APPROVED');
  const returnedTotalD = approvedReturns.reduce(
    (sum, r) => sum.plus(toDecimal(r.totalAmount || 0)),
    new Decimal(0)
  );

  const retQtyByLine = new Map();
  const retWtByLine = new Map();
  const retTotalByLine = new Map();
  const retRefsByLine = new Map();

  for (const r of approvedReturns) {
    for (const rl of r.lines || []) {
      const key = rl.invoiceLineId;
      retQtyByLine.set(key, (retQtyByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.quantity || 0)));
      retWtByLine.set(key, (retWtByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.weightKg || 0)));
      retTotalByLine.set(key, (retTotalByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.lineTotal || 0)));
      if (!retRefsByLine.has(key)) retRefsByLine.set(key, []);
      if (r.returnNumber && !retRefsByLine.get(key).includes(r.returnNumber)) {
        retRefsByLine.get(key).push(r.returnNumber);
      }
    }
  }

  const grandD = toDecimal(inv.grandTotal || 0);
  const receivedD = toDecimal(inv.receivedAmount || 0);
  const effectiveTotalD = Decimal.max(0, grandD.minus(returnedTotalD)).toDecimalPlaces(2);
  const effectiveBalanceD = Decimal.max(0, effectiveTotalD.minus(receivedD)).toDecimalPlaces(2);

  return {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: formatCalendarDate(inv.invoiceDate),
    dueDate: formatCalendarDate(inv.dueDate),
    customerId: inv.customerId,
    customer: inv.customer
      ? {
          ...inv.customer,
          creditLimit: inv.customer.creditLimit !== null && inv.customer.creditLimit !== undefined
            ? formatMoney(inv.customer.creditLimit)
            : null,
        }
      : null,
    billingAddress: inv.billingAddress,
    shippingAddress: inv.shippingAddress,
    customerGstin: inv.customerGstin,
    placeOfSupplyState: inv.placeOfSupplyState,
    supplyType: inv.supplyType,
    documentTitle: inv.documentTitle,
    status: inv.status,
    subtotal: formatMoney(inv.subtotal),
    discountTotal: formatMoney(inv.discountTotal),
    taxableTotal: formatMoney(inv.taxableTotal),
    cgstTotal: formatMoney(inv.cgstTotal),
    sgstTotal: formatMoney(inv.sgstTotal),
    igstTotal: formatMoney(inv.igstTotal),
    taxTotal: formatMoney(toDecimal(inv.cgstTotal).plus(inv.sgstTotal).plus(inv.igstTotal)),
    transportCharges: formatMoney(inv.transportCharges),
    loadingCharges: formatMoney(inv.loadingCharges),
    juteBoriCharges: formatMoney(inv.juteBoriCharges),
    otherCharges: formatMoney(inv.otherCharges),
    chargesTotal: formatMoney(inv.chargesTotal),
    roundOff: toDecimal(inv.roundOff).toFixed(2),
    grandTotal: formatMoney(inv.grandTotal),
    returnedAmount: formatMoney(returnedTotalD),
    effectiveTotal: formatMoney(effectiveTotalD),
    amountInWords: amountInWordsIndia(inv.grandTotal),
    receivedAmount: formatMoney(inv.receivedAmount),
    balanceAmount: formatMoney(effectiveBalanceD),
    paymentStatus: inv.paymentStatus,
    vehicleNumber: inv.vehicleNumber,
    remarks: inv.remarks,
    journalEntryId: inv.journalEntryId,
    journalEntry: inv.journalEntry
      ? {
          ...inv.journalEntry,
          entryDate: formatCalendarDate(inv.journalEntry.entryDate),
          totalAmount: formatMoney(inv.journalEntry.totalAmount),
        }
      : null,
    dispatchDocumentId: inv.dispatchDocumentId,
    dispatchDocument: inv.dispatchDocument || null,
    pdfAttachmentId: inv.pdfAttachmentId,
    creditLimitOverrideById: inv.creditLimitOverrideById,
    creditLimitOverrideBy: inv.creditLimitOverrideBy || null,
    creditLimitOverrideReason: inv.creditLimitOverrideReason,
    stockWarning: inv.stockWarning,
    createdById: inv.createdById,
    createdBy: inv.createdBy || null,
    updatedById: inv.updatedById,
    updatedBy: inv.updatedBy || null,
    submittedById: inv.submittedById,
    submittedBy: inv.submittedBy || null,
    submittedAt: inv.submittedAt,
    approvedById: inv.approvedById,
    approvedBy: inv.approvedBy || null,
    approvedAt: inv.approvedAt,
    cancelledById: inv.cancelledById,
    cancelledBy: inv.cancelledBy || null,
    cancelledAt: inv.cancelledAt,
    cancelReason: inv.cancelReason,
    version: inv.version,
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
    ...(inv.lines !== undefined
      ? {
          lines: (inv.lines || []).map((l) => {
            const origQty = toDecimal(l.quantity || 0);
            const origWt = toDecimal(l.quantityKg || 0);
            const origTotal = toDecimal(l.lineTotal || 0);
            const retQty = retQtyByLine.get(l.id) || new Decimal(0);
            const retWt = retWtByLine.get(l.id) || new Decimal(0);
            const retTotal = retTotalByLine.get(l.id) || new Decimal(0);
            const effQty = Decimal.max(0, origQty.minus(retQty));
            const effWt = Decimal.max(0, origWt.minus(retWt));
            const effTotal = Decimal.max(0, origTotal.minus(retTotal));
            return {
              id: l.id,
              lineNo: l.lineNo,
              productId: l.productId,
              product: l.product || null,
              productName: l.productName,
              hsnCode: l.hsnCode,
              warehouseId: l.warehouseId,
              warehouse: l.warehouse || null,
              quantity: String(l.quantity),
              returnedQuantity: String(retQty),
              effectiveQuantity: String(effQty),
              unit: l.unit,
              bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? String(l.bagWeightKg) : null,
              quantityKg: String(l.quantityKg),
              returnedWeightKg: String(retWt),
              effectiveWeightKg: String(effWt),
              rate: formatMoney(l.rate),
              discountPercent: toDecimal(l.discountPercent).toFixed(2),
              discountAmount: formatMoney(l.discountAmount),
              taxableAmount: formatMoney(l.taxableAmount),
              gstRate: toDecimal(l.gstRate).toFixed(2),
              cgstAmount: formatMoney(l.cgstAmount),
              sgstAmount: formatMoney(l.sgstAmount),
              igstAmount: formatMoney(l.igstAmount),
              lineTotal: formatMoney(l.lineTotal),
              returnedAmount: formatMoney(retTotal),
              effectiveLineTotal: formatMoney(effTotal),
              isFullyReturned: retQty.gt(0) && effQty.lte(0),
              returnVouchers: retRefsByLine.get(l.id) || [],
              remarks: l.remarks,
            };
          }),
        }
      : {}),
    ...(inv.shareLinks !== undefined ? { shareLinks: inv.shareLinks } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
    ...(extra.attachments !== undefined ? { attachments: extra.attachments } : {}),
    ...(extra.payments !== undefined ? { payments: extra.payments } : {}),
    ...(extra.warnings !== undefined ? { warnings: extra.warnings } : {}),
  };
}

async function loadSalesRuntimeSettings(tx) {
  const rows = await tx.appSetting.findMany({
    where: { key: { in: ['company', 'operations', 'sales', 'finance'] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    company: { ...DEFAULT_SETTINGS.company, ...(map.company || {}) },
    operations: { ...DEFAULT_SETTINGS.operations, ...(map.operations || {}) },
    sales: { ...DEFAULT_SETTINGS.sales, ...(map.sales || {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(map.finance || {}) },
  };
}

async function prepareAndCalculateInvoice(tx, payload, settings) {
  const customer = await tx.party.findUnique({ where: { id: payload.customerId } });
  if (!customer || customer.type !== 'CUSTOMER' || !customer.isActive) {
    throw new AppError('VALIDATION_ERROR', 'Valid active CUSTOMER is required', [
      { field: 'customerId', message: 'Customer not found, inactive, or wrong party type' },
    ]);
  }

  const rawLines = payload.lines || [];
  const productIds = [...new Set(rawLines.map((l) => l.productId).filter(Boolean))];
  const warehouseIds = [...new Set(rawLines.map((l) => l.warehouseId || payload.warehouseId).filter(Boolean))];

  const [products, warehouses] = await Promise.all([
    tx.product.findMany({ where: { id: { in: productIds } } }),
    tx.warehouse.findMany({ where: { id: { in: warehouseIds } } }),
  ]);

  const prodMap = new Map(products.map((p) => [p.id, p]));
  const whMap = new Map(warehouses.map((w) => [w.id, w]));

  const defaultBagWt = settings.operations.bagWeightKg || 50;
  const enrichedLines = rawLines.map((raw, idx) => {
    const prod = prodMap.get(raw.productId);
    if (!prod || !prod.isActive) {
      throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: product not found or inactive`, [
        { field: `lines.${idx}.productId`, message: 'Valid active product is required' },
      ]);
    }
    const whId = raw.warehouseId || payload.warehouseId;
    const wh = whMap.get(whId);
    if (!wh || !wh.isActive) {
      throw new AppError('VALIDATION_ERROR', `Line ${idx + 1}: warehouse not found or inactive`, [
        { field: `lines.${idx}.warehouseId`, message: 'Valid active warehouse is required' },
      ]);
    }

    const bagWt = raw.bagWeightKg !== undefined && raw.bagWeightKg !== null && raw.bagWeightKg !== ''
      ? raw.bagWeightKg
      : (prod.bagWeightKg !== null && prod.bagWeightKg !== undefined ? String(prod.bagWeightKg) : String(defaultBagWt));

    return {
      ...raw,
      productId: prod.id,
      productName: raw.productName || prod.name,
      hsnCode: raw.hsnCode !== undefined ? raw.hsnCode : (prod.hsnCode || null),
      warehouseId: wh.id,
      unit: raw.unit || prod.unit || 'QUINTAL',
      bagWeightKg: bagWt,
      gstRate: raw.gstRate !== undefined && raw.gstRate !== null && raw.gstRate !== ''
        ? raw.gstRate
        : (prod.gstRate !== null && prod.gstRate !== undefined ? String(prod.gstRate) : '0.00'),
    };
  });

  const customerGstin = payload.customerGstin !== undefined ? payload.customerGstin : customer.gstin;
  const billingAddress = payload.billingAddress !== undefined ? payload.billingAddress : (customer.billingAddress || customer.addressLine1 || null);
  const shippingAddress = payload.shippingAddress !== undefined ? payload.shippingAddress : (customer.shippingAddress || billingAddress);

  const calc = calculateSalesDocument(
    {
      ...payload,
      customerGstin,
      customerStateCode: customer.stateCode,
      customerState: customer.state,
      shippingAddress,
      lines: enrichedLines,
    },
    {
      gstScheme: settings.company.gstScheme || 'REGULAR',
      companyStateCode: settings.company.stateCode || '27',
      chargesTaxable: Boolean(settings.sales.chargesTaxable),
      roundGrandTotalToRupee: settings.sales.roundGrandTotalToRupee !== false,
    }
  );

  return {
    customer,
    customerGstin: customerGstin || null,
    billingAddress,
    shippingAddress,
    calc,
  };
}

/**
 * Computes customer ledger control balance + pending invoices exposure and enforces creditLimit.
 */
async function checkCustomerCreditLimit(
  tx,
  {
    customer,
    invoiceId,
    invoiceGrandTotal,
    overrideCreditLimit = false,
    overrideReason = null,
    canOverridePermission = false,
    actorUserId,
    ip = null,
    requestId = null,
  }
) {
  if (customer.creditLimit === null || customer.creditLimit === undefined) {
    return { exceeded: false, overridden: false };
  }
  const limitD = toDecimal(customer.creditLimit).toDecimalPlaces(2);
  if (!limitD.gt(0)) {
    return { exceeded: false, overridden: false };
  }

  const debtorsAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS);
  const ledgerRows = await tx.$queryRaw`
    SELECT COALESCE(SUM(jl."debit" - jl."credit"), 0) AS "netDr"
    FROM "journal_lines" jl
    WHERE jl."account_id" = ${debtorsAcc.id}::uuid
      AND jl."party_id" = ${customer.id}::uuid
  `;
  const currentLedgerD = toDecimal(ledgerRows[0]?.netDr || 0).toDecimalPlaces(2);

  const pendingAgg = await tx.salesInvoice.aggregate({
    where: {
      customerId: customer.id,
      status: 'PENDING_APPROVAL',
      ...(invoiceId ? { id: { not: invoiceId } } : {}),
    },
    _sum: { grandTotal: true },
  });
  const pendingD = toDecimal(pendingAgg._sum.grandTotal || 0).toDecimalPlaces(2);
  const thisD = toDecimal(invoiceGrandTotal).toDecimalPlaces(2);
  const projectedD = currentLedgerD.plus(pendingD).plus(thisD).toDecimalPlaces(2);

  if (!projectedD.gt(limitD)) {
    return {
      exceeded: false,
      overridden: false,
      numbers: {
        creditLimit: formatMoney(limitD),
        currentLedgerBalance: formatMoney(currentLedgerD),
        pendingInvoicesTotal: formatMoney(pendingD),
        invoiceTotal: formatMoney(thisD),
        projectedExposure: formatMoney(projectedD),
      },
    };
  }

  const numbers = {
    creditLimit: formatMoney(limitD),
    currentLedgerBalance: formatMoney(currentLedgerD),
    pendingInvoicesTotal: formatMoney(pendingD),
    invoiceTotal: formatMoney(thisD),
    projectedExposure: formatMoney(projectedD),
  };

  if (overrideCreditLimit) {
    if (!canOverridePermission) {
      throw new AppError('FORBIDDEN', 'Missing permission sales.creditlimit.override to override credit limit');
    }
    const cleanReason = typeof overrideReason === 'string' ? overrideReason.trim() : '';
    if (cleanReason.length < 3) {
      throw new AppError('VALIDATION_ERROR', 'overrideReason (min 3 chars) is required when overriding credit limit', [
        { field: 'overrideReason', message: 'Provide reason for credit limit override' },
      ]);
    }

    await tx.salesInvoice.update({
      where: { id: invoiceId },
      data: {
        creditLimitOverrideById: actorUserId,
        creditLimitOverrideReason: cleanReason,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'CREDIT_LIMIT_OVERRIDDEN',
      entityType: 'sales_invoice',
      entityId: invoiceId,
      after: { customerId: customer.id, ...numbers, reason: cleanReason },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.CREDIT_LIMIT_OVERRIDDEN,
      entityType: 'SALES_INVOICE',
      entityId: invoiceId,
      payload: {
        customerId: customer.id,
        customerName: customer.name,
        overriddenById: actorUserId,
        reason: cleanReason,
        ...numbers,
      },
    });

    return { exceeded: true, overridden: true, numbers };
  }

  // Persist CREDIT_LIMIT_EXCEEDED event independently so throwing below still leaves audit trace
  await emitDomainEvent(prisma, {
    type: DOMAIN_EVENT_TYPES.CREDIT_LIMIT_EXCEEDED,
    entityType: 'SALES_INVOICE',
    entityId: invoiceId,
    payload: {
      customerId: customer.id,
      customerName: customer.name,
      attemptedById: actorUserId,
      ...numbers,
    },
  });

  throw new AppError(
    'CREDIT_LIMIT_EXCEEDED',
    `Customer credit limit ₹${numbers.creditLimit} exceeded: projected exposure ₹${numbers.projectedExposure}`,
    null,
    null,
    numbers
  );
}

async function fetchFullInvoice(tx, id) {
  const client = tx || prisma;
  const inv = await client.salesInvoice.findUnique({
    where: { id },
    include: INVOICE_DETAIL_INCLUDE,
  });
  if (!inv) {
    throw new AppError('NOT_FOUND', 'Sales invoice not found');
  }

  const [approvalHistory, attachments, settlements] = await Promise.all([
    getApprovalHistoryForEntity('SALES_INVOICE', id, client),
    financeAttachmentService.listAttachmentsForOwner(client, 'SALES_INVOICE', id),
    client.settlement.findMany({
      where: { targetType: 'SALES_INVOICE', targetId: id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  // Enrich allocated payments (receipts, credit notes, sales returns) with payment details + receipt attachments
  const receiptIds = settlements.filter((s) => s.sourceType === 'RECEIPT').map((s) => s.sourceId);
  let receiptMap = new Map();
  let receiptAttMap = new Map();
  if (receiptIds.length > 0) {
    const recs = await client.receipt.findMany({
      where: { id: { in: receiptIds } },
      select: {
        id: true,
        receiptNumber: true,
        receiptDate: true,
        receivedAmount: true,
        paymentMode: true,
        companyBankAccountId: true,
        transactionId: true,
        rrn: true,
        utr: true,
        transactionDate: true,
        instrumentNumber: true,
        reconciliationStatus: true,
        status: true,
      },
    });
    receiptMap = new Map(recs.map((r) => [r.id, r]));
    receiptAttMap = await financeAttachmentService.listAttachmentsMapForOwners(client, 'RECEIPT', receiptIds);
  }

  const payments = settlements.map((s) => {
    const rec = s.sourceType === 'RECEIPT' ? receiptMap.get(s.sourceId) : null;
    return {
      settlementId: s.id,
      sourceType: s.sourceType,
      sourceId: s.sourceId,
      allocatedAmount: formatMoney(s.amount),
      allocatedAt: s.createdAt,
      ...(rec
        ? {
            receiptNumber: rec.receiptNumber,
            receiptDate: formatCalendarDate(rec.receiptDate),
            receivedAmount: formatMoney(rec.receivedAmount),
            paymentMode: rec.paymentMode,
            companyBankAccountId: rec.companyBankAccountId,
            transactionId: rec.transactionId,
            rrn: rec.rrn,
            utr: rec.utr,
            transactionDate: formatCalendarDate(rec.transactionDate),
            instrumentNumber: rec.instrumentNumber,
            reconciliationStatus: rec.reconciliationStatus,
            status: rec.status,
            attachments: receiptAttMap.get(rec.id) || [],
          }
        : {}),
    };
  });

  return serializeSalesInvoice(inv, { approvalHistory, attachments, payments });
}

async function calculateDryRun(payload) {
  return prisma.$transaction(async (tx) => {
    const settings = await loadSalesRuntimeSettings(tx);
    const { calc } = await prepareAndCalculateInvoice(tx, payload, settings);
    return calc;
  });
}

async function createSalesInvoice(data, { actorUserId, ip = null, requestId = null }) {
  const createdId = await prisma.$transaction(async (tx) => {
    const settings = await loadSalesRuntimeSettings(tx);
    const parsedDate = parseCalendarDate(data.invoiceDate);
    if (!parsedDate) {
      throw new AppError('VALIDATION_ERROR', 'invoiceDate must be YYYY-MM-DD');
    }
    if (!settings.sales.allowFutureDate && data.invoiceDate > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'invoiceDate cannot be in the future', [
        { field: 'invoiceDate', message: 'Future invoice dates are disabled' },
      ]);
    }
    await resolveOpenFinancialYearAndCheckLock(tx, data.invoiceDate);

    const { customer, customerGstin, billingAddress, shippingAddress, calc } = await prepareAndCalculateInvoice(
      tx,
      data,
      settings
    );

    const dueDateParsed = data.dueDate
      ? parseCalendarDate(data.dueDate)
      : addCalendarDays(data.invoiceDate, customer.paymentTermsDays || 0);
    if (!dueDateParsed) {
      throw new AppError('VALIDATION_ERROR', 'Invalid dueDate (YYYY-MM-DD)');
    }

    // Duplicate invoice guard within configured window
    const windowMins = Number(settings.sales.duplicateWindowMinutes ?? 10);
    if (windowMins > 0 && !data.confirmDuplicate) {
      const cutoff = new Date(Date.now() - windowMins * 60000);
      const candidates = await tx.salesInvoice.findMany({
        where: {
          customerId: customer.id,
          invoiceDate: parsedDate,
          grandTotal: calc.grandTotal,
          status: { not: 'CANCELLED' },
          createdAt: { gte: cutoff },
        },
        include: { lines: { orderBy: { lineNo: 'asc' }, select: { productId: true, quantity: true } } },
        take: 5,
      });

      const incomingSig = calc.lines.map((l) => `${l.productId}:${l.quantity}`).join('|');
      const dupMatch = candidates.find(
        (c) => c.lines.map((l) => `${l.productId}:${l.quantity}`).join('|') === incomingSig
      );
      if (dupMatch) {
        throw new AppError(
          'DUPLICATE_SUSPECTED',
          `A matching invoice (${dupMatch.invoiceNumber || dupMatch.id}) for ₹${calc.grandTotal} was created recently`,
          null,
          null,
          { existingInvoiceId: dupMatch.id, invoiceNumber: dupMatch.invoiceNumber }
        );
      }
    }

    const inv = await tx.salesInvoice.create({
      data: {
        invoiceNumber: null,
        invoiceDate: parsedDate,
        dueDate: dueDateParsed,
        customerId: customer.id,
        billingAddress,
        shippingAddress,
        customerGstin,
        placeOfSupplyState: calc.placeOfSupplyState,
        supplyType: calc.supplyType,
        documentTitle: calc.documentTitle,
        status: 'DRAFT',
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        transportCharges: calc.transportCharges,
        loadingCharges: calc.loadingCharges,
        juteBoriCharges: calc.juteBoriCharges,
        otherCharges: calc.otherCharges,
        chargesTotal: calc.chargesTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
        receivedAmount: '0.00',
        balanceAmount: calc.grandTotal,
        paymentStatus: 'UNPAID',
        vehicleNumber: data.vehicleNumber ? String(data.vehicleNumber).trim().toUpperCase() : null,
        remarks: data.remarks ? String(data.remarks).trim() : null,
        createdById: actorUserId,
        updatedById: actorUserId,
        lines: {
          create: calc.lines.map((l) => ({
            lineNo: l.lineNo,
            productId: l.productId,
            productName: l.productName,
            hsnCode: l.hsnCode,
            warehouseId: l.warehouseId,
            quantity: l.quantity,
            unit: l.unit,
            bagWeightKg: l.bagWeightKg,
            quantityKg: l.quantityKg,
            rate: l.rate,
            discountPercent: l.discountPercent,
            discountAmount: l.discountAmount,
            taxableAmount: l.taxableAmount,
            gstRate: l.gstRate,
            cgstAmount: l.cgstAmount,
            sgstAmount: l.sgstAmount,
            igstAmount: l.igstAmount,
            lineTotal: l.lineTotal,
            remarks: l.remarks,
          })),
        },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_INVOICE_CREATED',
      entityType: 'sales_invoice',
      entityId: inv.id,
      after: { customerId: customer.id, grandTotal: calc.grandTotal, supplyType: calc.supplyType },
      ip,
      requestId,
    });

    return inv.id;
  }, TX_OPTS);

  const inv = await fetchFullInvoice(prisma, createdId);
  const finCfg = await loadFinanceGuardSettings(prisma);
  const freightPlusLoading = toDecimal(inv.transportCharges || 0).plus(toDecimal(inv.loadingCharges || 0));
  const flWarn = checkFreightLoadingRatio({
    goodsSubtotal: inv.taxableTotal || inv.subtotal,
    freightAndLoadingAmount: freightPlusLoading,
    maxPercent: finCfg.freightLoadingWarningPercent ?? 20,
  });
  return flWarn ? { ...inv, warnings: [...(inv.warnings || []), flWarn] } : inv;
}

async function listSalesInvoices(query = {}, { actorUserId, canViewAll = true } = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};

  if (!canViewAll) {
    where.createdById = actorUserId;
  } else if (query.createdById) {
    where.createdById = query.createdById;
  }

  if (query.customerId) where.customerId = query.customerId;
  if (query.status) where.status = query.status;
  if (query.paymentStatus) where.paymentStatus = query.paymentStatus;

  if (query.from || query.to) {
    where.invoiceDate = {};
    if (query.from) where.invoiceDate.gte = parseCalendarDate(query.from);
    if (query.to) where.invoiceDate.lte = parseCalendarDate(query.to);
  }
  if (query.minAmount || query.maxAmount) {
    where.grandTotal = {};
    if (query.minAmount) where.grandTotal.gte = formatMoney(query.minAmount);
    if (query.maxAmount) where.grandTotal.lte = formatMoney(query.maxAmount);
  }
  if (String(query.overdueOnly) === 'true') {
    where.status = 'APPROVED';
    where.balanceAmount = { gt: '0.00' };
    where.dueDate = { lt: parseCalendarDate(getTodayIstDateString()) };
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { invoiceNumber: { contains: term, mode: 'insensitive' } },
      { vehicleNumber: { contains: term, mode: 'insensitive' } },
      { customer: { name: { contains: term, mode: 'insensitive' } } },
      { customer: { code: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.salesInvoice.findMany({
      where,
      include: INVOICE_LIST_INCLUDE,
      orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.salesInvoice.count({ where }),
  ]);

  return {
    items: rows.map((r) => serializeSalesInvoice(r)),
    total,
    page,
    pageSize,
  };
}

async function getSalesInvoiceById(id, { actorUserId, canViewAll = true } = {}) {
  const full = await fetchFullInvoice(prisma, id);
  if (!canViewAll && full.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only view sales invoices you created');
  }
  return full;
}

async function updateSalesInvoice(id, data, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "sales_invoices" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.salesInvoice.findUnique({
      where: { id },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Sales invoice not found');
    }
    if (!canViewAll && existing.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only update sales invoices you created');
    }
    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot edit invoice in status ${existing.status}`);
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('VERSION_CONFLICT', 'Sales invoice was modified concurrently; refresh and retry');
    }

    const settings = await loadSalesRuntimeSettings(tx);
    const nextDateStr = data.invoiceDate || formatCalendarDate(existing.invoiceDate);
    const parsedDate = parseCalendarDate(nextDateStr);
    if (!parsedDate) {
      throw new AppError('VALIDATION_ERROR', 'invoiceDate must be YYYY-MM-DD');
    }
    if (!settings.sales.allowFutureDate && nextDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'invoiceDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, nextDateStr);

    const mergedInput = {
      customerId: data.customerId || existing.customerId,
      invoiceDate: nextDateStr,
      billingAddress: data.billingAddress !== undefined ? data.billingAddress : existing.billingAddress,
      shippingAddress: data.shippingAddress !== undefined ? data.shippingAddress : existing.shippingAddress,
      customerGstin: data.customerGstin !== undefined ? data.customerGstin : existing.customerGstin,
      placeOfSupplyState: data.placeOfSupplyState !== undefined ? data.placeOfSupplyState : existing.placeOfSupplyState,
      transportCharges: data.transportCharges !== undefined ? data.transportCharges : String(existing.transportCharges),
      loadingCharges: data.loadingCharges !== undefined ? data.loadingCharges : String(existing.loadingCharges),
      juteBoriCharges: data.juteBoriCharges !== undefined ? data.juteBoriCharges : String(existing.juteBoriCharges),
      otherCharges: data.otherCharges !== undefined ? data.otherCharges : String(existing.otherCharges),
      lines: data.lines || existing.lines.map((l) => ({
        productId: l.productId,
        warehouseId: l.warehouseId,
        quantity: String(l.quantity),
        unit: l.unit,
        bagWeightKg: l.bagWeightKg !== null ? String(l.bagWeightKg) : null,
        rate: String(l.rate),
        discountPercent: String(l.discountPercent),
        gstRate: String(l.gstRate),
        hsnCode: l.hsnCode,
        remarks: l.remarks,
      })),
      clientTotals: data.clientTotals,
    };

    const { customer, customerGstin, billingAddress, shippingAddress, calc } = await prepareAndCalculateInvoice(
      tx,
      mergedInput,
      settings
    );

    const dueDateParsed = data.dueDate !== undefined
      ? parseCalendarDate(data.dueDate)
      : (data.invoiceDate || data.customerId ? addCalendarDays(nextDateStr, customer.paymentTermsDays || 0) : existing.dueDate);

    await tx.salesInvoiceLine.deleteMany({ where: { invoiceId: id } });
    await tx.salesInvoice.update({
      where: { id },
      data: {
        invoiceDate: parsedDate,
        dueDate: dueDateParsed,
        customerId: customer.id,
        billingAddress,
        shippingAddress,
        customerGstin,
        placeOfSupplyState: calc.placeOfSupplyState,
        supplyType: calc.supplyType,
        documentTitle: calc.documentTitle,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        transportCharges: calc.transportCharges,
        loadingCharges: calc.loadingCharges,
        juteBoriCharges: calc.juteBoriCharges,
        otherCharges: calc.otherCharges,
        chargesTotal: calc.chargesTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
        balanceAmount: calc.grandTotal,
        vehicleNumber: data.vehicleNumber !== undefined
          ? (data.vehicleNumber ? String(data.vehicleNumber).trim().toUpperCase() : null)
          : existing.vehicleNumber,
        remarks: data.remarks !== undefined ? (data.remarks ? String(data.remarks).trim() : null) : existing.remarks,
        updatedById: actorUserId,
        version: { increment: 1 },
        lines: {
          create: calc.lines.map((l) => ({
            lineNo: l.lineNo,
            productId: l.productId,
            productName: l.productName,
            hsnCode: l.hsnCode,
            warehouseId: l.warehouseId,
            quantity: l.quantity,
            unit: l.unit,
            bagWeightKg: l.bagWeightKg,
            quantityKg: l.quantityKg,
            rate: l.rate,
            discountPercent: l.discountPercent,
            discountAmount: l.discountAmount,
            taxableAmount: l.taxableAmount,
            gstRate: l.gstRate,
            cgstAmount: l.cgstAmount,
            sgstAmount: l.sgstAmount,
            igstAmount: l.igstAmount,
            lineTotal: l.lineTotal,
            remarks: l.remarks,
          })),
        },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_INVOICE_UPDATED',
      entityType: 'sales_invoice',
      entityId: id,
      before: { grandTotal: formatMoney(existing.grandTotal) },
      after: { grandTotal: calc.grandTotal },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullInvoice(prisma, id);
}

async function submitSalesInvoice(
  id,
  body = {},
  { actorUserId, canViewAll = true, canOverrideCreditLimit = false, ip = null, requestId = null }
) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "sales_invoices" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const inv = await tx.salesInvoice.findUnique({
      where: { id },
      include: { customer: true, lines: true },
    });
    if (!inv) {
      throw new AppError('NOT_FOUND', 'Sales invoice not found');
    }
    if (!canViewAll && inv.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only submit sales invoices you created');
    }
    if (inv.status !== 'DRAFT' && inv.status !== 'RETURNED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit invoice in status ${inv.status}`);
    }
    if (!inv.customer || !inv.customer.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Customer is inactive');
    }

    const dateStr = formatCalendarDate(inv.invoiceDate);
    await resolveOpenFinancialYearAndCheckLock(tx, dateStr);

    await checkCustomerCreditLimit(tx, {
      customer: inv.customer,
      invoiceId: inv.id,
      invoiceGrandTotal: inv.grandTotal,
      overrideCreditLimit: Boolean(body.overrideCreditLimit),
      overrideReason: body.overrideReason,
      canOverridePermission: canOverrideCreditLimit,
      actorUserId,
      ip,
      requestId,
    });

    await tx.salesInvoice.update({
      where: { id },
      data: {
        status: 'PENDING_APPROVAL',
        submittedById: actorUserId,
        submittedAt: new Date(),
        version: { increment: 1 },
      },
    });

    await submitForApproval(
      tx,
      {
        entityType: 'SALES_INVOICE',
        entityId: id,
        amount: formatMoney(inv.grandTotal),
        requestedById: actorUserId,
        voucherNumber: null,
        eventPrefix: 'SALES_INVOICE',
        extraEventPayload: { customerId: inv.customerId, customerName: inv.customer.name },
        comment: body.comment || null,
      },
      { ip, requestId }
    );
  }, TX_OPTS);

  return fetchFullInvoice(prisma, id);
}

/**
 * Generates and saves an immutable INVOICE_PDF attachment inside caller tx on approval.
 */
async function storeImmutableInvoicePdfInTx(tx, { invoiceId, actorUserId }) {
  const fullInv = await tx.salesInvoice.findUnique({
    where: { id: invoiceId },
    include: INVOICE_DETAIL_INCLUDE,
  });
  const pdfBuffer = await generateInvoicePdfWithPrisma(fullInv, {
    pageSize: 'A4',
    watermarkDraft: false,
    tx,
  });

  const driver = getStorageDriver();
  const { storedKey, url = null } = await driver.save({
    buffer: pdfBuffer,
    ext: 'pdf',
    mimeType: 'application/pdf',
  });

  const fileSafeNumber = String(fullInv.invoiceNumber || invoiceId).replace(/[^\w-]+/g, '_');
  const attachment = await tx.attachment.create({
    data: {
      ownerType: 'SALES_INVOICE',
      ownerId: invoiceId,
      kind: 'INVOICE_PDF',
      originalName: `${fileSafeNumber}.pdf`,
      storedKey,
      url,
      mimeType: 'application/pdf',
      sizeBytes: pdfBuffer.length,
      checksum: sha256Hex(pdfBuffer),
      uploadedById: actorUserId,
    },
  });

  return attachment;
}

registerApprovalHandler('SALES_INVOICE', {
  approvePermission: 'sales.invoice.approve',

  onApproved: async (tx, { entityId, actorUserId, isAutoApproved = false }, context) => {
    await tx.$executeRaw`SELECT "id" FROM "sales_invoices" WHERE "id" = ${entityId}::uuid FOR UPDATE`;
    const inv = await tx.salesInvoice.findUnique({
      where: { id: entityId },
      include: { customer: true, lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!inv) {
      throw new AppError('NOT_FOUND', 'Sales invoice not found');
    }
    // Idempotent guard if approval handler is ever invoked twice
    if (inv.status === 'APPROVED') {
      return { invoiceNumber: inv.invoiceNumber, status: 'APPROVED' };
    }
    if (inv.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Invoice is in status ${inv.status}`);
    }

    const settings = await loadSalesRuntimeSettings(tx);
    const dateStr = formatCalendarDate(inv.invoiceDate);
    await resolveOpenFinancialYearAndCheckLock(tx, dateStr);

    // Re-check credit limit at approval unless already overridden by authorized user or overridden now
    if (!inv.creditLimitOverrideById) {
      await checkCustomerCreditLimit(tx, {
        customer: inv.customer,
        invoiceId: inv.id,
        invoiceGrandTotal: inv.grandTotal,
        overrideCreditLimit: Boolean(context.overrideCreditLimit),
        overrideReason: context.overrideReason,
        canOverridePermission: Boolean(context.canOverrideCreditLimit),
        actorUserId,
        ip: context.ip || null,
        requestId: context.requestId || null,
      });
    }

    // Assign gap-free INV number ONLY at approval
    const fyStartMonth = settings.operations.financialYearStartMonth || 4;
    const invoiceNumber = inv.invoiceNumber || (await nextVoucherNumber(tx, 'INV', inv.invoiceDate, fyStartMonth));

    // Create M5 DISPATCH stock document(s) inside same tx
    const dispatchResult = await createInvoiceDispatchesInTx(tx, {
      invoiceId: inv.id,
      invoiceNumber,
      invoiceDate: inv.invoiceDate,
      lines: inv.lines,
      actorUserId,
      stockCheckMode: settings.sales.stockCheck || 'BLOCK',
      ip: context.ip || null,
      requestId: context.requestId || null,
    });

    // Post accounting entry via M2 posting engine inside same tx
    const entryLines = buildSalesInvoicePostingLines({
      customerId: inv.customerId,
      taxableSalesAmount: formatMoney(inv.taxableTotal),
      freightAndLoadingCharges: formatMoney(inv.chargesTotal),
      cgstAmount: formatMoney(inv.cgstTotal),
      sgstAmount: formatMoney(inv.sgstTotal),
      igstAmount: formatMoney(inv.igstTotal),
      grandTotal: formatMoney(inv.grandTotal),
    });

    const journalEntry = await postingService.postEntry(
      tx,
      {
        postingKey: `SALES_INVOICE:${inv.id}:APPROVED`,
        entryDate: dateStr,
        voucherType: 'SALES_INVOICE',
        sourceType: 'SALES_INVOICE',
        sourceId: inv.id,
        sourceNumber: invoiceNumber,
        narration: `Sales Invoice ${invoiceNumber} - ${inv.customer.name}`,
        lines: entryLines,
        postedBy: actorUserId,
      },
      { isSystemCaller: true, ip: context.ip || null, requestId: context.requestId || null }
    );

    await tx.salesInvoice.update({
      where: { id: inv.id },
      data: {
        invoiceNumber,
        status: 'APPROVED',
        journalEntryId: journalEntry.id,
        dispatchDocumentId: dispatchResult.primaryDocumentId,
        stockWarning: dispatchResult.warning,
        receivedAmount: '0.00',
        balanceAmount: formatMoney(inv.grandTotal),
        paymentStatus: 'UNPAID',
        approvedById: isAutoApproved ? null : actorUserId,
        approvedAt: new Date(),
        version: { increment: 1 },
      },
    });

    // Automatically apply any unallocated customer advance receipts (FIFO) against this approved invoice
    let remainingInvD = toDecimal(inv.grandTotal || 0).toDecimalPlaces(2);
    let autoAppliedTotalD = new Decimal(0);
    const autoAppliedRefs = [];
    if (remainingInvD.gt(0)) {
      const advanceReceipts = await tx.receipt.findMany({
        where: {
          customerId: inv.customerId,
          status: 'APPROVED',
          unallocatedAmount: { gt: 0 },
        },
        orderBy: [{ receiptDate: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, receiptNumber: true, unallocatedAmount: true },
      });

      for (const rcpt of advanceReceipts) {
        if (remainingInvD.lte(0)) break;
        const availD = toDecimal(rcpt.unallocatedAmount || 0).toDecimalPlaces(2);
        if (availD.lte(0)) continue;
        const applyD = Decimal.min(remainingInvD, availD).toDecimalPlaces(2);
        await settlementService.allocate(tx, {
          sourceType: 'RECEIPT',
          sourceId: rcpt.id,
          targetType: 'SALES_INVOICE',
          targetId: inv.id,
          amount: formatMoney(applyD),
          actorUserId: isAutoApproved ? null : actorUserId,
        });
        remainingInvD = remainingInvD.minus(applyD).toDecimalPlaces(2);
        autoAppliedTotalD = autoAppliedTotalD.plus(applyD).toDecimalPlaces(2);
        autoAppliedRefs.push({
          receiptId: rcpt.id,
          receiptNumber: rcpt.receiptNumber,
          amount: formatMoney(applyD),
        });
      }

      if (autoAppliedTotalD.gt(0)) {
        await logActivity(tx, {
          userId: actorUserId,
          action: 'SALES_INVOICE_AUTO_ADVANCE_APPLIED',
          entityType: 'sales_invoice',
          entityId: inv.id,
          after: {
            invoiceNumber,
            autoAppliedTotal: formatMoney(autoAppliedTotalD),
            remainingBalance: formatMoney(remainingInvD),
            receipts: autoAppliedRefs,
          },
          ip: context?.ip || null,
          requestId: context?.requestId || null,
        });
      }
    }

    // Do not auto-attach a default INVOICE_PDF on approval; PDFs are generated on demand when downloaded/shared.
    return {
      invoiceNumber,
      journalEntryId: journalEntry.id,
      pdfAttachmentId: null,
      status: 'APPROVED',
      autoAdvanceApplied: formatMoney(autoAppliedTotalD),
    };
  },

  onRejected: async (tx, { entityId }) => {
    await tx.salesInvoice.update({
      where: { id: entityId },
      data: { status: 'REJECTED', version: { increment: 1 } },
    });
  },

  onReturned: async (tx, { entityId }) => {
    await tx.salesInvoice.update({
      where: { id: entityId },
      data: { status: 'RETURNED', version: { increment: 1 } },
    });
  },

  getSummariesMap: async (ids) => {
    if (!ids || ids.length === 0) return new Map();
    const rows = await prisma.salesInvoice.findMany({
      where: { id: { in: ids } },
      include: { customer: { select: { name: true, code: true } } },
    });
    return new Map(
      rows.map((inv) => [
        inv.id,
        {
          id: inv.id,
          voucherNumber: inv.invoiceNumber || `DRAFT-${inv.id.slice(0, 8)}`,
          invoiceDate: formatCalendarDate(inv.invoiceDate),
          customerId: inv.customerId,
          customerName: inv.customer?.name || null,
          grandTotal: formatMoney(inv.grandTotal),
          status: inv.status,
          createdById: inv.createdById,
        },
      ])
    );
  },
});

async function actOnSalesInvoice(
  id,
  { action, comment = null, expectedLevelNo = null, overrideCreditLimit = false, overrideReason = null },
  { actorUserId, canOverrideCreditLimit = false, ip = null, requestId = null }
) {
  await prisma.$transaction(async (tx) => {
    const inv = await tx.salesInvoice.findUnique({
      where: { id },
      include: { customer: { select: { name: true } } },
    });
    if (!inv) {
      throw new AppError('NOT_FOUND', 'Sales invoice not found');
    }
    if (inv.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot ${action.toLowerCase()} invoice in status ${inv.status}`);
    }

    await actOnApproval(
      tx,
      {
        entityType: 'SALES_INVOICE',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: inv.createdById,
        voucherNumber: inv.invoiceNumber,
        eventPrefix: 'SALES_INVOICE',
        extraEventPayload: {
          customerId: inv.customerId,
          customerName: inv.customer?.name || null,
          grandTotal: formatMoney(inv.grandTotal),
        },
      },
      { ip, requestId, expectedLevelNo, overrideCreditLimit, overrideReason, canOverrideCreditLimit }
    );
  }, TX_OPTS);

  return fetchFullInvoice(prisma, id);
}

async function cancelSalesInvoice(
  id,
  { reason, reversalDate = null },
  { actorUserId, canCancelApproved = false, canViewAll = true, ip = null, requestId = null }
) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason (min 3 chars) is required' },
    ]);
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "sales_invoices" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const inv = await tx.salesInvoice.findUnique({ where: { id } });
    if (!inv) {
      throw new AppError('NOT_FOUND', 'Sales invoice not found');
    }
    if (inv.status === 'CANCELLED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Sales invoice is already cancelled');
    }
    if (inv.status === 'REJECTED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Rejected sales invoices cannot be cancelled');
    }

    if (inv.status === 'DRAFT' || inv.status === 'RETURNED') {
      if (!canViewAll && inv.createdById !== actorUserId) {
        throw new AppError('FORBIDDEN', 'You can only cancel drafts you created');
      }
      await tx.salesInvoice.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorUserId,
          cancelledAt: new Date(),
          cancelReason: trimmedReason,
          version: { increment: 1 },
        },
      });
      await logActivity(tx, {
        userId: actorUserId,
        action: 'SALES_INVOICE_CANCELLED',
        entityType: 'sales_invoice',
        entityId: id,
        before: { status: inv.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });
      return;
    }

    if (inv.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel invoice in status ${inv.status}; reject or return pending approval first`);
    }

    if (!canCancelApproved) {
      throw new AppError('FORBIDDEN', 'Missing permission sales.invoice.cancel to cancel an approved invoice');
    }

    // Refuse if active settlements exist
    const activeSettlements = await tx.settlement.count({
      where: { targetType: 'SALES_INVOICE', targetId: id, status: 'ACTIVE' },
    });
    if (activeSettlements > 0) {
      throw new AppError('INVOICE_HAS_RECEIPTS', 'Cannot cancel invoice with active receipts or settlements; reverse allocations first');
    }

    // Refuse if approved sales returns or notes reference this invoice (Part B tables when present)
    if (typeof tx.salesReturn?.count === 'function') {
      const activeReturns = await tx.salesReturn.count({
        where: { invoiceId: id, status: 'APPROVED' },
      });
      if (activeReturns > 0) {
        throw new AppError('INVOICE_HAS_RETURNS_OR_NOTES', 'Cannot cancel invoice with approved sales returns');
      }
    }
    if (typeof tx.adjustmentNote?.count === 'function') {
      const activeNotes = await tx.adjustmentNote.count({
        where: { referenceType: 'SALES_INVOICE', referenceId: id, status: 'APPROVED' },
      });
      if (activeNotes > 0) {
        throw new AppError('INVOICE_HAS_RETURNS_OR_NOTES', 'Cannot cancel invoice with approved credit or debit notes');
      }
    }

    const revDateStr = reversalDate || formatCalendarDate(inv.invoiceDate);
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    if (inv.journalEntryId) {
      await postingService.reverseEntry(
        tx,
        {
          entryId: inv.journalEntryId,
          reversalDate: revDateStr,
          reason: `Cancel ${inv.invoiceNumber}: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        { ip, requestId }
      );
    }

    await reverseInvoiceDispatchesInTx(tx, {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      dispatchDocumentId: inv.dispatchDocumentId,
      reason: trimmedReason,
      reversalDate: revDateStr,
      actorUserId,
      ip,
      requestId,
    });

    await tx.salesInvoice.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        balanceAmount: '0.00',
        cancelledById: actorUserId,
        cancelledAt: new Date(),
        cancelReason: trimmedReason,
        version: { increment: 1 },
      },
    });

    // Revoke any outstanding share links cleanly upon invoice cancellation
    await tx.salesInvoiceShareLink.updateMany({
      where: { invoiceId: id, isRevoked: false },
      data: { isRevoked: true, revokedAt: new Date(), revokedById: actorUserId },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_INVOICE_CANCELLED',
      entityType: 'sales_invoice',
      entityId: id,
      before: { status: 'APPROVED', invoiceNumber: inv.invoiceNumber },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.SALES_INVOICE_CANCELLED,
      entityType: 'SALES_INVOICE',
      entityId: id,
      payload: {
        invoiceNumber: inv.invoiceNumber,
        customerId: inv.customerId,
        reason: trimmedReason,
        cancelledById: actorUserId,
      },
    });
  }, TX_OPTS);

  return fetchFullInvoice(prisma, id);
}

async function cloneSalesInvoice(id, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const source = await prisma.salesInvoice.findUnique({
    where: { id },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!source) {
    throw new AppError('NOT_FOUND', 'Sales invoice not found');
  }
  if (!canViewAll && source.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only clone sales invoices you created');
  }

  return createSalesInvoice(
    {
      customerId: source.customerId,
      invoiceDate: getTodayIstDateString(),
      billingAddress: source.billingAddress,
      shippingAddress: source.shippingAddress,
      customerGstin: source.customerGstin,
      placeOfSupplyState: source.placeOfSupplyState,
      transportCharges: String(source.transportCharges),
      loadingCharges: String(source.loadingCharges),
      juteBoriCharges: String(source.juteBoriCharges),
      otherCharges: String(source.otherCharges),
      vehicleNumber: source.vehicleNumber,
      remarks: source.remarks,
      confirmDuplicate: true,
      lines: source.lines.map((l) => ({
        productId: l.productId,
        warehouseId: l.warehouseId,
        quantity: String(l.quantity),
        unit: l.unit,
        bagWeightKg: l.bagWeightKg !== null ? String(l.bagWeightKg) : null,
        rate: String(l.rate),
        discountPercent: String(l.discountPercent),
        gstRate: String(l.gstRate),
        hsnCode: l.hsnCode,
        remarks: l.remarks,
      })),
    },
    { actorUserId, ip, requestId }
  );
}

async function getInvoicePdfBufferForDownload(id, { pageSize = 'A4', actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const inv = await prisma.salesInvoice.findUnique({
    where: { id },
    include: INVOICE_DETAIL_INCLUDE,
  });
  if (!inv) {
    throw new AppError('NOT_FOUND', 'Sales invoice not found');
  }
  if (!canViewAll && inv.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only download PDF for invoices you created');
  }

  const normalizedSize = String(pageSize || 'A4').toUpperCase();
  const safeName = String(inv.invoiceNumber || `DRAFT-${inv.id.slice(0, 8)}`).replace(/[^\w-]+/g, '_');

  let buffer;
  // Approved invoices serve stored immutable PDF copy for A4 (exact byte-identical match on every download)
  if (inv.status === 'APPROVED' && inv.pdfAttachmentId && normalizedSize === 'A4') {
    const att = await prisma.attachment.findFirst({
      where: { id: inv.pdfAttachmentId, deletedAt: null },
    });
    if (att) {
      const driver = getStorageDriver();
      buffer = await driver.readBuffer(att.storedKey, att.mimeType);
    }
  }

  if (!buffer) {
    buffer = await generateInvoicePdfWithPrisma(inv, {
      pageSize: normalizedSize,
      watermarkDraft: inv.status !== 'APPROVED',
    });
  }

  await logActivity(prisma, {
    userId: actorUserId,
    action: 'SALES_INVOICE_PDF_DOWNLOADED',
    entityType: 'sales_invoice',
    entityId: id,
    after: { pageSize: normalizedSize, status: inv.status },
    ip,
    requestId,
  });

  return {
    buffer,
    fileName: `${safeName}.pdf`,
  };
}

async function createShareLink(
  id,
  { expiresInDays = null, maxDownloads = null } = {},
  { actorUserId, canViewAll = true, publicBaseUrl = '', ip = null, requestId = null }
) {
  return prisma.$transaction(async (tx) => {
    const inv = await tx.salesInvoice.findUnique({
      where: { id },
      include: { customer: { select: { name: true, email: true } } },
    });
    if (!inv) {
      throw new AppError('NOT_FOUND', 'Sales invoice not found');
    }
    if (!canViewAll && inv.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only share sales invoices you created');
    }
    if (inv.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Only APPROVED invoices can be shared publicly');
    }

    const settings = await loadSalesRuntimeSettings(tx);
    const days = Number(expiresInDays || settings.sales.shareDefaultDays || 7);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + days * 86400000);

    const link = await tx.salesInvoiceShareLink.create({
      data: {
        invoiceId: inv.id,
        tokenHash,
        expiresAt,
        maxDownloads: maxDownloads !== null && maxDownloads !== undefined ? Number(maxDownloads) : null,
        createdById: actorUserId,
      },
    });

    const sharePath = `/api/v1/public/invoices/${rawToken}`;
    const fullUrl = publicBaseUrl ? `${publicBaseUrl}${sharePath}` : sharePath;
    const companyName = settings.company.companyName || 'Mill ERP';

    const whatsappText = [
      `Dear ${inv.customer.name},`,
      `Please find your Tax Invoice ${inv.invoiceNumber} dated ${formatCalendarDate(inv.invoiceDate)} from ${companyName}.`,
      `Total: ₹${formatMoney(inv.grandTotal)} | Balance Due: ₹${formatMoney(inv.balanceAmount)}`,
      `Download PDF: ${fullUrl}`,
    ].join('\n');

    const emailSubject = `Invoice ${inv.invoiceNumber} from ${companyName}`;
    const emailBody = whatsappText;

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_INVOICE_SHARED',
      entityType: 'sales_invoice',
      entityId: inv.id,
      after: { shareLinkId: link.id, expiresAt, maxDownloads: link.maxDownloads },
      ip,
      requestId,
    });

    return {
      id: link.id,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      token: rawToken,
      sharePath,
      shareUrl: fullUrl,
      expiresAt: link.expiresAt,
      maxDownloads: link.maxDownloads,
      whatsappText,
      emailSubject,
      emailBody,
    };
  });
}

async function revokeShareLink(invoiceId, linkId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const link = await tx.salesInvoiceShareLink.findFirst({
      where: { id: linkId, invoiceId },
      include: { invoice: { select: { id: true, createdById: true } } },
    });
    if (!link) {
      throw new AppError('NOT_FOUND', 'Share link not found for this invoice');
    }
    if (!canViewAll && link.invoice.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only revoke share links for invoices you created');
    }

    const updated = await tx.salesInvoiceShareLink.update({
      where: { id: linkId },
      data: {
        isRevoked: true,
        revokedAt: new Date(),
        revokedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'SALES_INVOICE_SHARE_REVOKED',
      entityType: 'sales_invoice',
      entityId: invoiceId,
      after: { shareLinkId: linkId },
      ip,
      requestId,
    });

    return updated;
  });
}

async function downloadPublicSharedInvoicePdf(rawToken, { ip = null, requestId = null } = {}) {
  const tokenHash = sha256Hex(String(rawToken || '').trim());
  const link = await prisma.salesInvoiceShareLink.findUnique({
    where: { tokenHash },
    include: {
      invoice: {
        select: { id: true, invoiceNumber: true, status: true, pdfAttachmentId: true },
      },
    },
  });
  if (!link) {
    throw new AppError('NOT_FOUND', 'Invalid invoice share link');
  }
  if (link.isRevoked || link.invoice.status !== 'APPROVED') {
    throw new AppError('SHARE_LINK_REVOKED', 'This invoice share link has been revoked or invoice is no longer active');
  }
  if (link.expiresAt < new Date()) {
    throw new AppError('SHARE_LINK_EXPIRED', 'This invoice share link has expired');
  }

  // Atomically enforce maxDownloads & increment count
  const incremented = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`
      SELECT "id", "max_downloads", "download_count"
      FROM "sales_invoice_share_links"
      WHERE "id" = ${link.id}::uuid
      FOR UPDATE
    `;
    const row = locked[0];
    if (row.max_downloads !== null && row.download_count >= row.max_downloads) {
      throw new AppError('SHARE_LINK_LIMIT_REACHED', 'Download limit reached for this share link');
    }

    await tx.salesInvoiceShareLink.update({
      where: { id: link.id },
      data: {
        downloadCount: { increment: 1 },
        lastAccessedAt: new Date(),
      },
    });

    await logActivity(tx, {
      userId: null,
      action: 'PUBLIC_INVOICE_PDF_DOWNLOADED',
      entityType: 'sales_invoice',
      entityId: link.invoice.id,
      after: { shareLinkId: link.id, downloadNumber: row.download_count + 1 },
      ip,
      requestId,
    });

    return true;
  });

  if (!incremented) {
    throw new AppError('INTERNAL', 'Unable to process share download');
  }

  let buffer;
  if (link.invoice.pdfAttachmentId) {
    const att = await prisma.attachment.findFirst({ where: { id: link.invoice.pdfAttachmentId, deletedAt: null } });
    if (att) {
      const driver = getStorageDriver();
      buffer = await driver.readBuffer(att.storedKey, att.mimeType);
    }
  }
  if (!buffer) {
    const full = await prisma.salesInvoice.findUnique({ where: { id: link.invoice.id }, include: INVOICE_DETAIL_INCLUDE });
    buffer = await generateInvoicePdfWithPrisma(full, { pageSize: 'A4', watermarkDraft: false });
  }

  const safeName = String(link.invoice.invoiceNumber || link.invoice.id).replace(/[^\w-]+/g, '_');
  return { buffer, fileName: `${safeName}.pdf` };
}

async function listInvoicePayments(invoiceId, { actorUserId, canViewAll = true } = {}) {
  const full = await getSalesInvoiceById(invoiceId, { actorUserId, canViewAll });
  return full.payments || [];
}

async function uploadInvoiceAttachment(invoiceId, file, { kind = 'supporting_doc', actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const inv = await prisma.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, status: true, createdById: true },
  });
  if (!inv) throw new AppError('NOT_FOUND', 'Sales invoice not found');
  if (!canViewAll && inv.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only attach files to invoices you created');
  }
  return financeAttachmentService.uploadFinanceAttachment({
    ownerType: 'SALES_INVOICE',
    ownerId: invoiceId,
    docStatus: inv.status,
    kind,
    file,
    actorUserId,
    ip,
    requestId,
  });
}

async function deleteInvoiceAttachment(invoiceId, attId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const inv = await prisma.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, status: true, createdById: true },
  });
  if (!inv) throw new AppError('NOT_FOUND', 'Sales invoice not found');
  if (!canViewAll && inv.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only remove attachments from invoices you created');
  }
  return financeAttachmentService.deleteFinanceAttachment({
    ownerType: 'SALES_INVOICE',
    ownerId: invoiceId,
    docStatus: inv.status,
    attId,
    actorUserId,
    ip,
    requestId,
  });
}

async function getInvoiceAttachmentSignedUrls(invoiceId, attId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const inv = await prisma.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, createdById: true },
  });
  if (!inv) throw new AppError('NOT_FOUND', 'Sales invoice not found');
  if (!canViewAll && inv.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only view attachments for invoices you created');
  }
  return financeAttachmentService.getSignedAccessLinks({
    ownerType: 'SALES_INVOICE',
    ownerId: invoiceId,
    attId,
    routePrefix: '/api/v1/sales-invoices',
    actorUserId,
    ip,
    requestId,
  });
}

async function readInvoiceAttachment(invoiceId, attId, { mode = 'preview', token = null, actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const inv = await prisma.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, createdById: true },
  });
  if (!inv) throw new AppError('NOT_FOUND', 'Sales invoice not found');
  if (!canViewAll && inv.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only access attachments for invoices you created');
  }
  return financeAttachmentService.readAttachmentForDelivery({
    ownerType: 'SALES_INVOICE',
    ownerId: invoiceId,
    attId,
    mode,
    token,
    actorUserId,
    ip,
    requestId,
  });
}

module.exports = {
  calculateDryRun,
  createSalesInvoice,
  listSalesInvoices,
  getSalesInvoiceById,
  updateSalesInvoice,
  submitSalesInvoice,
  actOnSalesInvoice,
  cancelSalesInvoice,
  cloneSalesInvoice,
  getInvoicePdfBufferForDownload,
  createShareLink,
  revokeShareLink,
  downloadPublicSharedInvoicePdf,
  listInvoicePayments,
  uploadInvoiceAttachment,
  deleteInvoiceAttachment,
  getInvoiceAttachmentSignedUrls,
  readInvoiceAttachment,
  serializeSalesInvoice,
};
