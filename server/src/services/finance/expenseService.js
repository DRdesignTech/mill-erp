const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, roundHalfUp, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const postingService = require('../accounting/postingService');
const { buildExpensePostingLines } = require('../accounting/postingRules/expensePostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const {
  validateAndNormalizePaymentDetails,
  resolveCashOrBankLedgerAccount,
} = require('./paymentDetailsService');
const { checkCashOrBankSufficiency, loadFinanceSettings } = require('./paymentService');
const financeAttachmentService = require('./financeAttachmentService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

const EXPENSE_LIST_INCLUDE = {
  category: {
    select: {
      id: true,
      code: true,
      name: true,
      account: { select: { id: true, code: true, name: true } },
    },
  },
  companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
};

const EXPENSE_DETAIL_INCLUDE = {
  ...EXPENSE_LIST_INCLUDE,
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  reconciledBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
};

function computeExpenseTax({ amount, gstApplicable = false, gstRate = 0, isInterState = false }) {
  const amtD = toDecimal(amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (!amtD.gt(0)) {
    throw new AppError('VALIDATION_ERROR', 'Expense amount must be greater than zero', [
      { field: 'amount', message: 'Amount must be > 0' },
    ]);
  }

  let gstRateD = new Decimal(0);
  let cgstD = new Decimal(0);
  let sgstD = new Decimal(0);
  let igstD = new Decimal(0);

  if (gstApplicable && toDecimal(gstRate || 0).gt(0)) {
    gstRateD = toDecimal(gstRate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (isInterState) {
      igstD = roundHalfUp(amtD.times(gstRateD).div(100));
    } else {
      const halfRate = gstRateD.div(2);
      cgstD = roundHalfUp(amtD.times(halfRate).div(100));
      sgstD = roundHalfUp(amtD.times(halfRate).div(100));
    }
  }

  const totalD = amtD.plus(cgstD).plus(sgstD).plus(igstD).toDecimalPlaces(2);
  return {
    amount: formatMoney(amtD),
    gstApplicable: Boolean(gstApplicable && gstRateD.gt(0)),
    gstRate: gstRateD.toFixed(2),
    cgstAmount: formatMoney(cgstD),
    sgstAmount: formatMoney(sgstD),
    igstAmount: formatMoney(igstD),
    totalAmount: formatMoney(totalD),
  };
}

function serializeExpense(e, extra = {}) {
  if (!e) return null;
  return {
    id: e.id,
    expenseNumber: e.expenseNumber,
    expenseDate: formatCalendarDate(e.expenseDate),
    categoryId: e.categoryId,
    category: e.category || null,
    payeeName: e.payeeName,
    description: e.description,
    amount: formatMoney(e.amount),
    gstApplicable: Boolean(e.gstApplicable),
    gstRate: toDecimal(e.gstRate || 0).toFixed(2),
    cgstAmount: formatMoney(e.cgstAmount),
    sgstAmount: formatMoney(e.sgstAmount),
    igstAmount: formatMoney(e.igstAmount),
    totalAmount: formatMoney(e.totalAmount),
    paymentMode: e.paymentMode,
    companyBankAccountId: e.companyBankAccountId,
    companyBankAccount: e.companyBankAccount || null,
    transactionId: e.transactionId,
    rrn: e.rrn,
    utr: e.utr,
    transactionDate: formatCalendarDate(e.transactionDate),
    counterpartyBank: e.counterpartyBank,
    counterpartyUpi: e.counterpartyUpi,
    instrumentNumber: e.instrumentNumber,
    instrumentDate: formatCalendarDate(e.instrumentDate),
    remarks: e.remarks,
    status: e.status,
    reconciliationStatus: e.reconciliationStatus,
    reconciledAt: e.reconciledAt,
    reconciledById: e.reconciledById,
    reconciledBy: e.reconciledBy || null,
    bankStatementRowId: e.bankStatementRowId,
    journalEntryId: e.journalEntryId,
    journalEntry: e.journalEntry
      ? {
          ...e.journalEntry,
          entryDate: formatCalendarDate(e.journalEntry.entryDate),
          totalAmount: formatMoney(e.journalEntry.totalAmount),
        }
      : null,
    confirmDuplicate: e.confirmDuplicate,
    duplicateRefDetails: e.duplicateRefDetails,
    createdById: e.createdById,
    createdBy: e.createdBy || null,
    updatedById: e.updatedById,
    updatedBy: e.updatedBy || null,
    submittedById: e.submittedById,
    submittedBy: e.submittedBy || null,
    submittedAt: e.submittedAt,
    approvedById: e.approvedById,
    approvedBy: e.approvedBy || null,
    approvedAt: e.approvedAt,
    cancelledById: e.cancelledById,
    cancelledBy: e.cancelledBy || null,
    cancelledAt: e.cancelledAt,
    cancelReason: e.cancelReason,
    version: e.version,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    ...(extra.attachments !== undefined ? { attachments: extra.attachments } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
    ...(extra.warnings !== undefined ? { warnings: extra.warnings } : {}),
  };
}

// ==================== EXPENSE CATEGORIES ====================

async function listCategories({ isActive } = {}) {
  const where = {};
  if (isActive === 'true' || isActive === true) where.isActive = true;
  if (isActive === 'false' || isActive === false) where.isActive = false;

  return prisma.expenseCategory.findMany({
    where,
    include: { account: { select: { id: true, code: true, name: true, isActive: true } } },
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
  });
}

async function createCategory(data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const code = String(data.code || data.name.replace(/[^A-Za-z0-9]+/g, '_'))
      .trim()
      .toUpperCase()
      .slice(0, 30);
    const name = String(data.name).trim();

    const conflict = await tx.expenseCategory.findFirst({
      where: { OR: [{ code }, { name: { equals: name, mode: 'insensitive' } }] },
    });
    if (conflict) {
      throw new AppError('CONFLICT', `Expense category "${conflict.name}" (${conflict.code}) already exists`);
    }

    let accountId = data.accountId || null;
    if (accountId) {
      const acc = await tx.account.findUnique({
        where: { id: accountId },
        include: { group: true },
      });
      if (!acc || !acc.isActive || acc.group.nature !== 'EXPENSE') {
        throw new AppError('VALIDATION_ERROR', 'Linked ledger account must be an active EXPENSE account', [
          { field: 'accountId', message: 'Valid active EXPENSE ledger account required' },
        ]);
      }
    } else {
      const expGroup = await tx.accountGroup.findFirst({
        where: { code: 'IND_EXP' },
      });
      if (!expGroup) {
        throw new AppError('INTERNAL_ERROR', 'Indirect Expenses account group (IND_EXP) not found');
      }
      const existingCodes = new Set(
        (await tx.account.findMany({ select: { code: true } })).map((a) => a.code)
      );
      let nextCode = 6201;
      while (existingCodes.has(String(nextCode))) {
        nextCode += 1;
      }
      const createdAcc = await tx.account.create({
        data: {
          code: String(nextCode),
          name: `${name} Expense`,
          groupId: expGroup.id,
          controlType: 'NONE',
          isSystem: false,
          isActive: true,
          allowManualPosting: true,
          normalSide: 'DEBIT',
        },
      });
      accountId = createdAcc.id;
    }

    const cat = await tx.expenseCategory.create({
      data: {
        code,
        name,
        accountId,
        description: data.description ? String(data.description).trim() : null,
        isSystem: false,
        isActive: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
      include: { account: { select: { id: true, code: true, name: true, isActive: true } } },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'EXPENSE_CATEGORY_CREATED',
      entityType: 'expense_category',
      entityId: cat.id,
      after: { code: cat.code, name: cat.name, accountId: cat.accountId },
      ip,
      requestId,
    });

    return cat;
  });
}

async function updateCategory(id, data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.expenseCategory.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Expense category not found');

    if (data.name && data.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await tx.expenseCategory.findFirst({
        where: { name: { equals: data.name.trim(), mode: 'insensitive' }, id: { not: id } },
      });
      if (dup) throw new AppError('CONFLICT', `Expense category name "${data.name.trim()}" already exists`);
    }

    const updated = await tx.expenseCategory.update({
      where: { id },
      data: {
        name: data.name !== undefined ? String(data.name).trim() : existing.name,
        description: data.description !== undefined ? (data.description ? String(data.description).trim() : null) : existing.description,
        isActive: data.isActive !== undefined ? Boolean(data.isActive) : existing.isActive,
        updatedById: actorUserId,
      },
      include: { account: { select: { id: true, code: true, name: true, isActive: true } } },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'EXPENSE_CATEGORY_UPDATED',
      entityType: 'expense_category',
      entityId: id,
      before: { name: existing.name, isActive: existing.isActive },
      after: { name: updated.name, isActive: updated.isActive },
      ip,
      requestId,
    });

    return updated;
  });
}

// ==================== EXPENSES ====================

async function fetchFullExpense(tx, id, extra = {}) {
  const client = tx || prisma;
  const e = await client.expense.findUnique({ where: { id }, include: EXPENSE_DETAIL_INCLUDE });
  if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');

  const [attachments, approvalHistory] = await Promise.all([
    financeAttachmentService.listAttachmentsForOwner(client, 'EXPENSE', id),
    getApprovalHistoryForEntity('EXPENSE', id, client),
  ]);

  return serializeExpense(e, { attachments, approvalHistory, ...extra });
}

async function completeExpenseApprovalInTx(tx, { expenseId, approverId = null, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "expenses" WHERE "id" = ${expenseId}::uuid FOR UPDATE`;
  const e = await tx.expense.findUnique({
    where: { id: expenseId },
    include: { category: { include: { account: true } } },
  });
  if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');
  if (e.status === 'APPROVED') return { expense: e, warnings: [] };
  if (e.status !== 'PENDING_APPROVAL') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve expense in status ${e.status}`);
  }

  const settings = await loadFinanceSettings(tx);
  const expDateStr = formatCalendarDate(e.expenseDate);
  await resolveOpenFinancialYearAndCheckLock(tx, expDateStr);

  const cashOrBankAcc = await resolveCashOrBankLedgerAccount(tx, e.paymentMode, e.companyBankAccountId);
  const { warnings: cashWarnings } = await checkCashOrBankSufficiency(tx, {
    paymentMode: e.paymentMode,
    cashOrBankAcc,
    amountD: toDecimal(e.totalAmount),
    blockNegativeCash: Boolean(settings.finance.blockNegativeCash),
  });

  const lines = buildExpensePostingLines({
    expenseAccountId: e.category.accountId,
    amount: String(e.amount),
    cgstAmount: String(e.cgstAmount),
    sgstAmount: String(e.sgstAmount),
    igstAmount: String(e.igstAmount),
    isPaid: true,
    bankOrCashAccountId: cashOrBankAcc.id,
    totalPayable: String(e.totalAmount),
    narration: `${e.category.name}: ${e.description}`,
  });

  const journalEntry = await postingService.postEntry(
    tx,
    {
      postingKey: `EXPENSE:${e.id}`,
      entryDate: expDateStr,
      voucherType: 'EXPENSE',
      sourceType: 'EXPENSE',
      sourceId: e.id,
      sourceNumber: e.expenseNumber,
      narration: `Expense ${e.expenseNumber} (${e.category.name}) - ${e.description}`,
      postedBy: approverId || e.submittedById || e.createdById,
      lines,
    },
    { isSystemCaller: true, ip, requestId }
  );

  await tx.expense.update({
    where: { id: e.id },
    data: {
      status: 'APPROVED',
      journalEntryId: journalEntry.id,
      approvedById: approverId,
      approvedAt: new Date(),
      version: { increment: 1 },
    },
  });

  await logActivity(tx, {
    userId: approverId,
    action: 'EXPENSE_APPROVED',
    entityType: 'expense',
    entityId: e.id,
    before: { status: 'PENDING_APPROVAL' },
    after: {
      status: 'APPROVED',
      expenseNumber: e.expenseNumber,
      journalEntryId: journalEntry.id,
      warnings: cashWarnings,
    },
    ip,
    requestId,
  });

  await emitDomainEvent(tx, {
    type: DOMAIN_EVENT_TYPES.EXPENSE_APPROVED,
    entityType: 'EXPENSE',
    entityId: e.id,
    payload: {
      expenseNumber: e.expenseNumber,
      categoryId: e.categoryId,
      categoryName: e.category.name,
      totalAmount: formatMoney(e.totalAmount),
      journalEntryId: journalEntry.id,
    },
  });

  return { expense: e, warnings: cashWarnings };
}

