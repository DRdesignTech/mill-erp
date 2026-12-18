const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, roundHalfUp, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveOpenFinancialYearAndCheckLock } = require('../accounting/financialYearService');
const postingService = require('../accounting/postingService');
const { buildAdjustmentNotePostingLines } = require('../accounting/postingRules/creditDebitNotePostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const { formatQty } = require('../purchases/purchaseCalculator');
const { determinePlaceOfSupplyState } = require('../sales/gstCalculator');
const settlementService = require('./settlementService');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

const NOTE_TYPES = ['SALES_CREDIT', 'SALES_DEBIT', 'PURCHASE_DEBIT', 'PURCHASE_CREDIT'];
const REASON_CATEGORIES = ['RATE_DIFFERENCE', 'WEIGHT_DIFFERENCE', 'QUALITY_DEDUCTION', 'SHORTAGE', 'GOODS_RETURN', 'OTHER'];

function isCreditSeriesNote(noteType) {
  return noteType === 'SALES_CREDIT' || noteType === 'PURCHASE_CREDIT';
}

function getExpectedPartyType(noteType) {
  return noteType === 'SALES_CREDIT' || noteType === 'SALES_DEBIT' ? 'CUSTOMER' : 'VENDOR';
}

settlementService.registerSourceHandler('CREDIT_NOTE', {
  lockAndLoad: async (tx, id) => {
    const rows = await tx.$queryRaw`
      SELECT "id", "note_number", "note_type", "party_id", "total_amount", "status"
      FROM "adjustment_notes"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (!rows || rows.length === 0) throw new AppError('NOT_FOUND', 'Credit note not found');
    const n = rows[0];
    if (n.note_type !== 'SALES_CREDIT') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Only SALES_CREDIT notes allocate to sales invoices');
    }
    return {
      id: n.id,
      number: n.note_number,
      partyId: n.party_id,
      totalAmount: toDecimal(n.total_amount),
      status: n.status,
    };
  },
  refresh: async (tx, id) => {
    const n = await tx.adjustmentNote.findUnique({ where: { id }, select: { id: true, totalAmount: true } });
    if (!n) return null;
    const agg = await tx.settlement.aggregate({
      where: { sourceType: 'CREDIT_NOTE', sourceId: id, status: 'ACTIVE' },
      _sum: { amount: true },
    });
    const allocated = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
    const total = toDecimal(n.totalAmount).toDecimalPlaces(2);
    const unallocated = Decimal.max(0, total.minus(allocated)).toDecimalPlaces(2);
    return tx.adjustmentNote.update({
      where: { id },
      data: { allocatedAmount: formatMoney(allocated), unallocatedAmount: formatMoney(unallocated) },
    });
  },
});

settlementService.registerSourceHandler('DEBIT_NOTE', {
  lockAndLoad: async (tx, id) => {
    const rows = await tx.$queryRaw`
      SELECT "id", "note_number", "note_type", "party_id", "total_amount", "status"
      FROM "adjustment_notes"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (!rows || rows.length === 0) throw new AppError('NOT_FOUND', 'Debit note not found');
    const n = rows[0];
    if (n.note_type !== 'PURCHASE_DEBIT') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Only PURCHASE_DEBIT notes allocate to purchases');
    }
    return {
      id: n.id,
      number: n.note_number,
      partyId: n.party_id,
      totalAmount: toDecimal(n.total_amount),
      status: n.status,
    };
  },
  refresh: async (tx, id) => {
    const n = await tx.adjustmentNote.findUnique({ where: { id }, select: { id: true, totalAmount: true } });
    if (!n) return null;
    const agg = await tx.settlement.aggregate({
      where: { sourceType: 'DEBIT_NOTE', sourceId: id, status: 'ACTIVE' },
      _sum: { amount: true },
    });
    const allocated = toDecimal(agg._sum.amount || 0).toDecimalPlaces(2);
    const total = toDecimal(n.totalAmount).toDecimalPlaces(2);
    const unallocated = Decimal.max(0, total.minus(allocated)).toDecimalPlaces(2);
    return tx.adjustmentNote.update({
      where: { id },
      data: { allocatedAmount: formatMoney(allocated), unallocatedAmount: formatMoney(unallocated) },
    });
  },
});

