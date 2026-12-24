const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const postingService = require('../accounting/postingService');
const { buildVendorPaymentPostingLines } = require('../accounting/postingRules/vendorPaymentPostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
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

// Register PAYMENT as a valid settlement source for PURCHASE targets
settlementService.registerSourceHandler('PAYMENT', {
  lockAndLoad: async (tx, id) => {
    const rows = await tx.$queryRaw`
      SELECT "id", "payment_number", "payee_type", "party_id", "amount", "status"
      FROM "payments"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (!rows || rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Payment voucher not found');
    }
    const p = rows[0];
    if (p.payee_type !== 'VENDOR') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Only VENDOR payments can be allocated to purchases');
    }
    return {
      id: p.id,
      number: p.payment_number,
      partyId: p.party_id,
      totalAmount: toDecimal(p.amount),
      status: p.status,
    };
  },
  refresh: async (tx, id) => {
    const p = await tx.payment.findUnique({ where: { id }, select: { id: true, amount: true, payeeType: true } });
    if (!p || p.payeeType !== 'VENDOR') return p;
    const agg = await tx.settlement.aggregate({
      where: { sourceType: 'PAYMENT', sourceId: id, status: 'ACTIVE' },
      _sum: { amount: true },
    });
    const allocated = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
    const total = toDecimal(p.amount).toDecimalPlaces(2);
    const unallocated = Decimal.max(0, total.minus(allocated)).toDecimalPlaces(2);
    return tx.payment.update({
      where: { id },
      data: {
        allocatedAmount: formatMoney(allocated),
        unallocatedAmount: formatMoney(unallocated),
      },
    });
  },
});

const PAYMENT_LIST_INCLUDE = {
  party: { select: { id: true, code: true, type: true, name: true } },
  companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
};

const PAYMENT_DETAIL_INCLUDE = {
  ...PAYMENT_LIST_INCLUDE,
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  reconciledBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
};

function serializePayment(p, extra = {}) {
  if (!p) return null;
  return {
    id: p.id,
    paymentNumber: p.paymentNumber,
    paymentDate: formatCalendarDate(p.paymentDate),
    payeeType: p.payeeType,
    partyId: p.partyId,
    party: p.party || null,
    amount: formatMoney(p.amount),
    paymentMode: p.paymentMode,
    companyBankAccountId: p.companyBankAccountId,
    companyBankAccount: p.companyBankAccount || null,
    transactionId: p.transactionId,
    rrn: p.rrn,
    utr: p.utr,
    transactionDate: formatCalendarDate(p.transactionDate),
    counterpartyBank: p.counterpartyBank,
    counterpartyUpi: p.counterpartyUpi,
    instrumentNumber: p.instrumentNumber,
    instrumentDate: formatCalendarDate(p.instrumentDate),
    remarks: p.remarks,
    pendingAllocations: p.pendingAllocations || [],
    allocatedAmount: formatMoney(p.allocatedAmount),
    unallocatedAmount: formatMoney(p.unallocatedAmount),
    status: p.status,
    reconciliationStatus: p.reconciliationStatus,
    reconciledAt: p.reconciledAt,
    reconciledById: p.reconciledById,
    reconciledBy: p.reconciledBy || null,
    bankStatementRowId: p.bankStatementRowId,
    journalEntryId: p.journalEntryId,
    journalEntry: p.journalEntry
      ? {
          ...p.journalEntry,
          entryDate: formatCalendarDate(p.journalEntry.entryDate),
          totalAmount: formatMoney(p.journalEntry.totalAmount),
        }
      : null,
    confirmDuplicate: p.confirmDuplicate,
    duplicateRefDetails: p.duplicateRefDetails,
    createdById: p.createdById,
    createdBy: p.createdBy || null,
    updatedById: p.updatedById,
    updatedBy: p.updatedBy || null,
    submittedById: p.submittedById,
    submittedBy: p.submittedBy || null,
    submittedAt: p.submittedAt,
    approvedById: p.approvedById,
    approvedBy: p.approvedBy || null,
    approvedAt: p.approvedAt,
    cancelledById: p.cancelledById,
    cancelledBy: p.cancelledBy || null,
    cancelledAt: p.cancelledAt,
    cancelReason: p.cancelReason,
    version: p.version,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    ...(extra.settlements !== undefined ? { allocations: extra.settlements } : {}),
    ...(extra.attachments !== undefined ? { attachments: extra.attachments } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
    ...(extra.warnings !== undefined ? { warnings: extra.warnings } : {}),
  };
}

async function loadFinanceSettings(tx) {
  const [opsRow, finRow] = await Promise.all([
    tx.appSetting.findUnique({ where: { key: 'operations' } }),
    tx.appSetting.findUnique({ where: { key: 'finance' } }),
  ]);
  return {
    operations: { ...DEFAULT_SETTINGS.operations, ...(opsRow?.value || {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(finRow?.value || {}) },
  };
}

async function checkCashOrBankSufficiency(tx, { paymentMode, cashOrBankAcc, amountD, blockNegativeCash }) {
  const rows = await tx.$queryRaw`
    SELECT COALESCE(SUM(jl."debit" - jl."credit"), 0) AS "netBal"
    FROM "journal_lines" jl
    WHERE jl."account_id" = ${cashOrBankAcc.id}::uuid
  `;
  const availD = toDecimal(rows[0]?.netBal || 0).toDecimalPlaces(2);
  const projectedD = availD.minus(amountD).toDecimalPlaces(2);
  const warnings = [];

  if (projectedD.lt(0)) {
    if (paymentMode === 'CASH') {
      if (blockNegativeCash) {
        throw new AppError(
          'NEGATIVE_CASH_BLOCKED',
          `Insufficient Cash In Hand balance: available ₹${formatMoney(availD)}, requested ₹${formatMoney(amountD)}`,
          null,
          null,
          { available: formatMoney(availD), requested: formatMoney(amountD) }
        );
      }
      warnings.push({
        code: 'NEGATIVE_CASH_WARNING',
        message: `Cash balance will become negative (${formatMoney(projectedD)}) after this payment`,
        available: formatMoney(availD),
        afterPayment: formatMoney(projectedD),
      });
    } else {
      warnings.push({
        code: 'BANK_OVERDRAFT_WARNING',
        message: `Bank account ${cashOrBankAcc.name} will go overdrawn (${formatMoney(projectedD)})`,
        available: formatMoney(availD),
        afterPayment: formatMoney(projectedD),
      });
    }
  }

  return { availD, projectedD, warnings };
}

async function getCustomerRefundableCredit(tx, customerId, excludePaymentId = null) {
  const debtorsAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS);
  const rows = await tx.$queryRaw`
    SELECT COALESCE(SUM(jl."credit" - jl."debit"), 0) AS "netCr"
    FROM "journal_lines" jl
    WHERE jl."account_id" = ${debtorsAcc.id}::uuid
      AND jl."party_id" = ${customerId}::uuid
  `;
  const postedCreditD = toDecimal(rows[0]?.netCr || 0).toDecimalPlaces(2);

  const pendingAgg = await tx.payment.aggregate({
    where: {
      partyId: customerId,
      payeeType: 'CUSTOMER',
      status: 'PENDING_APPROVAL',
      ...(excludePaymentId ? { id: { not: excludePaymentId } } : {}),
    },
    _sum: { amount: true },
  });
  const pendingRefundD = toDecimal(pendingAgg._sum.amount || 0).toDecimalPlaces(2);
  return Decimal.max(0, postedCreditD.minus(pendingRefundD)).toDecimalPlaces(2);
}

async function validatePendingAllocations(tx, partyId, payeeType, amountD, allocations = []) {
  if (!Array.isArray(allocations) || allocations.length === 0) return [];
  if (payeeType !== 'VENDOR') {
    throw new AppError('VALIDATION_ERROR', 'Allocations against purchases are only valid for vendor payments', [
      { field: 'allocations', message: 'Customer refunds cannot allocate to vendor purchases' },
    ]);
  }

  const normalized = [];
  let sumAlloc = new Decimal(0);
  const seenPurchases = new Set();

  for (let i = 0; i < allocations.length; i += 1) {
    const item = allocations[i];
    if (!item || !item.purchaseId) {
      throw new AppError('VALIDATION_ERROR', `allocations[${i}].purchaseId is required`);
    }
    if (seenPurchases.has(item.purchaseId)) {
      throw new AppError('VALIDATION_ERROR', 'Duplicate purchaseId in allocations array');
    }
    seenPurchases.add(item.purchaseId);

    const amt = toDecimal(item.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!amt.gt(0)) {
      throw new AppError('VALIDATION_ERROR', `allocations[${i}].amount must be greater than zero`);
    }

    const pur = await tx.purchase.findUnique({
      where: { id: item.purchaseId },
      select: { id: true, voucherNumber: true, vendorId: true, netPayable: true, paidAmount: true, status: true },
    });
    if (!pur) {
      throw new AppError('NOT_FOUND', `Purchase ${item.purchaseId} not found`);
    }
    if (pur.vendorId !== partyId) {
      throw new AppError('PARTY_MISMATCH', `Purchase ${pur.voucherNumber} does not belong to this vendor`);
    }
    if (pur.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Purchase ${pur.voucherNumber} must be APPROVED to allocate payment`);
    }

    const retAgg = await tx.purchaseReturn.aggregate({
      where: { purchaseId: pur.id, status: 'APPROVED' },
      _sum: { netAmount: true },
    });
    const effectivePayable = Decimal.max(
      0,
      toDecimal(pur.netPayable).minus(toDecimal(retAgg._sum.netAmount || 0))
    ).toDecimalPlaces(2);
    const remainingPayable = Decimal.max(0, effectivePayable.minus(toDecimal(pur.paidAmount || 0))).toDecimalPlaces(2);

    if (amt.gt(remainingPayable)) {
      throw new AppError(
        'ALLOCATION_EXCEEDS_BALANCE',
        `Allocation ₹${formatMoney(amt)} exceeds balance payable ₹${formatMoney(remainingPayable)} on ${pur.voucherNumber}`
      );
    }

    sumAlloc = sumAlloc.plus(amt);
    normalized.push({ purchaseId: pur.id, amount: formatMoney(amt) });
  }

  if (sumAlloc.gt(amountD)) {
    throw new AppError(
      'ALLOCATION_EXCEEDS_BALANCE',
      `Total allocations (₹${formatMoney(sumAlloc)}) exceed payment amount (₹${formatMoney(amountD)})`
    );
  }

  return normalized;
}