registerApprovalHandler('EXPENSE', {
  approvePermission: 'expenses.approve',
  onApproved: async (tx, { entityId, actorUserId }, ctx = {}) => {
    await completeExpenseApprovalInTx(tx, { expenseId: entityId, approverId: actorUserId, ip: ctx.ip || null, requestId: ctx.requestId || null });
  },
  onRejected: async (tx, { entityId }) => {
    await tx.expense.update({ where: { id: entityId }, data: { status: 'REJECTED', version: { increment: 1 } } });
  },
});

async function submitExpenseInTx(tx, id, { comment = null, actorUserId, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "expenses" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const e = await tx.expense.findUnique({
    where: { id },
    include: { category: { select: { name: true } } },
  });
  if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');
  if (e.status !== 'DRAFT') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit expense in status ${e.status}`);
  }

  const settings = await loadFinanceSettings(tx);
  const expDateStr = formatCalendarDate(e.expenseDate);
  await resolveOpenFinancialYearAndCheckLock(tx, expDateStr);

  const cashOrBankAcc = await resolveCashOrBankLedgerAccount(tx, e.paymentMode, e.companyBankAccountId);
  await checkCashOrBankSufficiency(tx, {
    paymentMode: e.paymentMode,
    cashOrBankAcc,
    amountD: toDecimal(e.totalAmount),
    blockNegativeCash: Boolean(settings.finance.blockNegativeCash),
  });

  let expenseNumber = e.expenseNumber;
  if (!expenseNumber) {
    expenseNumber = await nextVoucherNumber(tx, 'EXP', e.expenseDate, settings.operations.financialYearStartMonth || 4);
  }

  await tx.expense.update({
    where: { id },
    data: {
      expenseNumber,
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      version: { increment: 1 },
    },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'EXPENSE_SUBMITTED',
    entityType: 'expense',
    entityId: id,
    before: { status: e.status },
    after: { status: 'PENDING_APPROVAL', expenseNumber },
    ip,
    requestId,
  });

  await submitForApproval(
    tx,
    {
      entityType: 'EXPENSE',
      entityId: id,
      amount: formatMoney(e.totalAmount),
      submittedById: actorUserId,
      comment,
      voucherNumber: expenseNumber,
      eventPrefix: 'EXPENSE',
      extraEventPayload: {
        categoryId: e.categoryId,
        categoryName: e.category.name,
        totalAmount: formatMoney(e.totalAmount),
      },
    },
    { ip, requestId }
  );
}

async function createExpense(data, { actorUserId, ip = null, requestId = null }) {
  const created = await prisma.$transaction(async (tx) => {
    const settings = await loadFinanceSettings(tx);
    const expDateStr = data.expenseDate || getTodayIstDateString();
    const parsedDate = parseCalendarDate(expDateStr);
    if (!parsedDate) {
      throw new AppError('VALIDATION_ERROR', 'expenseDate must be YYYY-MM-DD');
    }
    if (!settings.finance.allowFutureDate && expDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'expenseDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, expDateStr);

    const category = await tx.expenseCategory.findUnique({ where: { id: data.categoryId } });
    if (!category || !category.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Active expense category not found', [
        { field: 'categoryId', message: 'Valid active expense category required' },
      ]);
    }

    const tax = computeExpenseTax({
      amount: data.amount,
      gstApplicable: Boolean(data.gstApplicable),
      gstRate: data.gstRate || 0,
      isInterState: Boolean(data.isInterState),
    });

    const normalizedDetails = await validateAndNormalizePaymentDetails(tx, data, {
      amount: tax.totalAmount,
      voucherDate: expDateStr,
      excludeEntityType: 'EXPENSE',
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
      amountD: toDecimal(tax.totalAmount),
      blockNegativeCash: Boolean(settings.finance.blockNegativeCash),
    });

    const e = await tx.expense.create({
      data: {
        expenseDate: parsedDate,
        categoryId: category.id,
        payeeName: data.payeeName ? String(data.payeeName).trim() : null,
        description: String(data.description).trim(),
        amount: tax.amount,
        gstApplicable: tax.gstApplicable,
        gstRate: tax.gstRate,
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        totalAmount: tax.totalAmount,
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
        status: 'DRAFT',
        reconciliationStatus: normalizedDetails.paymentMode === 'CASH' ? 'NOT_APPLICABLE' : 'NOT_RECONCILED',
        confirmDuplicate: normalizedDetails.confirmDuplicate,
        duplicateRefDetails: normalizedDetails.duplicateRefDetails,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'EXPENSE_CREATED',
      entityType: 'expense',
      entityId: e.id,
      after: { categoryId: category.id, totalAmount: tax.totalAmount, paymentMode: normalizedDetails.paymentMode },
      ip,
      requestId,
    });

    if (data.submit) {
      await submitExpenseInTx(tx, e.id, { comment: data.comment || null, actorUserId, ip, requestId });
    }

    return { id: e.id, warnings: [...normalizedDetails.warnings, ...balanceWarnings] };
  }, TX_OPTS);

  return fetchFullExpense(prisma, created.id, { warnings: created.warnings });
}

async function listExpenses(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.categoryId) where.categoryId = query.categoryId;
  if (query.paymentMode) where.paymentMode = query.paymentMode;
  if (query.status) where.status = query.status;
  if (query.from || query.to) {
    where.expenseDate = {};
    if (query.from) where.expenseDate.gte = parseCalendarDate(query.from);
    if (query.to) where.expenseDate.lte = parseCalendarDate(query.to);
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { expenseNumber: { contains: term, mode: 'insensitive' } },
      { payeeName: { contains: term, mode: 'insensitive' } },
      { description: { contains: term, mode: 'insensitive' } },
      { utr: { contains: term, mode: 'insensitive' } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.expense.findMany({
      where,
      include: EXPENSE_LIST_INCLUDE,
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.expense.count({ where }),
  ]);

  return { items: rows.map((r) => serializeExpense(r)), total, page, pageSize };
}

async function getExpenseById(id) {
  return fetchFullExpense(prisma, id);
}

async function submitExpense(id, { comment = null } = {}, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await submitExpenseInTx(tx, id, { comment, actorUserId, ip, requestId });
  }, TX_OPTS);
  return fetchFullExpense(prisma, id);
}

async function actOnExpense(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const e = await tx.expense.findUnique({ where: { id }, include: { category: { select: { name: true } } } });
    if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');
    if (e.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot ${action.toLowerCase()} expense in status ${e.status}`);
    }
    await actOnApproval(
      tx,
      {
        entityType: 'EXPENSE',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: e.createdById,
        voucherNumber: e.expenseNumber,
        eventPrefix: 'EXPENSE',
        extraEventPayload: { categoryId: e.categoryId, categoryName: e.category?.name || null, totalAmount: formatMoney(e.totalAmount) },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);
  return fetchFullExpense(prisma, id);
}

