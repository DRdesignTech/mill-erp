const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const postingService = require('../accounting/postingService');
const { buildCustomerReceiptPostingLines } = require('../accounting/postingRules/customerReceiptPostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const settlementService = require('./settlementService');
const {
  validateAndNormalizePaymentDetails,
  resolveCashOrBankLedgerAccount,
} = require('./paymentDetailsService');
const { checkDailyCashLimitInTx } = require('../accounting/phase2aGuards');
const financeAttachmentService = require('./financeAttachmentService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

const RECEIPT_LIST_INCLUDE = {
  customer: { select: { id: true, code: true, name: true } },
  companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
};

const RECEIPT_DETAIL_INCLUDE = {
  ...RECEIPT_LIST_INCLUDE,
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  reconciledBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
};

function serializeReceipt(r, extra = {}) {
  if (!r) return null;
  return {
    id: r.id,
    receiptNumber: r.receiptNumber,
    receiptDate: formatCalendarDate(r.receiptDate),
    customerId: r.customerId,
    customer: r.customer || null,
    receivedAmount: formatMoney(r.receivedAmount),
    paymentMode: r.paymentMode,
    companyBankAccountId: r.companyBankAccountId,
    companyBankAccount: r.companyBankAccount || null,
    transactionId: r.transactionId,
    rrn: r.rrn,
    utr: r.utr,
    transactionDate: formatCalendarDate(r.transactionDate),
    counterpartyBank: r.counterpartyBank,
    counterpartyUpi: r.counterpartyUpi,
    instrumentNumber: r.instrumentNumber,
    instrumentDate: formatCalendarDate(r.instrumentDate),
    remarks: r.remarks,
    pendingAllocations: r.pendingAllocations || [],
    allocatedAmount: formatMoney(r.allocatedAmount),
    unallocatedAmount: formatMoney(r.unallocatedAmount),
    status: r.status,
    reconciliationStatus: r.reconciliationStatus,
    reconciledAt: r.reconciledAt,
    reconciledById: r.reconciledById,
    reconciledBy: r.reconciledBy || null,
    bankStatementRowId: r.bankStatementRowId,
    journalEntryId: r.journalEntryId,
    journalEntry: r.journalEntry
      ? {
          ...r.journalEntry,
          entryDate: formatCalendarDate(r.journalEntry.entryDate),
          totalAmount: formatMoney(r.journalEntry.totalAmount),
        }
      : null,
    confirmDuplicate: r.confirmDuplicate,
    duplicateRefDetails: r.duplicateRefDetails,
    createdById: r.createdById,
    createdBy: r.createdBy || null,
    updatedById: r.updatedById,
    updatedBy: r.updatedBy || null,
    submittedById: r.submittedById,
    submittedBy: r.submittedBy || null,
    submittedAt: r.submittedAt,
    approvedById: r.approvedById,
    approvedBy: r.approvedBy || null,
    approvedAt: r.approvedAt,
    cancelledById: r.cancelledById,
    cancelledBy: r.cancelledBy || null,
    cancelledAt: r.cancelledAt,
    cancelReason: r.cancelReason,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    ...(extra.settlements !== undefined ? { allocations: extra.settlements } : {}),
    ...(extra.attachments !== undefined ? { attachments: extra.attachments } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
    ...(extra.warnings !== undefined ? { warnings: extra.warnings } : {}),
  };
}

async function loadFinanceSettings(tx) {
  const rows = await tx.appSetting.findMany({
    where: { key: { in: ['operations', 'finance'] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    operations: { ...DEFAULT_SETTINGS.operations, ...(map.operations || {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(map.finance || {}) },
  };
}

async function validateDraftAllocations(tx, { customerId, receivedAmount, allocations = [] }) {
  if (!Array.isArray(allocations) || allocations.length === 0) {
    return [];
  }

  const amtTotal = toDecimal(receivedAmount).toDecimalPlaces(2);
  let sumAlloc = new Decimal(0);
  const normalized = [];
  const seenInvoices = new Set();

  for (let i = 0; i < allocations.length; i += 1) {
    const a = allocations[i];
    if (!a?.invoiceId) {
      throw new AppError('VALIDATION_ERROR', `Allocation ${i + 1}: invoiceId is required`, [
        { field: `allocations.${i}.invoiceId`, message: 'invoiceId is required' },
      ]);
    }
    if (seenInvoices.has(a.invoiceId)) {
      throw new AppError('VALIDATION_ERROR', `Duplicate allocation for invoice ${a.invoiceId}`);
    }
    seenInvoices.add(a.invoiceId);

    const allocAmt = toDecimal(a.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!allocAmt.gt(0)) {
      throw new AppError('VALIDATION_ERROR', `Allocation ${i + 1}: amount must be > 0`, [
        { field: `allocations.${i}.amount`, message: 'Amount must be positive' },
      ]);
    }

    const inv = await tx.salesInvoice.findUnique({
      where: { id: a.invoiceId },
      select: { id: true, invoiceNumber: true, customerId: true, status: true, balanceAmount: true },
    });
    if (!inv) {
      throw new AppError('NOT_FOUND', `Allocation invoice ${a.invoiceId} not found`);
    }
    if (inv.customerId !== customerId) {
      throw new AppError('PARTY_MISMATCH', `Invoice ${inv.invoiceNumber || inv.id} does not belong to this customer`);
    }
    if (inv.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Invoice ${inv.invoiceNumber || inv.id} is not APPROVED`);
    }
    if (allocAmt.gt(toDecimal(inv.balanceAmount))) {
      throw new AppError(
        'ALLOCATION_EXCEEDS_BALANCE',
        `Allocation ₹${formatMoney(allocAmt)} exceeds invoice ${inv.invoiceNumber} balance ₹${formatMoney(inv.balanceAmount)}`
      );
    }

    sumAlloc = sumAlloc.plus(allocAmt);
    normalized.push({ invoiceId: inv.id, amount: formatMoney(allocAmt) });
  }

  if (sumAlloc.gt(amtTotal)) {
    throw new AppError(
      'ALLOCATION_EXCEEDS_BALANCE',
      `Total allocations (₹${formatMoney(sumAlloc)}) exceed receipt amount (₹${formatMoney(amtTotal)})`
    );
  }

  return normalized;
}

async function fetchFullReceipt(tx, id, extra = {}) {
  const client = tx || prisma;
  const r = await client.receipt.findUnique({
    where: { id },
    include: RECEIPT_DETAIL_INCLUDE,
  });
  if (!r) {
    throw new AppError('NOT_FOUND', 'Receipt not found');
  }

  const [settlements, attachments, approvalHistory] = await Promise.all([
    client.settlement.findMany({
      where: { sourceType: 'RECEIPT', sourceId: id },
      orderBy: { createdAt: 'asc' },
    }),
    financeAttachmentService.listAttachmentsForOwner(client, 'RECEIPT', id),
    getApprovalHistoryForEntity('RECEIPT', id, client),
  ]);

  const invIds = [...new Set(settlements.map((s) => s.targetId))];
  let invMap = new Map();
  if (invIds.length > 0) {
    const invs = await client.salesInvoice.findMany({
      where: { id: { in: invIds } },
      select: { id: true, invoiceNumber: true, invoiceDate: true, grandTotal: true, balanceAmount: true, paymentStatus: true },
    });
    invMap = new Map(invs.map((i) => [i.id, i]));
  }

  const enrichedSettlements = settlements.map((s) => {
    const inv = invMap.get(s.targetId);
    return {
      id: s.id,
      targetType: s.targetType,
      targetId: s.targetId,
      invoiceNumber: inv?.invoiceNumber || null,
      invoiceDate: formatCalendarDate(inv?.invoiceDate),
      invoiceGrandTotal: inv ? formatMoney(inv.grandTotal) : null,
      invoiceBalanceAmount: inv ? formatMoney(inv.balanceAmount) : null,
      invoicePaymentStatus: inv?.paymentStatus || null,
      amount: formatMoney(s.amount),
      status: s.status,
      createdAt: s.createdAt,
      reversedAt: s.reversedAt,
      reverseReason: s.reverseReason,
    };
  });

  return serializeReceipt(r, {
    settlements: enrichedSettlements,
    attachments,
    approvalHistory,
    ...extra,
  });
}

async function submitReceiptInTx(tx, id, { actorUserId, comment = null, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "receipts" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const r = await tx.receipt.findUnique({
    where: { id },
    include: { customer: true },
  });
  if (!r) {
    throw new AppError('NOT_FOUND', 'Receipt not found');
  }
  if (r.status !== 'DRAFT') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit receipt in status ${r.status}`);
  }
  if (!r.customer || !r.customer.isActive) {
    throw new AppError('VALIDATION_ERROR', 'Customer is inactive');
  }

  const dateStr = formatCalendarDate(r.receiptDate);
  await resolveOpenFinancialYearAndCheckLock(tx, dateStr);

  // Re-validate pending allocations right before submit
  if (Array.isArray(r.pendingAllocations) && r.pendingAllocations.length > 0) {
    await validateDraftAllocations(tx, {
      customerId: r.customerId,
      receivedAmount: r.receivedAmount,
      allocations: r.pendingAllocations,
    });
  }

  await tx.receipt.update({
    where: { id },
    data: {
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      version: { increment: 1 },
    },
  });

  return submitForApproval(
    tx,
    {
      entityType: 'RECEIPT',
      entityId: id,
      amount: formatMoney(r.receivedAmount),
      requestedById: actorUserId,
      voucherNumber: null,
      eventPrefix: 'RECEIPT',
      extraEventPayload: { customerId: r.customerId, customerName: r.customer.name },
      comment,
    },
    { ip, requestId }
  );
}

async function createReceipt(data, { actorUserId, ip = null, requestId = null }) {
  let warnings = [];
  const createdId = await prisma.$transaction(async (tx) => {
    const settings = await loadFinanceSettings(tx);
    const parsedDate = parseCalendarDate(data.receiptDate);
    if (!parsedDate) {
      throw new AppError('VALIDATION_ERROR', 'receiptDate must be YYYY-MM-DD');
    }
    if (!settings.finance.allowFutureDate && data.receiptDate > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'receiptDate cannot be in the future', [
        { field: 'receiptDate', message: 'Future receipt dates are disabled' },
      ]);
    }
    await resolveOpenFinancialYearAndCheckLock(tx, data.receiptDate);

    const customer = await tx.party.findUnique({ where: { id: data.customerId } });
    if (!customer || customer.type !== 'CUSTOMER' || !customer.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Valid active CUSTOMER is required', [
        { field: 'customerId', message: 'Customer not found, inactive, or wrong party type' },
      ]);
    }

    const amtD = toDecimal(data.receivedAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!amtD.gt(0)) {
      throw new AppError('VALIDATION_ERROR', 'receivedAmount must be greater than zero', [
        { field: 'receivedAmount', message: 'Amount must be > 0' },
      ]);
    }

    const payDetails = await validateAndNormalizePaymentDetails(tx, data, {
      amount: amtD,
      voucherDate: data.receiptDate,
      excludeEntityType: 'RECEIPT',
      acknowledgeWarnings: Boolean(data.acknowledgeWarnings),
      confirmDuplicate: Boolean(data.confirmDuplicate),
      actorUserId,
      ip,
      requestId,
    });
    const legalCashWarn = await checkDailyCashLimitInTx(tx, {
      mode: payDetails.paymentMode,
      amount: amtD,
      direction: 'IN',
      partyId: customer.id,
      partyType: customer.type,
      voucherDate: data.receiptDate,
      settings: settings.finance,
    });
    warnings = [...payDetails.warnings, ...(legalCashWarn ? [legalCashWarn] : [])];

    const pendingAllocations = await validateDraftAllocations(tx, {
      customerId: customer.id,
      receivedAmount: amtD,
      allocations: data.allocations || [],
    });

    const created = await tx.receipt.create({
      data: {
        receiptNumber: null,
        receiptDate: parsedDate,
        customerId: customer.id,
        receivedAmount: formatMoney(amtD),
        paymentMode: payDetails.paymentMode,
        companyBankAccountId: payDetails.companyBankAccountId,
        transactionId: payDetails.transactionId,
        transactionIdNorm: payDetails.transactionIdNorm,
        rrn: payDetails.rrn,
        rrnNorm: payDetails.rrnNorm,
        utr: payDetails.utr,
        utrNorm: payDetails.utrNorm,
        transactionDate: payDetails.transactionDate,
        counterpartyBank: payDetails.counterpartyBank,
        counterpartyUpi: payDetails.counterpartyUpi,
        instrumentNumber: payDetails.instrumentNumber,
        instrumentNumberNorm: payDetails.instrumentNumberNorm,
        instrumentDate: payDetails.instrumentDate,
        remarks: payDetails.remarks,
        pendingAllocations,
        allocatedAmount: '0.00',
        unallocatedAmount: '0.00',
        status: 'DRAFT',
        reconciliationStatus: 'NOT_RECONCILED',
        confirmDuplicate: payDetails.confirmDuplicate,
        duplicateRefDetails: payDetails.duplicateRefDetails,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'RECEIPT_CREATED',
      entityType: 'receipt',
      entityId: created.id,
      after: {
        customerId: customer.id,
        receivedAmount: formatMoney(amtD),
        paymentMode: payDetails.paymentMode,
        allocationsCount: pendingAllocations.length,
      },
      ip,
      requestId,
    });

    if (data.submit) {
      await submitReceiptInTx(tx, created.id, { actorUserId, comment: data.comment || null, ip, requestId });
    }

    return created.id;
  }, TX_OPTS);

  return fetchFullReceipt(prisma, createdId, warnings.length ? { warnings } : {});
}

async function listReceipts(query = {}, { actorUserId = null, canViewAll = true } = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};

  if (query.customerId) where.customerId = query.customerId;
  if (query.status) where.status = query.status;
  if (query.paymentMode) where.paymentMode = query.paymentMode;
  if (query.reconciliationStatus) where.reconciliationStatus = query.reconciliationStatus;
  if (query.utr) where.utrNorm = { contains: String(query.utr).trim().toUpperCase() };
  if (query.rrn) where.rrnNorm = { contains: String(query.rrn).trim().toUpperCase() };
  if (query.transactionId) where.transactionIdNorm = { contains: String(query.transactionId).trim().toUpperCase() };
  if (!canViewAll && actorUserId) {
    where.createdById = actorUserId;
  }

  if (query.from || query.to) {
    where.receiptDate = {};
    if (query.from) where.receiptDate.gte = parseCalendarDate(query.from);
    if (query.to) where.receiptDate.lte = parseCalendarDate(query.to);
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    const norm = term.replace(/\s+/g, '').toUpperCase();
    where.OR = [
      { receiptNumber: { contains: term, mode: 'insensitive' } },
      { utrNorm: { contains: norm } },
      { rrnNorm: { contains: norm } },
      { transactionIdNorm: { contains: norm } },
      { customer: { name: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.receipt.findMany({
      where,
      include: RECEIPT_LIST_INCLUDE,
      orderBy: [{ receiptDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.receipt.count({ where }),
  ]);

  return {
    items: rows.map((r) => serializeReceipt(r)),
    total,
    page,
    pageSize,
  };
}

async function getReceiptById(id) {
  return fetchFullReceipt(prisma, id);
}

async function updateReceipt(id, data, { actorUserId, ip = null, requestId = null }) {
  let warnings = [];
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "receipts" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.receipt.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Receipt not found');
    if (existing.status !== 'DRAFT') {
      throw new AppError('INVALID_STATE_TRANSITION', `Only DRAFT receipts can be edited (current: ${existing.status})`);
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('VERSION_CONFLICT', 'Receipt was modified concurrently; refresh and retry');
    }

    const settings = await loadFinanceSettings(tx);
    const nextDateStr = data.receiptDate || formatCalendarDate(existing.receiptDate);
    const parsedDate = parseCalendarDate(nextDateStr);
    if (!parsedDate) throw new AppError('VALIDATION_ERROR', 'receiptDate must be YYYY-MM-DD');
    if (!settings.finance.allowFutureDate && nextDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'receiptDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, nextDateStr);

    const nextAmt = data.receivedAmount !== undefined
      ? toDecimal(data.receivedAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : toDecimal(existing.receivedAmount);
    if (!nextAmt.gt(0)) throw new AppError('VALIDATION_ERROR', 'receivedAmount must be > 0');

    const payDetails = await validateAndNormalizePaymentDetails(
      tx,
      {
        paymentMode: data.paymentMode ?? existing.paymentMode,
        companyBankAccountId: data.companyBankAccountId !== undefined ? data.companyBankAccountId : existing.companyBankAccountId,
        transactionId: data.transactionId !== undefined ? data.transactionId : existing.transactionId,
        rrn: data.rrn !== undefined ? data.rrn : existing.rrn,
        utr: data.utr !== undefined ? data.utr : existing.utr,
        transactionDate: data.transactionDate !== undefined ? data.transactionDate : formatCalendarDate(existing.transactionDate),
        counterpartyBank: data.counterpartyBank !== undefined ? data.counterpartyBank : existing.counterpartyBank,
        counterpartyUpi: data.counterpartyUpi !== undefined ? data.counterpartyUpi : existing.counterpartyUpi,
        instrumentNumber: data.instrumentNumber !== undefined ? data.instrumentNumber : existing.instrumentNumber,
        instrumentDate: data.instrumentDate !== undefined ? data.instrumentDate : formatCalendarDate(existing.instrumentDate),
        remarks: data.remarks !== undefined ? data.remarks : existing.remarks,
      },
      {
        amount: nextAmt,
        voucherDate: nextDateStr,
        excludeEntityType: 'RECEIPT',
        excludeEntityId: id,
        acknowledgeWarnings: Boolean(data.acknowledgeWarnings),
        confirmDuplicate: Boolean(data.confirmDuplicate),
        actorUserId,
        ip,
        requestId,
      }
    );
    const legalCashWarn = await checkDailyCashLimitInTx(tx, {
      mode: payDetails.paymentMode,
      amount: nextAmt,
      direction: 'IN',
      partyId: existing.customerId,
      partyType: 'CUSTOMER',
      voucherDate: nextDateStr,
      excludeId: id,
      settings: settings.finance,
    });
    warnings = [...payDetails.warnings, ...(legalCashWarn ? [legalCashWarn] : [])];

    const pendingAllocations = data.allocations !== undefined
      ? await validateDraftAllocations(tx, {
          customerId: existing.customerId,
          receivedAmount: nextAmt,
          allocations: data.allocations,
        })
      : (existing.pendingAllocations || []);

    await tx.receipt.update({
      where: { id },
      data: {
        receiptDate: parsedDate,
        receivedAmount: formatMoney(nextAmt),
        paymentMode: payDetails.paymentMode,
        companyBankAccountId: payDetails.companyBankAccountId,
        transactionId: payDetails.transactionId,
        transactionIdNorm: payDetails.transactionIdNorm,
        rrn: payDetails.rrn,
        rrnNorm: payDetails.rrnNorm,
        utr: payDetails.utr,
        utrNorm: payDetails.utrNorm,
        transactionDate: payDetails.transactionDate,
        counterpartyBank: payDetails.counterpartyBank,
        counterpartyUpi: payDetails.counterpartyUpi,
        instrumentNumber: payDetails.instrumentNumber,
        instrumentNumberNorm: payDetails.instrumentNumberNorm,
        instrumentDate: payDetails.instrumentDate,
        remarks: payDetails.remarks,
        pendingAllocations,
        confirmDuplicate: payDetails.confirmDuplicate,
        duplicateRefDetails: payDetails.duplicateRefDetails,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'RECEIPT_UPDATED',
      entityType: 'receipt',
      entityId: id,
      before: { receivedAmount: formatMoney(existing.receivedAmount) },
      after: { receivedAmount: formatMoney(nextAmt) },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullReceipt(prisma, id, warnings.length ? { warnings } : {});
}

async function submitReceipt(id, body = {}, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(
    (tx) => submitReceiptInTx(tx, id, { actorUserId, comment: body.comment || null, ip, requestId }),
    TX_OPTS
  );
  return fetchFullReceipt(prisma, id);
}

registerApprovalHandler('RECEIPT', {
  approvePermission: 'receipts.approve',

  onApproved: async (tx, { entityId, actorUserId, isAutoApproved = false }, context) => {
    await tx.$executeRaw`SELECT "id" FROM "receipts" WHERE "id" = ${entityId}::uuid FOR UPDATE`;
    const receipt = await tx.receipt.findUnique({
      where: { id: entityId },
      include: { customer: true },
    });
    if (!receipt) throw new AppError('NOT_FOUND', 'Receipt not found');
    if (receipt.status === 'APPROVED') {
      return { receiptNumber: receipt.receiptNumber, status: 'APPROVED' };
    }
    if (receipt.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Receipt is in status ${receipt.status}`);
    }

    const settings = await loadFinanceSettings(tx);
    const dateStr = formatCalendarDate(receipt.receiptDate);
    await resolveOpenFinancialYearAndCheckLock(tx, dateStr);

    const fyStartMonth = settings.operations.financialYearStartMonth || 4;
    const receiptNumber = receipt.receiptNumber || (await nextVoucherNumber(tx, 'RCT', receipt.receiptDate, fyStartMonth));

    const glAcc = await resolveCashOrBankLedgerAccount(tx, receipt.paymentMode, receipt.companyBankAccountId);
    const entryLines = buildCustomerReceiptPostingLines({
      customerId: receipt.customerId,
      bankOrCashAccountId: glAcc.id,
      amountReceived: formatMoney(receipt.receivedAmount),
    });

    const journalEntry = await postingService.postEntry(
      tx,
      {
        postingKey: `RECEIPT:${receipt.id}:APPROVED`,
        entryDate: dateStr,
        voucherType: 'RECEIPT',
        sourceType: 'RECEIPT',
        sourceId: receipt.id,
        sourceNumber: receiptNumber,
        narration: `Customer Receipt ${receiptNumber} - ${receipt.customer.name} (${receipt.paymentMode})`,
        lines: entryLines,
        postedBy: actorUserId,
      },
      { isSystemCaller: true, ip: context.ip || null, requestId: context.requestId || null }
    );

    await tx.receipt.update({
      where: { id: receipt.id },
      data: {
        receiptNumber,
        status: 'APPROVED',
        journalEntryId: journalEntry.id,
        allocatedAmount: '0.00',
        unallocatedAmount: formatMoney(receipt.receivedAmount),
        approvedById: isAutoApproved ? null : actorUserId,
        approvedAt: new Date(),
        version: { increment: 1 },
      },
    });

    const pendingAllocs = Array.isArray(receipt.pendingAllocations) ? receipt.pendingAllocations : [];
    for (const alloc of pendingAllocs) {
      await settlementService.allocate(tx, {
        sourceType: 'RECEIPT',
        sourceId: receipt.id,
        targetType: 'SALES_INVOICE',
        targetId: alloc.invoiceId,
        amount: alloc.amount,
        actorUserId,
      });
    }

    // Automatically settle any remaining unallocated receipt amount against older unpaid invoices (FIFO)
    const refreshed = await tx.receipt.findUnique({
      where: { id: receipt.id },
      select: { unallocatedAmount: true },
    });
    let remainingAvailD = toDecimal(refreshed?.unallocatedAmount || 0).toDecimalPlaces(2);
    if (remainingAvailD.gt(0)) {
      const openInvoices = await tx.salesInvoice.findMany({
        where: {
          customerId: receipt.customerId,
          status: 'APPROVED',
          balanceAmount: { gt: 0 },
        },
        orderBy: [{ invoiceDate: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, invoiceNumber: true, balanceAmount: true },
      });

      const autoSettled = [];
      for (const inv of openInvoices) {
        if (remainingAvailD.lte(0)) break;
        const dueD = toDecimal(inv.balanceAmount || 0).toDecimalPlaces(2);
        if (dueD.lte(0)) continue;
        const applyD = Decimal.min(remainingAvailD, dueD).toDecimalPlaces(2);
        await settlementService.allocate(tx, {
          sourceType: 'RECEIPT',
          sourceId: receipt.id,
          targetType: 'SALES_INVOICE',
          targetId: inv.id,
          amount: formatMoney(applyD),
          actorUserId: isAutoApproved ? null : actorUserId,
        });
        remainingAvailD = remainingAvailD.minus(applyD).toDecimalPlaces(2);
        autoSettled.push({
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          amount: formatMoney(applyD),
        });
      }

      if (autoSettled.length > 0) {
        await logActivity(tx, {
          userId: actorUserId,
          action: 'RECEIPT_AUTO_SETTLED_OLD_DUES',
          entityType: 'receipt',
          entityId: receipt.id,
          after: {
            receiptNumber,
            invoices: autoSettled,
            remainingAdvance: formatMoney(remainingAvailD),
          },
          ip: context?.ip || null,
          requestId: context?.requestId || null,
        });
      }
    }

    return { receiptNumber, journalEntryId: journalEntry.id, status: 'APPROVED' };
  },

  onRejected: async (tx, { entityId }) => {
    await tx.receipt.update({
      where: { id: entityId },
      data: { status: 'REJECTED', version: { increment: 1 } },
    });
  },

  getSummariesMap: async (ids) => {
    if (!ids || ids.length === 0) return new Map();
    const rows = await prisma.receipt.findMany({
      where: { id: { in: ids } },
      include: { customer: { select: { name: true, code: true } } },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          voucherNumber: r.receiptNumber || `DRAFT-${r.id.slice(0, 8)}`,
          receiptDate: formatCalendarDate(r.receiptDate),
          customerId: r.customerId,
          customerName: r.customer?.name || null,
          receivedAmount: formatMoney(r.receivedAmount),
          paymentMode: r.paymentMode,
          status: r.status,
          createdById: r.createdById,
        },
      ])
    );
  },
});

async function actOnReceipt(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  const { actOnApproval } = require('../approvals/approvalService');
  await prisma.$transaction(async (tx) => {
    const r = await tx.receipt.findUnique({
      where: { id },
      include: { customer: { select: { name: true } } },
    });
    if (!r) throw new AppError('NOT_FOUND', 'Receipt not found');
    if (r.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot ${action.toLowerCase()} receipt in status ${r.status}`);
    }

    await actOnApproval(
      tx,
      {
        entityType: 'RECEIPT',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: r.createdById,
        voucherNumber: r.receiptNumber,
        eventPrefix: 'RECEIPT',
        extraEventPayload: { customerId: r.customerId, customerName: r.customer?.name || null },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);

  return fetchFullReceipt(prisma, id);
}

async function allocateReceipt(id, { allocations }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const created = [];
    for (const a of allocations || []) {
      const s = await settlementService.allocate(tx, {
        sourceType: 'RECEIPT',
        sourceId: id,
        targetType: 'SALES_INVOICE',
        targetId: a.invoiceId,
        amount: a.amount,
        actorUserId,
      });
      created.push(s);
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'RECEIPT_ALLOCATED',
      entityType: 'receipt',
      entityId: id,
      after: { allocations: created.map((c) => ({ settlementId: c.id, targetId: c.targetId, amount: formatMoney(c.amount) })) },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullReceipt(prisma, id);
}

async function deallocateReceipt(id, { settlementId, reason }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const s = await tx.settlement.findUnique({ where: { id: settlementId } });
    if (!s || s.sourceType !== 'RECEIPT' || s.sourceId !== id) {
      throw new AppError('NOT_FOUND', 'Allocation not found on this receipt');
    }

    const rev = await settlementService.reverseAllocation(tx, settlementId, { reason, actorUserId });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'RECEIPT_DEALLOCATED',
      entityType: 'receipt',
      entityId: id,
      after: { settlementId: rev.id, reason: rev.reverseReason },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullReceipt(prisma, id);
}

async function cancelReceipt(id, { reason, reversalDate = null }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required (min 3 chars)' },
    ]);
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "receipts" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const r = await tx.receipt.findUnique({ where: { id } });
    if (!r) throw new AppError('NOT_FOUND', 'Receipt not found');
    if (r.status === 'CANCELLED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Receipt is already cancelled');
    }
    if (r.reconciliationStatus === 'RECONCILED') {
      throw new AppError('RECEIPT_RECONCILED', 'Cannot cancel a bank-reconciled receipt');
    }

    if (r.status === 'DRAFT' || r.status === 'PENDING_APPROVAL') {
      await tx.receipt.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorUserId,
          cancelledAt: new Date(),
          cancelReason: trimmedReason,
          version: { increment: 1 },
        },
      });
      await tx.approvalRequest.updateMany({
        where: { entityType: 'RECEIPT', entityId: id, status: 'PENDING' },
        data: { status: 'CANCELLED', completedAt: new Date() },
      });
      await logActivity(tx, {
        userId: actorUserId,
        action: 'RECEIPT_CANCELLED',
        entityType: 'receipt',
        entityId: id,
        before: { status: r.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });
      return;
    }

    if (r.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel receipt in status ${r.status}`);
    }

    const revDateStr = reversalDate || formatCalendarDate(r.receiptDate);
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    // Reverse all active allocations first (restoring invoice balances & statuses)
    await settlementService.reverseAllForSource(tx, 'RECEIPT', id, {
      reason: `Receipt ${r.receiptNumber} cancelled: ${trimmedReason}`,
      actorUserId,
    });

    if (r.journalEntryId) {
      await postingService.reverseEntry(
        tx,
        {
          entryId: r.journalEntryId,
          reversalDate: revDateStr,
          reason: `Cancel Receipt ${r.receiptNumber}: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        { ip, requestId }
      );
    }

    await tx.receipt.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        allocatedAmount: '0.00',
        unallocatedAmount: '0.00',
        cancelledById: actorUserId,
        cancelledAt: new Date(),
        cancelReason: trimmedReason,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'RECEIPT_CANCELLED',
      entityType: 'receipt',
      entityId: id,
      before: { status: 'APPROVED', receiptNumber: r.receiptNumber },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.RECEIPT_CANCELLED,
      entityType: 'RECEIPT',
      entityId: id,
      payload: {
        receiptNumber: r.receiptNumber,
        customerId: r.customerId,
        amount: formatMoney(r.receivedAmount),
        reason: trimmedReason,
        cancelledById: actorUserId,
      },
    });
  }, TX_OPTS);

  return fetchFullReceipt(prisma, id);
}

/**
 * Convenience endpoint for recording payment right on an invoice (POST /sales-invoices/:id/payments).
 */
async function recordInvoicePaymentReceipt(invoiceId, data, ctx) {
  const inv = await prisma.salesInvoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, customerId: true, status: true, balanceAmount: true, invoiceNumber: true },
  });
  if (!inv) throw new AppError('NOT_FOUND', 'Sales invoice not found');
  if (inv.status !== 'APPROVED') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Payments can only be recorded against APPROVED invoices');
  }
  const balD = toDecimal(inv.balanceAmount).toDecimalPlaces(2);
  const amtD = data.receivedAmount !== undefined && data.receivedAmount !== null && data.receivedAmount !== ''
    ? toDecimal(data.receivedAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : balD;

  if (!amtD.gt(0)) {
    throw new AppError('VALIDATION_ERROR', 'Invoice has zero balance; provide a positive receivedAmount');
  }
  const allocAmt = Decimal.min(amtD, balD).toDecimalPlaces(2);

  return createReceipt(
    {
      ...data,
      customerId: inv.customerId,
      receiptDate: data.receiptDate || getTodayIstDateString(),
      receivedAmount: formatMoney(amtD),
      allocations: allocAmt.gt(0) ? [{ invoiceId: inv.id, amount: formatMoney(allocAmt) }] : [],
      submit: data.submit !== undefined ? Boolean(data.submit) : true,
    },
    ctx
  );
}

async function uploadReceiptAttachment(receiptId, file, { kind = 'payment_screenshot', actorUserId, ip = null, requestId = null }) {
  const r = await prisma.receipt.findUnique({
    where: { id: receiptId },
    select: { id: true, status: true },
  });
  if (!r) throw new AppError('NOT_FOUND', 'Receipt not found');
  return financeAttachmentService.uploadFinanceAttachment({
    ownerType: 'RECEIPT',
    ownerId: receiptId,
    docStatus: r.status,
    kind,
    file,
    actorUserId,
    ip,
    requestId,
  });
}

async function deleteReceiptAttachment(receiptId, attId, { actorUserId, ip = null, requestId = null }) {
  const r = await prisma.receipt.findUnique({
    where: { id: receiptId },
    select: { id: true, status: true },
  });
  if (!r) throw new AppError('NOT_FOUND', 'Receipt not found');
  return financeAttachmentService.deleteFinanceAttachment({
    ownerType: 'RECEIPT',
    ownerId: receiptId,
    docStatus: r.status,
    attId,
    actorUserId,
    ip,
    requestId,
  });
}

async function getReceiptAttachmentSignedUrls(receiptId, attId, { actorUserId, ip = null, requestId = null }) {
  const r = await prisma.receipt.findUnique({ where: { id: receiptId }, select: { id: true } });
  if (!r) throw new AppError('NOT_FOUND', 'Receipt not found');
  return financeAttachmentService.getSignedAccessLinks({
    ownerType: 'RECEIPT',
    ownerId: receiptId,
    attId,
    routePrefix: '/api/v1/receipts',
    actorUserId,
    ip,
    requestId,
  });
}

async function readReceiptAttachment(receiptId, attId, { mode = 'preview', token = null, actorUserId, ip = null, requestId = null }) {
  const r = await prisma.receipt.findUnique({ where: { id: receiptId }, select: { id: true } });
  if (!r) throw new AppError('NOT_FOUND', 'Receipt not found');
  return financeAttachmentService.readAttachmentForDelivery({
    ownerType: 'RECEIPT',
    ownerId: receiptId,
    attId,
    mode,
    token,
    actorUserId,
    ip,
    requestId,
  });
}

module.exports = {
  createReceipt,
  listReceipts,
  getReceiptById,
  updateReceipt,
  submitReceipt,
  actOnReceipt,
  allocateReceipt,
  deallocateReceipt,
  cancelReceipt,
  recordInvoicePaymentReceipt,
  uploadReceiptAttachment,
  deleteReceiptAttachment,
  getReceiptAttachmentSignedUrls,
  readReceiptAttachment,
  serializeReceipt,
};