async function fetchFullPayment(tx, id, extra = {}) {
  const client = tx || prisma;
  const p = await client.payment.findUnique({ where: { id }, include: PAYMENT_DETAIL_INCLUDE });
  if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');

  const [settlementRows, attachments, approvalHistory] = await Promise.all([
    client.settlement.findMany({
      where: { sourceType: 'PAYMENT', sourceId: id },
      orderBy: { createdAt: 'asc' },
    }),
    financeAttachmentService.listAttachmentsForOwner(client, 'PAYMENT', id),
    getApprovalHistoryForEntity('PAYMENT', id, client),
  ]);

  const purIds = settlementRows.filter((s) => s.targetType === 'PURCHASE').map((s) => s.targetId);
  const purchases = purIds.length
    ? await client.purchase.findMany({
        where: { id: { in: purIds } },
        select: { id: true, voucherNumber: true, purchaseDate: true, netPayable: true, paidAmount: true, paymentStatus: true },
      })
    : [];
  const purMap = new Map(purchases.map((pur) => [pur.id, pur]));

  const settlements = settlementRows.map((s) => ({
    id: s.id,
    targetType: s.targetType,
    targetId: s.targetId,
    amount: formatMoney(s.amount),
    status: s.status,
    createdAt: s.createdAt,
    reversedAt: s.reversedAt,
    reverseReason: s.reverseReason,
    purchase: purMap.get(s.targetId)
      ? {
          id: purMap.get(s.targetId).id,
          voucherNumber: purMap.get(s.targetId).voucherNumber,
          purchaseDate: formatCalendarDate(purMap.get(s.targetId).purchaseDate),
          netPayable: formatMoney(purMap.get(s.targetId).netPayable),
          paidAmount: formatMoney(purMap.get(s.targetId).paidAmount),
          paymentStatus: purMap.get(s.targetId).paymentStatus,
        }
      : null,
  }));

  return serializePayment(p, { settlements, attachments, approvalHistory, ...extra });
}