async function cancelExpense(id, { reason, reversalDate = null }, { actorUserId, canCancelApproved = false, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required');
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "expenses" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const e = await tx.expense.findUnique({ where: { id } });
    if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');
    if (e.reconciliationStatus === 'RECONCILED') {
      throw new AppError('PAYMENT_RECONCILED', 'Reconciled expenses cannot be cancelled');
    }
    if (e.status === 'CANCELLED' || e.status === 'REJECTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel expense in status ${e.status}`);
    }

    if (e.status === 'DRAFT' || e.status === 'PENDING_APPROVAL') {
      await tx.expense.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledById: actorUserId, cancelledAt: new Date(), cancelReason: trimmedReason, version: { increment: 1 } },
      });
      await logActivity(tx, {
        userId: actorUserId,
        action: 'EXPENSE_CANCELLED',
        entityType: 'expense',
        entityId: id,
        before: { status: e.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });
      return;
    }

    if (!canCancelApproved) {
      throw new AppError('FORBIDDEN', 'Missing permission expenses.cancel to cancel an approved expense');
    }

    const revDateStr = reversalDate || formatCalendarDate(e.expenseDate);
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    if (e.journalEntryId) {
      await postingService.reverseEntry(
        tx,
        {
          entryId: e.journalEntryId,
          reversalDate: revDateStr,
          reason: `Cancel ${e.expenseNumber}: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        { ip, requestId }
      );
    }

    await tx.expense.update({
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
      action: 'EXPENSE_CANCELLED',
      entityType: 'expense',
      entityId: id,
      before: { status: 'APPROVED', expenseNumber: e.expenseNumber },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullExpense(prisma, id);
}

async function getExpenseByCategoryReport({ from = null, to = null } = {}) {
  const where = { status: 'APPROVED' };
  if (from || to) {
    where.expenseDate = {};
    if (from) where.expenseDate.gte = parseCalendarDate(from);
    if (to) where.expenseDate.lte = parseCalendarDate(to);
  }

  const expenses = await prisma.expense.findMany({
    where,
    include: {
      category: {
        select: { id: true, code: true, name: true, account: { select: { id: true, code: true, name: true } } },
      },
    },
    orderBy: { expenseDate: 'asc' },
  });

  const catMap = new Map();
  const monthMap = new Map();
  let grandBaseD = new Decimal(0);
  let grandGstD = new Decimal(0);
  let grandTotalD = new Decimal(0);

  for (const e of expenses) {
    const baseD = toDecimal(e.amount);
    const gstD = toDecimal(e.cgstAmount).plus(e.sgstAmount).plus(e.igstAmount);
    const totD = toDecimal(e.totalAmount);

    grandBaseD = grandBaseD.plus(baseD);
    grandGstD = grandGstD.plus(gstD);
    grandTotalD = grandTotalD.plus(totD);

    if (!catMap.has(e.categoryId)) {
      catMap.set(e.categoryId, {
        categoryId: e.category.id,
        categoryCode: e.category.code,
        categoryName: e.category.name,
        accountCode: e.category.account?.code || null,
        accountName: e.category.account?.name || null,
        count: 0,
        baseAmount: new Decimal(0),
        gstAmount: new Decimal(0),
        totalAmount: new Decimal(0),
      });
    }
    const c = catMap.get(e.categoryId);
    c.count += 1;
    c.baseAmount = c.baseAmount.plus(baseD);
    c.gstAmount = c.gstAmount.plus(gstD);
    c.totalAmount = c.totalAmount.plus(totD);

    const monthKey = formatCalendarDate(e.expenseDate).slice(0, 7);
    if (!monthMap.has(monthKey)) {
      monthMap.set(monthKey, { month: monthKey, count: 0, totalAmount: new Decimal(0) });
    }
    const m = monthMap.get(monthKey);
    m.count += 1;
    m.totalAmount = m.totalAmount.plus(totD);
  }

  const categories = [...catMap.values()]
    .sort((a, b) => b.totalAmount.comparedTo(a.totalAmount))
    .map((c) => ({
      ...c,
      baseAmount: formatMoney(c.baseAmount),
      gstAmount: formatMoney(c.gstAmount),
      totalAmount: formatMoney(c.totalAmount),
      sharePercent: grandTotalD.gt(0)
        ? c.totalAmount.div(grandTotalD).times(100).toDecimalPlaces(2).toFixed(2)
        : '0.00',
    }));

  const byMonth = [...monthMap.values()].map((m) => ({
    month: m.month,
    count: m.count,
    totalAmount: formatMoney(m.totalAmount),
  }));

  return {
    from,
    to,
    totalCount: expenses.length,
    totals: {
      baseAmount: formatMoney(grandBaseD),
      gstAmount: formatMoney(grandGstD),
      totalAmount: formatMoney(grandTotalD),
    },
    categories,
    byMonth,
  };
}

async function uploadExpenseAttachment(id, file, { kind = 'expense_bill', actorUserId, ip = null, requestId = null }) {
  const e = await prisma.expense.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');
  return financeAttachmentService.uploadFinanceAttachment({
    ownerType: 'EXPENSE',
    ownerId: id,
    docStatus: e.status,
    kind,
    file,
    actorUserId,
    ip,
    requestId,
  });
}

async function deleteExpenseAttachment(id, attId, { actorUserId, ip = null, requestId = null }) {
  const e = await prisma.expense.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!e) throw new AppError('NOT_FOUND', 'Expense voucher not found');
  return financeAttachmentService.deleteFinanceAttachment({
    ownerType: 'EXPENSE',
    ownerId: id,
    docStatus: e.status,
    attId,
    actorUserId,
    ip,
    requestId,
  });
}

async function getExpenseAttachmentUrls(id, attId, { actorUserId, ip = null, requestId = null }) {
  return financeAttachmentService.getSignedAccessLinks({
    ownerType: 'EXPENSE',
    ownerId: id,
    attId,
    routePrefix: '/api/v1/expenses',
    actorUserId,
    ip,
    requestId,
  });
}

async function readExpenseAttachment(id, attId, { mode, token, actorUserId, ip = null, requestId = null }) {
  return financeAttachmentService.readAttachmentForDelivery({
    ownerType: 'EXPENSE',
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
  listCategories,
  createCategory,
  updateCategory,
  createExpense,
  listExpenses,
  getExpenseById,
  submitExpense,
  actOnExpense,
  cancelExpense,
  getExpenseByCategoryReport,
  uploadExpenseAttachment,
  deleteExpenseAttachment,
  getExpenseAttachmentUrls,
  readExpenseAttachment,
};