const NOTE_LIST_INCLUDE = {
  party: { select: { id: true, code: true, type: true, name: true, gstin: true, stateCode: true } },
  salesInvoice: { select: { id: true, invoiceNumber: true, invoiceDate: true, grandTotal: true, balanceAmount: true } },
  purchase: { select: { id: true, voucherNumber: true, purchaseDate: true, netPayable: true, paidAmount: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
};

const NOTE_DETAIL_INCLUDE = {
  ...NOTE_LIST_INCLUDE,
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
};

function serializeNote(n, extra = {}) {
  if (!n) return null;
  return {
    id: n.id,
    noteNumber: n.noteNumber,
    noteType: n.noteType,
    noteDate: formatCalendarDate(n.noteDate),
    partyId: n.partyId,
    party: n.party || null,
    referenceType: n.referenceType,
    referenceId: n.referenceId,
    salesInvoiceId: n.salesInvoiceId,
    salesInvoice: n.salesInvoice
      ? {
          ...n.salesInvoice,
          invoiceDate: formatCalendarDate(n.salesInvoice.invoiceDate),
          grandTotal: formatMoney(n.salesInvoice.grandTotal),
          balanceAmount: formatMoney(n.salesInvoice.balanceAmount),
        }
      : null,
    purchaseId: n.purchaseId,
    purchase: n.purchase
      ? {
          ...n.purchase,
          purchaseDate: formatCalendarDate(n.purchase.purchaseDate),
          netPayable: formatMoney(n.purchase.netPayable),
          paidAmount: formatMoney(n.purchase.paidAmount),
        }
      : null,
    reasonCategory: n.reasonCategory,
    reason: n.reason,
    placeOfSupplyState: n.placeOfSupplyState,
    isInterState: Boolean(n.isInterState),
    taxableAmount: formatMoney(n.taxableAmount),
    gstRate: toDecimal(n.gstRate || 0).toFixed(2),
    cgstAmount: formatMoney(n.cgstAmount),
    sgstAmount: formatMoney(n.sgstAmount),
    igstAmount: formatMoney(n.igstAmount),
    roundOff: toDecimal(n.roundOff || 0).toFixed(2),
    totalAmount: formatMoney(n.totalAmount),
    allocatedAmount: formatMoney(n.allocatedAmount),
    unallocatedAmount: formatMoney(n.unallocatedAmount),
    status: n.status,
    journalEntryId: n.journalEntryId,
    journalEntry: n.journalEntry
      ? {
          ...n.journalEntry,
          entryDate: formatCalendarDate(n.journalEntry.entryDate),
          totalAmount: formatMoney(n.journalEntry.totalAmount),
        }
      : null,
    metadata: n.metadata || null,
    createdById: n.createdById,
    createdBy: n.createdBy || null,
    updatedById: n.updatedById,
    updatedBy: n.updatedBy || null,
    submittedById: n.submittedById,
    submittedBy: n.submittedBy || null,
    submittedAt: n.submittedAt,
    approvedById: n.approvedById,
    approvedBy: n.approvedBy || null,
    approvedAt: n.approvedAt,
    cancelledById: n.cancelledById,
    cancelledBy: n.cancelledBy || null,
    cancelledAt: n.cancelledAt,
    cancelReason: n.cancelReason,
    version: n.version,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    ...(extra.settlements !== undefined ? { allocations: extra.settlements } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
  };
}

async function loadSettings(tx) {
  const [compRow, opsRow, finRow, salesRow] = await Promise.all([
    tx.appSetting.findUnique({ where: { key: 'company' } }),
    tx.appSetting.findUnique({ where: { key: 'operations' } }),
    tx.appSetting.findUnique({ where: { key: 'finance' } }),
    tx.appSetting.findUnique({ where: { key: 'sales' } }),
  ]);
  return {
    company: { ...DEFAULT_SETTINGS.company, ...(compRow?.value || {}) },
    operations: { ...DEFAULT_SETTINGS.operations, ...(opsRow?.value || {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(finRow?.value || {}) },
    sales: { ...DEFAULT_SETTINGS.sales, ...(salesRow?.value || {}) },
  };
}

function computeNoteTax({ taxableAmount, gstRate = 0, isInterState = false, roundToRupee = false }) {
  const taxableD = toDecimal(taxableAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (!taxableD.gt(0)) {
    throw new AppError('VALIDATION_ERROR', 'taxableAmount must be greater than zero');
  }
  const gstRateD = toDecimal(gstRate || 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  let cgstD = new Decimal(0);
  let sgstD = new Decimal(0);
  let igstD = new Decimal(0);

  if (gstRateD.gt(0)) {
    if (isInterState) {
      igstD = roundHalfUp(taxableD.times(gstRateD).div(100));
    } else {
      const halfRate = gstRateD.div(2);
      cgstD = roundHalfUp(taxableD.times(halfRate).div(100));
      sgstD = roundHalfUp(taxableD.times(halfRate).div(100));
    }
  }

  const rawTotal = taxableD.plus(cgstD).plus(sgstD).plus(igstD).toDecimalPlaces(2);
  const totalD = roundToRupee ? rawTotal.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(2) : rawTotal;
  const roundOffD = totalD.minus(rawTotal).toDecimalPlaces(2);

  return {
    taxableAmount: formatMoney(taxableD),
    gstRate: gstRateD.toFixed(2),
    cgstAmount: formatMoney(cgstD),
    sgstAmount: formatMoney(sgstD),
    igstAmount: formatMoney(igstD),
    roundOff: roundOffD.toFixed(2),
    totalAmount: formatMoney(totalD),
  };
}

async function fetchFullNote(tx, id) {
  const client = tx || prisma;
  const n = await client.adjustmentNote.findUnique({ where: { id }, include: NOTE_DETAIL_INCLUDE });
  if (!n) throw new AppError('NOT_FOUND', 'Credit/debit note not found');

  const sourceType = n.noteType === 'SALES_CREDIT' ? 'CREDIT_NOTE' : n.noteType === 'PURCHASE_DEBIT' ? 'DEBIT_NOTE' : null;
  const [settlementRows, approvalHistory] = await Promise.all([
    sourceType
      ? client.settlement.findMany({ where: { sourceType, sourceId: id }, orderBy: { createdAt: 'asc' } })
      : Promise.resolve([]),
    getApprovalHistoryForEntity('CREDIT_NOTE', id, client),
  ]);

  return serializeNote(n, {
    settlements: settlementRows.map((s) => ({
      id: s.id,
      targetType: s.targetType,
      targetId: s.targetId,
      amount: formatMoney(s.amount),
      status: s.status,
      createdAt: s.createdAt,
      reversedAt: s.reversedAt,
      reverseReason: s.reverseReason,
    })),
    approvalHistory,
  });
}

async function completeNoteApprovalInTx(tx, { noteId, approverId = null, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "adjustment_notes" WHERE "id" = ${noteId}::uuid FOR UPDATE`;
  const n = await tx.adjustmentNote.findUnique({
    where: { id: noteId },
    include: { party: { select: { id: true, name: true, type: true } } },
  });
  if (!n) throw new AppError('NOT_FOUND', 'Credit/debit note not found');
  if (n.status === 'APPROVED') return n;
  if (n.status !== 'PENDING_APPROVAL') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve note in status ${n.status}`);
  }

  const noteDateStr = formatCalendarDate(n.noteDate);
  await resolveOpenFinancialYearAndCheckLock(tx, noteDateStr);

  const lines = buildAdjustmentNotePostingLines({
    noteType: n.noteType,
    partyId: n.partyId,
    taxableAmount: String(n.taxableAmount),
    cgstAmount: String(n.cgstAmount),
    sgstAmount: String(n.sgstAmount),
    igstAmount: String(n.igstAmount),
    totalAmount: String(n.totalAmount),
  });

  const journalEntry = await postingService.postEntry(
    tx,
    {
      postingKey: `ADJUSTMENT_NOTE:${n.id}`,
      entryDate: noteDateStr,
      voucherType: isCreditSeriesNote(n.noteType) ? 'CREDIT_NOTE' : 'DEBIT_NOTE',
      sourceType: n.noteType,
      sourceId: n.id,
      sourceNumber: n.noteNumber,
      narration: `${n.noteType} ${n.noteNumber} (${n.reasonCategory}) - ${n.party.name}`,
      postedBy: approverId || n.submittedById || n.createdById,
      lines,
    },
    { isSystemCaller: true, ip, requestId }
  );

  const supportsAllocation = n.noteType === 'SALES_CREDIT' || n.noteType === 'PURCHASE_DEBIT';
  await tx.adjustmentNote.update({
    where: { id: n.id },
    data: {
      status: 'APPROVED',
      journalEntryId: journalEntry.id,
      approvedById: approverId,
      approvedAt: new Date(),
      unallocatedAmount: supportsAllocation ? formatMoney(n.totalAmount) : '0.00',
      version: { increment: 1 },
    },
  });

  // Auto-settle against linked invoice/purchase up to its open balance; excess stays unallocated on account
  if (n.noteType === 'SALES_CREDIT' && n.salesInvoiceId) {
    const balInfo = await settlementService.getBalance(tx, 'SALES_INVOICE', n.salesInvoiceId);
    const toApply = Decimal.min(toDecimal(n.totalAmount), balInfo.balanceAmount).toDecimalPlaces(2);
    if (toApply.gt(0)) {
      await settlementService.allocate(tx, {
        sourceType: 'CREDIT_NOTE',
        sourceId: n.id,
        targetType: 'SALES_INVOICE',
        targetId: n.salesInvoiceId,
        amount: formatMoney(toApply),
        actorUserId: approverId || n.submittedById || n.createdById,
      });
    }
  } else if (n.noteType === 'PURCHASE_DEBIT' && n.purchaseId) {
    const balInfo = await settlementService.getBalance(tx, 'PURCHASE', n.purchaseId);
    const toApply = Decimal.min(toDecimal(n.totalAmount), balInfo.balanceAmount).toDecimalPlaces(2);
    if (toApply.gt(0)) {
      await settlementService.allocate(tx, {
        sourceType: 'DEBIT_NOTE',
        sourceId: n.id,
        targetType: 'PURCHASE',
        targetId: n.purchaseId,
        amount: formatMoney(toApply),
        actorUserId: approverId || n.submittedById || n.createdById,
      });
    }
  }

  await logActivity(tx, {
    userId: approverId,
    action: 'NOTE_APPROVED',
    entityType: 'adjustment_note',
    entityId: n.id,
    before: { status: 'PENDING_APPROVAL' },
    after: { status: 'APPROVED', noteNumber: n.noteNumber, noteType: n.noteType, journalEntryId: journalEntry.id },
    ip,
    requestId,
  });

  await emitDomainEvent(tx, {
    type: DOMAIN_EVENT_TYPES.NOTE_APPROVED,
    entityType: 'CREDIT_NOTE',
    entityId: n.id,
    payload: {
      noteNumber: n.noteNumber,
      noteType: n.noteType,
      partyId: n.partyId,
      totalAmount: formatMoney(n.totalAmount),
      journalEntryId: journalEntry.id,
    },
  });

  return n;
}

registerApprovalHandler('CREDIT_NOTE', {
  approvePermission: 'notes.approve',
  onApproved: async (tx, { entityId, actorUserId }, ctx = {}) => {
    await completeNoteApprovalInTx(tx, { noteId: entityId, approverId: actorUserId, ip: ctx.ip || null, requestId: ctx.requestId || null });
  },
  onRejected: async (tx, { entityId }) => {
    await tx.adjustmentNote.update({ where: { id: entityId }, data: { status: 'REJECTED', version: { increment: 1 } } });
  },
});

async function submitNoteInTx(tx, id, { comment = null, actorUserId, ip = null, requestId = null }) {
  await tx.$executeRaw`SELECT "id" FROM "adjustment_notes" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const n = await tx.adjustmentNote.findUnique({
    where: { id },
    include: { party: { select: { id: true, name: true } } },
  });
  if (!n) throw new AppError('NOT_FOUND', 'Credit/debit note not found');
  if (n.status !== 'DRAFT' && n.status !== 'RETURNED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot submit note in status ${n.status}`);
  }

  const settings = await loadSettings(tx);
  const noteDateStr = formatCalendarDate(n.noteDate);
  await resolveOpenFinancialYearAndCheckLock(tx, noteDateStr);

  const seriesCode = isCreditSeriesNote(n.noteType) ? 'CRN' : 'DBN';
  let noteNumber = n.noteNumber;
  if (!noteNumber) {
    noteNumber = await nextVoucherNumber(tx, seriesCode, n.noteDate, settings.operations.financialYearStartMonth || 4);
  }

  await tx.adjustmentNote.update({
    where: { id },
    data: {
      noteNumber,
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      version: { increment: 1 },
    },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'NOTE_SUBMITTED',
    entityType: 'adjustment_note',
    entityId: id,
    before: { status: n.status },
    after: { status: 'PENDING_APPROVAL', noteNumber, noteType: n.noteType },
    ip,
    requestId,
  });

  await submitForApproval(
    tx,
    {
      entityType: 'CREDIT_NOTE',
      entityId: id,
      amount: formatMoney(n.totalAmount),
      submittedById: actorUserId,
      comment,
      voucherNumber: noteNumber,
      eventPrefix: 'NOTE',
      extraEventPayload: {
        noteType: n.noteType,
        partyId: n.partyId,
        partyName: n.party.name,
        totalAmount: formatMoney(n.totalAmount),
      },
    },
    { ip, requestId }
  );
}

async function createNote(data, { actorUserId, ip = null, requestId = null }) {
  const noteType = String(data.noteType || '').toUpperCase();
  if (!NOTE_TYPES.includes(noteType)) {
    throw new AppError('VALIDATION_ERROR', `noteType must be one of ${NOTE_TYPES.join(', ')}`);
  }
  const reasonCategory = String(data.reasonCategory || 'OTHER').toUpperCase();
  if (!REASON_CATEGORIES.includes(reasonCategory)) {
    throw new AppError('VALIDATION_ERROR', `reasonCategory must be one of ${REASON_CATEGORIES.join(', ')}`);
  }

  const createdId = await prisma.$transaction(async (tx) => {
    const settings = await loadSettings(tx);
    const noteDateStr = data.noteDate || getTodayIstDateString();
    const parsedDate = parseCalendarDate(noteDateStr);
    if (!parsedDate) throw new AppError('VALIDATION_ERROR', 'noteDate must be YYYY-MM-DD');
    if (!settings.finance.allowFutureDate && noteDateStr > getTodayIstDateString()) {
      throw new AppError('VALIDATION_ERROR', 'noteDate cannot be in the future');
    }
    await resolveOpenFinancialYearAndCheckLock(tx, noteDateStr);

    const expectedType = getExpectedPartyType(noteType);
    const party = await tx.party.findUnique({ where: { id: data.partyId } });
    if (!party || party.type !== expectedType || !party.isActive) {
      throw new AppError('VALIDATION_ERROR', `Active ${expectedType} required for ${noteType}`, [
        { field: 'partyId', message: `Valid active ${expectedType} required` },
      ]);
    }

    const salesInvoiceId = data.salesInvoiceId || (data.referenceType === 'SALES_INVOICE' ? data.referenceId : null) || null;
    const purchaseId = data.purchaseId || (data.referenceType === 'PURCHASE' ? data.referenceId : null) || null;
    let referenceType = null;
    let referenceId = null;

    if (expectedType === 'CUSTOMER') {
      if (purchaseId) {
        throw new AppError('VALIDATION_ERROR', `${noteType} cannot reference a purchase voucher`);
      }
      if (salesInvoiceId) {
        const inv = await tx.salesInvoice.findUnique({
          where: { id: salesInvoiceId },
          select: { id: true, customerId: true, status: true, placeOfSupplyState: true, supplyType: true },
        });
        if (!inv) throw new AppError('NOT_FOUND', 'Referenced sales invoice not found');
        if (inv.customerId !== party.id) throw new AppError('PARTY_MISMATCH', 'Sales invoice belongs to a different customer');
        if (inv.status !== 'APPROVED') throw new AppError('INVALID_STATE_TRANSITION', 'Referenced sales invoice must be APPROVED');
        referenceType = 'SALES_INVOICE';
        referenceId = inv.id;
      }
    } else {
      if (salesInvoiceId) {
        throw new AppError('VALIDATION_ERROR', `${noteType} cannot reference a sales invoice`);
      }
      if (purchaseId) {
        const pur = await tx.purchase.findUnique({
          where: { id: purchaseId },
          select: { id: true, vendorId: true, status: true },
        });
        if (!pur) throw new AppError('NOT_FOUND', 'Referenced purchase voucher not found');
        if (pur.vendorId !== party.id) throw new AppError('PARTY_MISMATCH', 'Purchase voucher belongs to a different vendor');
        if (pur.status !== 'APPROVED') throw new AppError('INVALID_STATE_TRANSITION', 'Referenced purchase must be APPROVED');
        referenceType = 'PURCHASE';
        referenceId = pur.id;
      }
    }

    const companyStateCode = String(settings.company.stateCode || '27').padStart(2, '0');
    const placeOfSupplyState = determinePlaceOfSupplyState({
      explicitPlaceOfSupplyState: data.placeOfSupplyState,
      customerGstin: party.gstin,
      customerStateCode: party.stateCode,
      customerState: party.state,
      companyStateCode,
    });
    const isInterState = data.isInterState !== undefined ? Boolean(data.isInterState) : placeOfSupplyState !== companyStateCode;

    const tax = computeNoteTax({
      taxableAmount: data.taxableAmount,
      gstRate: data.gstRate ?? 0,
      isInterState,
      roundToRupee: Boolean(data.roundToRupee),
    });

    const n = await tx.adjustmentNote.create({
      data: {
        noteType,
        noteDate: parsedDate,
        partyId: party.id,
        referenceType,
        referenceId,
        salesInvoiceId,
        purchaseId,
        reasonCategory,
        reason: String(data.reason).trim(),
        placeOfSupplyState,
        isInterState,
        taxableAmount: tax.taxableAmount,
        gstRate: tax.gstRate,
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        roundOff: tax.roundOff,
        totalAmount: tax.totalAmount,
        status: 'DRAFT',
        metadata: data.metadata || null,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'NOTE_CREATED',
      entityType: 'adjustment_note',
      entityId: n.id,
      after: { noteType, partyId: party.id, totalAmount: tax.totalAmount, referenceType, referenceId },
      ip,
      requestId,
    });

    if (data.submit) {
      await submitNoteInTx(tx, n.id, { comment: data.comment || null, actorUserId, ip, requestId });
    }

    return n.id;
  }, TX_OPTS);

  return fetchFullNote(prisma, createdId);
}

async function listNotes(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const where = {};
  if (query.noteType) where.noteType = query.noteType;
  if (query.partyId) where.partyId = query.partyId;
  if (query.status) where.status = query.status;
  if (query.reasonCategory) where.reasonCategory = query.reasonCategory;
  if (query.from || query.to) {
    where.noteDate = {};
    if (query.from) where.noteDate.gte = parseCalendarDate(query.from);
    if (query.to) where.noteDate.lte = parseCalendarDate(query.to);
  }
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    where.OR = [
      { noteNumber: { contains: term, mode: 'insensitive' } },
      { reason: { contains: term, mode: 'insensitive' } },
      { party: { name: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.adjustmentNote.findMany({
      where,
      include: NOTE_LIST_INCLUDE,
      orderBy: [{ noteDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.adjustmentNote.count({ where }),
  ]);

  return { items: rows.map((r) => serializeNote(r)), total, page, pageSize };
}

async function getNoteById(id) {
  return fetchFullNote(prisma, id);
}

async function submitNote(id, { comment = null } = {}, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    await submitNoteInTx(tx, id, { comment, actorUserId, ip, requestId });
  }, TX_OPTS);
  return fetchFullNote(prisma, id);
}

async function actOnNote(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const n = await tx.adjustmentNote.findUnique({ where: { id }, include: { party: { select: { name: true } } } });
    if (!n) throw new AppError('NOT_FOUND', 'Credit/debit note not found');
    if (n.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot ${action.toLowerCase()} note in status ${n.status}`);
    }
    await actOnApproval(
      tx,
      {
        entityType: 'CREDIT_NOTE',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: n.createdById,
        voucherNumber: n.noteNumber,
        eventPrefix: 'NOTE',
        extraEventPayload: { noteType: n.noteType, partyId: n.partyId, partyName: n.party?.name || null, totalAmount: formatMoney(n.totalAmount) },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);
  return fetchFullNote(prisma, id);
}

async function allocateNote(id, { allocations }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const n = await tx.adjustmentNote.findUnique({ where: { id }, select: { id: true, noteType: true, status: true } });
    if (!n) throw new AppError('NOT_FOUND', 'Credit/debit note not found');

    const sourceType = n.noteType === 'SALES_CREDIT' ? 'CREDIT_NOTE' : n.noteType === 'PURCHASE_DEBIT' ? 'DEBIT_NOTE' : null;
    if (!sourceType) {
      throw new AppError('INVALID_STATE_TRANSITION', `Notes of type ${n.noteType} cannot be allocated`);
    }
    const targetType = sourceType === 'CREDIT_NOTE' ? 'SALES_INVOICE' : 'PURCHASE';

    for (const item of allocations) {
      const targetId = item.invoiceId || item.purchaseId || item.targetId;
      await settlementService.allocate(tx, {
        sourceType,
        sourceId: id,
        targetType,
        targetId,
        amount: item.amount,
        actorUserId,
      });
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'NOTE_ALLOCATED',
      entityType: 'adjustment_note',
      entityId: id,
      after: { allocations },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullNote(prisma, id);
}

async function cancelNote(id, { reason, reversalDate = null }, { actorUserId, canCancelApproved = false, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required');
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "adjustment_notes" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const n = await tx.adjustmentNote.findUnique({ where: { id } });
    if (!n) throw new AppError('NOT_FOUND', 'Credit/debit note not found');
    if (n.status === 'CANCELLED' || n.status === 'REJECTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel note in status ${n.status}`);
    }

    if (n.status === 'DRAFT' || n.status === 'RETURNED' || n.status === 'PENDING_APPROVAL') {
      await tx.adjustmentNote.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledById: actorUserId, cancelledAt: new Date(), cancelReason: trimmedReason, version: { increment: 1 } },
      });
      await logActivity(tx, {
        userId: actorUserId,
        action: 'NOTE_CANCELLED',
        entityType: 'adjustment_note',
        entityId: id,
        before: { status: n.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });
      return;
    }

    if (!canCancelApproved) {
      throw new AppError('FORBIDDEN', 'Missing permission notes.approve or admin role to cancel an approved note');
    }

    const sourceType = n.noteType === 'SALES_CREDIT' ? 'CREDIT_NOTE' : n.noteType === 'PURCHASE_DEBIT' ? 'DEBIT_NOTE' : null;
    if (sourceType) {
      const activeSettle = await tx.settlement.count({
        where: { sourceType, sourceId: id, status: 'ACTIVE' },
      });
      if (activeSettle > 0) {
        throw new AppError('NOTE_HAS_SETTLEMENTS', 'Cannot cancel note while active invoice/purchase settlements exist; reverse settlements first');
      }
    }

    const revDateStr = reversalDate || formatCalendarDate(n.noteDate);
    await resolveOpenFinancialYearAndCheckLock(tx, revDateStr);

    if (n.journalEntryId) {
      await postingService.reverseEntry(
        tx,
        {
          entryId: n.journalEntryId,
          reversalDate: revDateStr,
          reason: `Cancel ${n.noteNumber}: ${trimmedReason}`,
          postedBy: actorUserId,
        },
        { ip, requestId }
      );
    }

    await tx.adjustmentNote.update({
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
      action: 'NOTE_CANCELLED',
      entityType: 'adjustment_note',
      entityId: id,
      before: { status: 'APPROVED', noteNumber: n.noteNumber },
      after: { status: 'CANCELLED', reason: trimmedReason },
      ip,
      requestId,
    });
  }, TX_OPTS);

  return fetchFullNote(prisma, id);
}

/**
 * M5 -> M6 Prefill: computes weight shortage across DELIVERED pickups for an approved Purchase
 * and prepares suggested PURCHASE_DEBIT note amounts + GST details.
 */
async function getPurchaseWeightDifferencePrefill(purchaseId) {
  const pur = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: {
      vendor: { select: { id: true, code: true, name: true, state: true, stateCode: true, gstin: true } },
      lines: {
        orderBy: { lineNo: 'asc' },
        include: { product: { select: { id: true, code: true, name: true, unit: true } } },
      },
    },
  });
  if (!pur) throw new AppError('NOT_FOUND', 'Purchase voucher not found');

  const deliveredPickupLines = await prisma.pickupLine.findMany({
    where: {
      pickup: { purchaseId, status: 'DELIVERED' },
    },
    include: {
      pickup: { select: { id: true, pickupNumber: true, pickupDate: true, deliveredAt: true } },
    },
  });

  const statsByPurchaseLine = new Map();
  for (const pl of deliveredPickupLines) {
    if (!statsByPurchaseLine.has(pl.purchaseLineId)) {
      statsByPurchaseLine.set(pl.purchaseLineId, {
        orderedWeightKg: new Decimal(0),
        actualWeightKg: new Decimal(0),
        pickupNumbers: new Set(),
      });
    }
    const acc = statsByPurchaseLine.get(pl.purchaseLineId);
    acc.orderedWeightKg = acc.orderedWeightKg.plus(toDecimal(pl.orderedWeightKg || 0));
    acc.actualWeightKg = acc.actualWeightKg.plus(toDecimal(pl.actualWeightKg || 0));
    acc.pickupNumbers.add(pl.pickup.pickupNumber);
  }

  let totalShortageKgD = new Decimal(0);
  let totalSuggestedTaxableD = new Decimal(0);
  let dominantGstRateD = new Decimal(0);
  const lineBreakdown = [];

  for (const line of pur.lines) {
    const s = statsByPurchaseLine.get(line.id);
    if (!s) continue;
    const shortageKg = Decimal.max(0, s.orderedWeightKg.minus(s.actualWeightKg)).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    if (!shortageKg.gt(0)) continue;

    const lineKgD = toDecimal(line.weightKg);
    const ratePerKgD = lineKgD.gt(0) ? toDecimal(line.amount).div(lineKgD) : new Decimal(0);
    const lineValueD = roundHalfUp(shortageKg.times(ratePerKgD));
    const lineGstRateD = toDecimal(line.taxRate || 0);
    if (lineGstRateD.gt(dominantGstRateD)) dominantGstRateD = lineGstRateD;

    totalShortageKgD = totalShortageKgD.plus(shortageKg);
    totalSuggestedTaxableD = totalSuggestedTaxableD.plus(lineValueD);

    lineBreakdown.push({
      purchaseLineId: line.id,
      product: line.product,
      orderedWeightKg: formatQty(s.orderedWeightKg),
      actualWeightKg: formatQty(s.actualWeightKg),
      shortageWeightKg: formatQty(shortageKg),
      effectiveRatePerKg: ratePerKgD.toDecimalPlaces(4).toString(),
      suggestedDebitTaxableAmount: formatMoney(lineValueD),
      gstRate: lineGstRateD.toFixed(2),
      pickupNumbers: [...s.pickupNumbers],
    });
  }

  return {
    purchase: {
      id: pur.id,
      voucherNumber: pur.voucherNumber,
      purchaseDate: formatCalendarDate(pur.purchaseDate),
      vendor: pur.vendor,
    },
    hasShortage: totalShortageKgD.gt(0),
    totalShortageWeightKg: formatQty(totalShortageKgD),
    suggestedNotePayload: totalShortageKgD.gt(0)
      ? {
          noteType: 'PURCHASE_DEBIT',
          partyId: pur.vendorId,
          purchaseId: pur.id,
          reasonCategory: 'WEIGHT_DIFFERENCE',
          reason: `Weight shortage of ${formatQty(totalShortageKgD)} KG across delivered pickup(s) for ${pur.voucherNumber}`,
          taxableAmount: formatMoney(totalSuggestedTaxableD),
          gstRate: dominantGstRateD.toFixed(2),
        }
      : null,
    lines: lineBreakdown,
  };
}

module.exports = {
  NOTE_TYPES,
  REASON_CATEGORIES,
  createNote,
  listNotes,
  getNoteById,
  submitNote,
  actOnNote,
  allocateNote,
  cancelNote,
  getPurchaseWeightDifferencePrefill,
};