async function completePaymentApprovalInTx(tx, { paymentId, approverId = null, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "payments" WHERE "id" = ${paymentId}::uuid FOR UPDATE`;
  const p = await tx.payment.findUnique({
    where: { id: paymentId },
    include: { party: { select: { id: true, type: true, name: true } } },
  });
  if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
  if (p.status === 'APPROVED') return { payment: p, warnings: [] };
  if (p.status !== 'PENDING_APPROVAL') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve payment in status ${p.status}`);
  }

  await tx.$executeRaw`SELECT "id" FROM "parties" WHERE "id" = ${p.partyId}::uuid FOR UPDATE`;
  const settings = await loadFinanceSettings(tx);
  const payDateStr = formatCalendarDate(p.paymentDate);
  await resolveOpenFinancialYearAndCheckLock(tx, payDateStr);

  if (p.payeeType === 'CUSTOMER') {
    const availCredit = await getCustomerRefundableCredit(tx, p.partyId, p.id);
    if (toDecimal(p.amount).gt(availCredit)) {
      throw new AppError(
        'REFUND_EXCEEDS_CREDIT',
        `Customer refundable excess credit is ₹${formatMoney(availCredit)}; cannot refund ₹${formatMoney(p.amount)}`
      );
    }
  }

  const cashOrBankAcc = await resolveCashOrBankLedgerAccount(tx, p.paymentMode, p.companyBankAccountId);
  const { warnings: cashWarnings } = await checkCashOrBankSufficiency(tx, {
    paymentMode: p.paymentMode,
    cashOrBankAcc,
    amountD: toDecimal(p.amount),
    blockNegativeCash: Boolean(settings.finance.blockNegativeCash),
  });

  const lines = buildVendorPaymentPostingLines({
    payeeType: p.payeeType,
    payeeId: p.partyId,
    bankOrCashAccountId: cashOrBankAcc.id,
    amountPaid: String(p.amount),
  });

  const journalEntry = await postingService.postEntry(
    tx,
    {
      postingKey: `PAYMENT:${p.id}`,
      entryDate: payDateStr,
      voucherType: 'PAYMENT',
      sourceType: 'PAYMENT',
      sourceId: p.id,
      sourceNumber: p.paymentNumber,
      narration:
        p.payeeType === 'CUSTOMER'
          ? `Refund ${p.paymentNumber} to ${p.party.name} (${p.paymentMode})`
          : `Payment ${p.paymentNumber} to ${p.party.name} (${p.paymentMode})`,
      postedBy: approverId || p.submittedById || p.createdById,
      lines,
    },
    { isSystemCaller: true, ip, requestId }
  );

  await tx.payment.update({
    where: { id: p.id },
    data: {
      status: 'APPROVED',
      journalEntryId: journalEntry.id,
      approvedById: approverId,
      approvedAt: new Date(),
      unallocatedAmount: p.payeeType === 'VENDOR' ? formatMoney(p.amount) : '0.00',
      version: { increment: 1 },
    },
  });

  const pending = Array.isArray(p.pendingAllocations) ? p.pendingAllocations : [];
  for (const item of pending) {
    if (!item?.purchaseId || !item?.amount) continue;
    await settlementService.allocate(tx, {
      sourceType: 'PAYMENT',
      sourceId: p.id,
      targetType: 'PURCHASE',
      targetId: item.purchaseId,
      amount: item.amount,
      actorUserId: approverId || p.submittedById || p.createdById,
    });
  }

  await logActivity(tx, {
    userId: approverId,
    action: 'PAYMENT_APPROVED',
    entityType: 'payment',
    entityId: p.id,
    before: { status: 'PENDING_APPROVAL' },
    after: {
      status: 'APPROVED',
      paymentNumber: p.paymentNumber,
      journalEntryId: journalEntry.id,
      warnings: cashWarnings,
    },
    ip,
    requestId,
  });

  await emitDomainEvent(tx, {
    type: DOMAIN_EVENT_TYPES.PAYMENT_APPROVED,
    entityType: 'PAYMENT',
    entityId: p.id,
    payload: {
      paymentNumber: p.paymentNumber,
      payeeType: p.payeeType,
      partyId: p.partyId,
      amount: formatMoney(p.amount),
      paymentMode: p.paymentMode,
      journalEntryId: journalEntry.id,
      warnings: cashWarnings,
    },
  });

  return { payment: p, warnings: cashWarnings };
}

registerApprovalHandler('PAYMENT', {
  approvePermission: 'payments.approve',
  onApproved: async (tx, { entityId, actorUserId }, ctx = {}) => {
    await completePaymentApprovalInTx(tx, { paymentId: entityId, approverId: actorUserId, ip: ctx.ip || null, requestId: ctx.requestId || null });
  },
  onRejected: async (tx, { entityId }) => {
    await tx.payment.update({ where: { id: entityId }, data: { status: 'REJECTED', version: { increment: 1 } } });
  },
});

async function submitPaymentInTx(tx, id, { comment = null, actorUserId, canViewAll = true, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "payments" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const p = await tx.payment.findUnique({
    where: { id },
    include: { party: { select: { id: true, name: true, type: true } } },
  });
  if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
  if (!canViewAll && p.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only submit payment vouchers you created');
  }
  if (p.status !== 'DRAFT') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit payment in status ${p.status}`);
  }

  await tx.$executeRaw`SELECT "id" FROM "parties" WHERE "id" = ${p.partyId}::uuid FOR UPDATE`;
  const settings = await loadFinanceSettings(tx);
  const payDateStr = formatCalendarDate(p.paymentDate);
  await resolveOpenFinancialYearAndCheckLock(tx, payDateStr);

  if (p.payeeType === 'CUSTOMER') {
    const availCredit = await getCustomerRefundableCredit(tx, p.partyId, p.id);
    if (toDecimal(p.amount).gt(availCredit)) {
      throw new AppError(
        'REFUND_EXCEEDS_CREDIT',
        `Customer refundable excess credit is ₹${formatMoney(availCredit)}; cannot refund ₹${formatMoney(p.amount)}`
      );
    }
  }

  const cashOrBankAcc = await resolveCashOrBankLedgerAccount(tx, p.paymentMode, p.companyBankAccountId);
  await checkCashOrBankSufficiency(tx, {
    paymentMode: p.paymentMode,
    cashOrBankAcc,
    amountD: toDecimal(p.amount),
    blockNegativeCash: Boolean(settings.finance.blockNegativeCash),
  });

  let paymentNumber = p.paymentNumber;
  if (!paymentNumber) {
    paymentNumber = await nextVoucherNumber(tx, 'PAY', p.paymentDate, settings.operations.financialYearStartMonth || 4);
  }

  await tx.payment.update({
    where: { id },
    data: {
      paymentNumber,
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      version: { increment: 1 },
    },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'PAYMENT_SUBMITTED',
    entityType: 'payment',
    entityId: id,
    before: { status: p.status },
    after: { status: 'PENDING_APPROVAL', paymentNumber },
    ip,
    requestId,
  });

  await submitForApproval(
    tx,
    {
      entityType: 'PAYMENT',
      entityId: id,
      amount: formatMoney(p.amount),
      submittedById: actorUserId,
      comment,
      voucherNumber: paymentNumber,
      eventPrefix: 'PAYMENT',
      extraEventPayload: {
        payeeType: p.payeeType,
        partyId: p.partyId,
        partyName: p.party.name,
        amount: formatMoney(p.amount),
      },
    },
    { ip, requestId }
  );
}

async function createPayment(data, { actorUserId, ip = null, requestId = null }) {
  const payeeType = String(data.payeeType || 'VENDOR').toUpperCase();
  if (payeeType !== 'VENDOR' && payeeType !== 'CUSTOMER') {
    throw new AppError('VALIDATION_ERROR', 'payeeType must be VENDOR or CUSTOMER');
  }

  const created = await prisma.$transaction(async (tx) => {
    const settings = await loadFinanceSettings(tx);
    const payDateStr = data.paymentDate || getTodayIstDateString();
    const parsedDate = parseCalendarDate(payDateStr);
    if (!parsedDate) {
      throw new AppError('VALIDATION_ERROR', 'paymentDate must be YYYY-MM-DD', [
        { field: 'paymentDate', message: 'Invalid calendar date' },
      ]);
    }
    if (!settings.finance.allowFutureDate && payDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'paymentDate cannot be in the future', [
        { field: 'paymentDate', message: 'Future payment dates are disallowed' },
      ]);
    }
    await resolveOpenFinancialYearAndCheckLock(tx, payDateStr);

    const party = await tx.party.findUnique({ where: { id: data.partyId } });
    if (!party || party.type !== payeeType || !party.isActive) {
      throw new AppError('VALIDATION_ERROR', `Active ${payeeType} party not found`, [
        { field: 'partyId', message: `Valid active ${payeeType} required` },
      ]);
    }

    const amountD = toDecimal(data.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!amountD.gt(0)) {
      throw new AppError('VALIDATION_ERROR', 'amount must be greater than zero', [
        { field: 'amount', message: 'Amount must be > 0' },
      ]);
    }

    if (payeeType === 'CUSTOMER') {
      const availCredit = await getCustomerRefundableCredit(tx, party.id);
      if (amountD.gt(availCredit)) {
        throw new AppError(
          'REFUND_EXCEEDS_CREDIT',
          `Customer refundable excess credit is ₹${formatMoney(availCredit)}; cannot refund ₹${formatMoney(amountD)}`
        );
      }
    }

    const normalizedDetails = await validateAndNormalizePaymentDetails(tx, data, {
      amount: formatMoney(amountD),
      voucherDate: payDateStr,
      acknowledgeWarnings: Boolean(data.acknowledgeWarnings),
      confirmDuplicate: Boolean(data.confirmDuplicate),
      actorUserId,
      ip,
      requestId,
    });

    const cashOrBankAcc = await resolveCashOrBankLedgerAccount(
      tx,
      normalizedDetails.paymentMode,
      normalizedDetails.companyBankAccountId
    );
    const { warnings: balanceWarnings } = await checkCashOrBankSufficiency(tx, {
      paymentMode: normalizedDetails.paymentMode,
      cashOrBankAcc,
      amountD,
      blockNegativeCash: Boolean(settings.finance.blockNegativeCash),
    });

    const pendingAllocations = await validatePendingAllocations(tx, party.id, payeeType, amountD, data.allocations);

    const p = await tx.payment.create({
      data: {
        paymentDate: parsedDate,
        payeeType,
        partyId: party.id,
        amount: formatMoney(amountD),
        paymentMode: normalizedDetails.paymentMode,
        companyBankAccountId: normalizedDetails.companyBankAccountId,
        transactionId: normalizedDetails.transactionId,
        transactionIdNorm: normalizedDetails.transactionIdNorm,
        rrn: normalizedDetails.rrn,
        rrnNorm: normalizedDetails.rrnNorm,
        utr: normalizedDetails.utr,
        utrNorm: normalizedDetails.utrNorm,
        transactionDate: normalizedDetails.transactionDate,
        counterpartyBank: normalizedDetails.counterpartyBank,
        counterpartyUpi: normalizedDetails.counterpartyUpi,
        instrumentNumber: normalizedDetails.instrumentNumber,
        instrumentNumberNorm: normalizedDetails.instrumentNumberNorm,
        instrumentDate: normalizedDetails.instrumentDate,
        remarks: normalizedDetails.remarks,
        pendingAllocations,
        allocatedAmount: '0.00',
        unallocatedAmount: payeeType === 'VENDOR' ? formatMoney(amountD) : '0.00',
        status: 'DRAFT',
        confirmDuplicate: normalizedDetails.confirmDuplicate,
        duplicateRefDetails: normalizedDetails.duplicateRefDetails,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PAYMENT_CREATED',
      entityType: 'payment',
      entityId: p.id,
      after: {
        payeeType,
        partyId: party.id,
        amount: formatMoney(amountD),
        paymentMode: normalizedDetails.paymentMode,
      },
      ip,
      requestId,
    });

    if (data.submit) {
      await submitPaymentInTx(tx, p.id, { comment: data.comment || null, actorUserId, ip, requestId });
    }

    const legalCashWarn = await checkDailyCashLimitInTx(tx, {
      mode: normalizedDetails.paymentMode,
      amount: amountD,
      direction: 'OUT',
      partyId: party.id,
      partyType: party.type,
      voucherDate: payDateStr,
      settings: settings.finance,
    });
    const allWarnings = [
      ...normalizedDetails.warnings,
      ...balanceWarnings,
      ...(legalCashWarn ? [legalCashWarn] : []),
    ];
    return { id: p.id, warnings: allWarnings };
  }, TX_OPTS);

  return fetchFullPayment(prisma, created.id, { warnings: created.warnings });
}

async function listPayments(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.payeeType) where.payeeType = query.payeeType;
  if (query.partyId) where.partyId = query.partyId;
  if (query.vendorId) {
    where.payeeType = 'VENDOR';
    where.partyId = query.vendorId;
  }
  if (query.customerId) {
    where.payeeType = 'CUSTOMER';
    where.partyId = query.customerId;
  }
  if (query.paymentMode) where.paymentMode = query.paymentMode;
  if (query.status) where.status = query.status;
  if (query.reconciliationStatus) where.reconciliationStatus = query.reconciliationStatus;
  if (query.utr) where.utrNorm = String(query.utr).trim().toUpperCase();
  if (query.rrn) where.rrnNorm = String(query.rrn).trim().toUpperCase();
  if (query.transactionId) where.transactionIdNorm = String(query.transactionId).trim().toUpperCase();
  if (query.from || query.to) {
    where.paymentDate = {};
    if (query.from) where.paymentDate.gte = parseCalendarDate(query.from);
    if (query.to) where.paymentDate.lte = parseCalendarDate(query.to);
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { paymentNumber: { contains: term, mode: 'insensitive' } },
      { utr: { contains: term, mode: 'insensitive' } },
      { rrn: { contains: term, mode: 'insensitive' } },
      { transactionId: { contains: term, mode: 'insensitive' } },
      { party: { name: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      include: PAYMENT_LIST_INCLUDE,
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.payment.count({ where }),
  ]);

  return { items: rows.map((r) => serializePayment(r)), total, page, pageSize };
}

async function getPaymentById(id) {
  return fetchFullPayment(prisma, id);
}

async function updatePayment(id, data, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "payments" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.payment.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Payment voucher not found');
    if (existing.reconciliationStatus === 'RECONCILED') {
      throw new AppError('PAYMENT_RECONCILED', 'Reconciled payment vouchers cannot be modified');
    }
    if (existing.status !== 'DRAFT') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot edit payment in status ${existing.status}`);
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('VERSION_CONFLICT', 'Payment voucher was modified concurrently');
    }

    const settings = await loadFinanceSettings(tx);
    const payDateStr = data.paymentDate || formatCalendarDate(existing.paymentDate);
    const parsedDate = parseCalendarDate(payDateStr);
    if (!parsedDate) throw new AppError('VALIDATION_ERROR', 'paymentDate must be YYYY-MM-DD');
    if (!settings.finance.allowFutureDate && payDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'paymentDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, payDateStr);

    const amountD = data.amount !== undefined
      ? toDecimal(data.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : toDecimal(existing.amount);
    if (!amountD.gt(0)) throw new AppError('VALIDATION_ERROR', 'amount must be greater than zero');

    const normalizedDetails = await validateAndNormalizePaymentDetails(
      tx,
      {
        paymentMode: data.paymentMode || existing.paymentMode,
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
        amount: formatMoney(amountD),
        voucherDate: payDateStr,
        excludeEntityType: 'PAYMENT',
        excludeEntityId: id,
        acknowledgeWarnings: Boolean(data.acknowledgeWarnings),
        confirmDuplicate: Boolean(data.confirmDuplicate),
        actorUserId,
        ip,
        requestId,
      }
    );

    const pendingAllocations = data.allocations !== undefined
      ? await validatePendingAllocations(tx, existing.partyId, existing.payeeType, amountD, data.allocations)
      : existing.pendingAllocations;

    await tx.payment.update({
      where: { id },
      data: {
        paymentDate: parsedDate,
        amount: formatMoney(amountD),
        paymentMode: normalizedDetails.paymentMode,
        companyBankAccountId: normalizedDetails.companyBankAccountId,
        transactionId: normalizedDetails.transactionId,
        transactionIdNorm: normalizedDetails.transactionIdNorm,
        rrn: normalizedDetails.rrn,
        rrnNorm: normalizedDetails.rrnNorm,
        utr: normalizedDetails.utr,
        utrNorm: normalizedDetails.utrNorm,
        transactionDate: normalizedDetails.transactionDate,
        counterpartyBank: normalizedDetails.counterpartyBank,
        counterpartyUpi: normalizedDetails.counterpartyUpi,
        instrumentNumber: normalizedDetails.instrumentNumber,
        instrumentNumberNorm: normalizedDetails.instrumentNumberNorm,
        instrumentDate: normalizedDetails.instrumentDate,
        remarks: normalizedDetails.remarks,
        pendingAllocations,
        unallocatedAmount: existing.payeeType === 'VENDOR' ? formatMoney(amountD) : '0.00',
        confirmDuplicate: normalizedDetails.confirmDuplicate,
        duplicateRefDetails: normalizedDetails.duplicateRefDetails,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });
  }, TX_OPTS);

  return fetchFullPayment(prisma, id);
}

async function submitPayment(id, { comment = null } = {}, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await submitPaymentInTx(tx, id, { comment, actorUserId, ip, requestId });
  }, TX_OPTS);
  return fetchFullPayment(prisma, id);
}

async function actOnPayment(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id }, include: { party: { select: { name: true } } } });
    if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
    if (p.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot ${action.toLowerCase()} payment in status ${p.status}`);
    }
    await actOnApproval(
      tx,
      {
        entityType: 'PAYMENT',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: p.createdById,
        voucherNumber: p.paymentNumber,
        eventPrefix: 'PAYMENT',
        extraEventPayload: { partyId: p.partyId, partyName: p.party?.name || null, amount: formatMoney(p.amount) },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);
  return fetchFullPayment(prisma, id);
}

async function allocatePayment(id, { allocations }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "payments" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const p = await tx.payment.findUnique({ where: { id } });
    if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
    if (p.reconciliationStatus === 'RECONCILED') {
      throw new AppError('PAYMENT_RECONCILED', 'Reconciled payments cannot have allocations changed');
    }
    if (p.payeeType !== 'VENDOR') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Customer refunds cannot be allocated to vendor purchases');
    }
    for (const item of allocations) {
      await settlementService.allocate(tx, {
        sourceType: 'PAYMENT',
        sourceId: id,
        targetType: 'PURCHASE',
        targetId: item.purchaseId,
        amount: item.amount,
        actorUserId,
      });
    }
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PAYMENT_ALLOCATED',
      entityType: 'payment',
      entityId: id,
      after: { allocations },
      ip,
      requestId,
    });
  }, TX_OPTS);
  return fetchFullPayment(prisma, id);
}

async function deallocatePayment(id, { settlementId, reason }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id }, select: { id: true, reconciliationStatus: true } });
    if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
    if (p.reconciliationStatus === 'RECONCILED') {
      throw new AppError('PAYMENT_RECONCILED', 'Reconciled payments cannot be deallocated');
    }
    const settlement = await tx.settlement.findUnique({ where: { id: settlementId } });
    if (!settlement || settlement.sourceType !== 'PAYMENT' || settlement.sourceId !== id) {
      throw new AppError('NOT_FOUND', 'Settlement allocation not found on this payment');
    }
    await settlementService.reverseAllocation(tx, settlementId, { reason, actorUserId });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PAYMENT_DEALLOCATED',
      entityType: 'payment',
      entityId: id,
      after: { settlementId, reason },
      ip,
      requestId,
    });
  }, TX_OPTS);
  return fetchFullPayment(prisma, id);
}

async function cancelPayment(id, { reason, reversalDate = null }, { actorUserId, canCancelApproved = false, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required');
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "payments" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const p = await tx.payment.findUnique({ where: { id } });
    if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
    if (p.reconciliationStatus === 'RECONCILED') {
      throw new AppError('PAYMENT_RECONCILED', 'Reconciled payments cannot be cancelled');
    }
    if (p.status === 'CANCELLED' || p.status === 'REJECTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel payment in status ${p.status}`);
    }

    if (p.status === 'DRAFT' || p.status === 'PENDING_APPROVAL') {
      await tx.payment.update({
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
        action: 'PAYMENT_CANCELLED',
        entityType: 'payment',
        entityId: id,
        before: { status: p.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });
      return;
    }

    if (!canCancelApproved) {
      throw new AppError('FORBIDDEN', 'Missing permission payments.cancel to cancel an approved payment');
    }

    const revDateStr = reversalDate || formatCalendarDate(p.paymentDate);
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    await settlementService.reverseAllForSource(tx, 'PAYMENT', id, {
      reason: `Payment ${p.paymentNumber} cancelled: ${trimmedReason}`,
      actorUserId,
    });

    if (p.journalEntryId) {
      await postingService.reverseEntry(
        tx,
        {
          entryId: p.journalEntryId,
          reversalDate: revDateStr,
          reason: `Cancel ${p.paymentNumber}: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        { ip, requestId }
      );
    }

    await tx.payment.update({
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
      action: 'PAYMENT_CANCELLED',
      entityType: 'payment',
      entityId: id,
      before: { status: 'APPROVED', paymentNumber: p.paymentNumber },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.PAYMENT_CANCELLED,
      entityType: 'PAYMENT',
      entityId: id,
      payload: { paymentNumber: p.paymentNumber, partyId: p.partyId, payeeType: p.payeeType, reason: trimmedReason },
    });
  }, TX_OPTS);

  return fetchFullPayment(prisma, id);
}

async function listPaymentsForPurchase(purchaseId) {
  const pur = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, voucherNumber: true, vendorId: true, netPayable: true, paidAmount: true, paymentStatus: true, status: true },
  });
  if (!pur) throw new AppError('NOT_FOUND', 'Purchase voucher not found');

  const settlements = await prisma.settlement.findMany({
    where: { targetType: 'PURCHASE', targetId: purchaseId },
    orderBy: { createdAt: 'desc' },
  });

  const payIds = settlements.filter((s) => s.sourceType === 'PAYMENT').map((s) => s.sourceId);
  const noteIds = settlements.filter((s) => s.sourceType === 'DEBIT_NOTE').map((s) => s.sourceId);

  const [payments, notes] = await Promise.all([
    payIds.length
      ? prisma.payment.findMany({
          where: { id: { in: payIds } },
          select: { id: true, paymentNumber: true, paymentDate: true, paymentMode: true, utr: true, rrn: true, status: true, reconciliationStatus: true },
        })
      : [],
    noteIds.length
      ? prisma.adjustmentNote.findMany({
          where: { id: { in: noteIds } },
          select: { id: true, noteNumber: true, noteDate: true, noteType: true, status: true },
        })
      : [],
  ]);

  const payMap = new Map(payments.map((x) => [x.id, x]));
  const noteMap = new Map(notes.map((x) => [x.id, x]));

  const balancePayable = Decimal.max(0, toDecimal(pur.netPayable).minus(toDecimal(pur.paidAmount || 0))).toDecimalPlaces(2);

  return {
    purchase: {
      id: pur.id,
      voucherNumber: pur.voucherNumber,
      netPayable: formatMoney(pur.netPayable),
      paidAmount: formatMoney(pur.paidAmount),
      balancePayable: formatMoney(balancePayable),
      paymentStatus: pur.paymentStatus,
    },
    settlements: settlements.map((s) => ({
      id: s.id,
      sourceType: s.sourceType,
      sourceId: s.sourceId,
      amount: formatMoney(s.amount),
      status: s.status,
      createdAt: s.createdAt,
      reversedAt: s.reversedAt,
      reverseReason: s.reverseReason,
      payment: payMap.get(s.sourceId)
        ? { ...payMap.get(s.sourceId), paymentDate: formatCalendarDate(payMap.get(s.sourceId).paymentDate) }
        : null,
      note: noteMap.get(s.sourceId)
        ? { ...noteMap.get(s.sourceId), noteDate: formatCalendarDate(noteMap.get(s.sourceId).noteDate) }
        : null,
    })),
  };
}

async function recordPaymentForPurchase(purchaseId, data, { actorUserId, ip = null, requestId = null }) {
  const pur = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, voucherNumber: true, vendorId: true, netPayable: true, paidAmount: true, status: true },
  });
  if (!pur) throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  if (pur.status !== 'APPROVED') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Payments can only be recorded against APPROVED purchases');
  }

  const retAgg = await prisma.purchaseReturn.aggregate({
    where: { purchaseId, status: 'APPROVED' },
    _sum: { netAmount: true },
  });
  const effectivePayable = Decimal.max(0, toDecimal(pur.netPayable).minus(toDecimal(retAgg._sum.netAmount || 0))).toDecimalPlaces(2);
  const balance = Decimal.max(0, effectivePayable.minus(toDecimal(pur.paidAmount || 0))).toDecimalPlaces(2);
  const payAmt = data.amount !== undefined ? toDecimal(data.amount).toDecimalPlaces(2) : balance;

  if (!payAmt.gt(0)) {
    throw new AppError('ALLOCATION_EXCEEDS_BALANCE', 'Purchase already has zero remaining balance payable');
  }

  return createPayment(
    {
      ...data,
      payeeType: 'VENDOR',
      partyId: pur.vendorId,
      paymentDate: data.paymentDate || getTodayIstDateString(),
      amount: formatMoney(payAmt),
      submit: data.submit !== undefined ? data.submit : true,
      allocations: [{ purchaseId: pur.id, amount: formatMoney(Decimal.min(payAmt, balance)) }],
    },
    { actorUserId, ip, requestId }
  );
}

async function uploadPaymentAttachment(id, file, { kind = 'payment_screenshot', actorUserId, ip = null, requestId = null }) {
  const p = await prisma.payment.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
  return financeAttachmentService.uploadFinanceAttachment({
    ownerType: 'PAYMENT',
    ownerId: id,
    docStatus: p.status,
    kind,
    file,
    actorUserId,
    ip,
    requestId,
  });
}

async function deletePaymentAttachment(id, attId, { actorUserId, ip = null, requestId = null }) {
  const p = await prisma.payment.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!p) throw new AppError('NOT_FOUND', 'Payment voucher not found');
  return financeAttachmentService.deleteFinanceAttachment({
    ownerType: 'PAYMENT',
    ownerId: id,
    docStatus: p.status,
    attId,
    actorUserId,
    ip,
    requestId,
  });
}

async function getPaymentAttachmentUrls(id, attId, { actorUserId, ip = null, requestId = null }) {
  return financeAttachmentService.getSignedAccessLinks({
    ownerType: 'PAYMENT',
    ownerId: id,
    attId,
    routePrefix: '/api/v1/payments',
    actorUserId,
    ip,
    requestId,
  });
}

async function readPaymentAttachment(id, attId, { mode, token, actorUserId, ip = null, requestId = null }) {
  return financeAttachmentService.readAttachmentForDelivery({
    ownerType: 'PAYMENT',
    ownerId: id,
    attId,
    mode,
    token,
    actorUserId,
    ip,
    requestId,
  });
}

module.exports = {
  serializePayment,
  createPayment,
  listPayments,
  getPaymentById,
  updatePayment,
  submitPayment,
  actOnPayment,
  allocatePayment,
  deallocatePayment,
  cancelPayment,
  listPaymentsForPurchase,
  recordPaymentForPurchase,
  uploadPaymentAttachment,
  deletePaymentAttachment,
  getPaymentAttachmentUrls,
  readPaymentAttachment,
  checkCashOrBankSufficiency,
  loadFinanceSettings,
};
