const { prisma, pool, nextVoucherNumber } = require('../../lib/prisma');
const { checkDuplicatePurchaseGuard } = require('../accounting/phase2aGuards');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, parseCalendarDate } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const postingService = require('../accounting/postingService');
const { buildPurchasePostingLines } = require('../accounting/postingRules/purchasePostingRule');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../approvals/approvalService');
const { calculatePurchase, formatQty } = require('./purchaseCalculator');
const {
  getPurchaseAndApprovalSettings,
  validateBusinessDate,
  preparePurchaseLinesAndVendor,
  checkAndHandleDuplicatePurchase,
  splitTaxForVendorState,
} = require('./purchaseHelpers');

const TX_OPTS = { maxWait: 10000, timeout: 30000 };

// Documented hook registry for M5 (Inventory reversal on approved purchase cancellation)
const purchaseCancelledHooks = [];

function registerPurchaseCancelledHook(fn) {
  if (typeof fn === 'function') {
    purchaseCancelledHooks.push(fn);
  }
}

async function onPurchaseCancelled(tx, purchase, context = {}) {
  for (const hook of purchaseCancelledHooks) {
    await hook(tx, purchase, context);
  }
}

const PURCHASE_LIST_INCLUDE = {
  vendor: { select: { id: true, code: true, name: true, state: true, gstin: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
  returns: {
    where: { status: 'APPROVED' },
    select: { id: true, status: true, netAmount: true },
  },
};

const PURCHASE_DETAIL_INCLUDE = {
  vendor: { select: { id: true, code: true, name: true, mobile: true, state: true, gstin: true, pan: true } },
  createdBy: { select: { id: true, userCode: true, name: true } },
  updatedBy: { select: { id: true, userCode: true, name: true } },
  submittedBy: { select: { id: true, userCode: true, name: true } },
  approvedBy: { select: { id: true, userCode: true, name: true } },
  cancelledBy: { select: { id: true, userCode: true, name: true } },
  journalEntry: { select: { id: true, entryNumber: true, entryDate: true, sourceNumber: true, totalAmount: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: {
        select: {
          id: true,
          code: true,
          name: true,
          unit: true,
          bagWeightKg: true,
          category: { select: { id: true, code: true, name: true } },
        },
      },
    },
  },
  charges: { orderBy: { lineNo: 'asc' } },
  returns: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      voucherNumber: true,
      returnDate: true,
      status: true,
      netAmount: true,
      reason: true,
      journalEntryId: true,
      createdAt: true,
      lines: {
        orderBy: { lineNo: 'asc' },
        select: {
          id: true,
          purchaseLineId: true,
          productId: true,
          quantity: true,
          unit: true,
          weightKg: true,
          amount: true,
          taxAmount: true,
          product: { select: { id: true, code: true, name: true } },
        },
      },
    },
  },
};

function serializePurchase(p, extra = {}) {
  if (!p) return null;
  const approvedReturns = (p.returns || []).filter((r) => r.status === 'APPROVED');
  const returnedTotalD = approvedReturns.reduce(
    (sum, r) => sum.plus(toDecimal(r.netAmount || 0)),
    new Decimal(0)
  );

  // Per-line aggregation of approved returns
  const retQtyByLine = new Map();
  const retWtByLine = new Map();
  const retAmtByLine = new Map();
  const retTaxByLine = new Map();
  const retRefsByLine = new Map();

  for (const r of approvedReturns) {
    for (const rl of r.lines || []) {
      const key = rl.purchaseLineId;
      retQtyByLine.set(key, (retQtyByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.quantity || 0)));
      retWtByLine.set(key, (retWtByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.weightKg || 0)));
      retAmtByLine.set(key, (retAmtByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.amount || 0)));
      retTaxByLine.set(key, (retTaxByLine.get(key) || new Decimal(0)).plus(toDecimal(rl.taxAmount || 0)));
      if (!retRefsByLine.has(key)) retRefsByLine.set(key, []);
      if (r.voucherNumber && !retRefsByLine.get(key).includes(r.voucherNumber)) {
        retRefsByLine.get(key).push(r.voucherNumber);
      }
    }
  }

  const netD = toDecimal(p.netPayable);
  const paidD = toDecimal(p.paidAmount || 0);
  const effectivePayableD = Decimal.max(0, netD.minus(returnedTotalD)).toDecimalPlaces(2);
  const balanceD = Decimal.max(0, effectivePayableD.minus(paidD)).toDecimalPlaces(2);

  return {
    id: p.id,
    voucherNumber: p.voucherNumber,
    purchaseDate: formatCalendarDate(p.purchaseDate),
    vendorId: p.vendorId,
    vendor: p.vendor || null,
    billNumber: p.billNumber,
    billDate: formatCalendarDate(p.billDate),
    status: p.status,
    paymentStatus: p.paymentStatus,
    subtotal: formatMoney(p.subtotal),
    chargesAdd: formatMoney(p.chargesAdd),
    chargesDeduct: formatMoney(p.chargesDeduct),
    taxTotal: formatMoney(p.taxTotal),
    roundOff: toDecimal(p.roundOff).toFixed(2),
    netPayable: formatMoney(p.netPayable),
    returnedAmount: formatMoney(returnedTotalD),
    effectivePayable: formatMoney(effectivePayableD),
    paidAmount: formatMoney(p.paidAmount || 0),
    balancePayable: formatMoney(balanceD),
    remarks: p.remarks,
    source: p.source,
    importRowId: p.importRowId,
    journalEntryId: p.journalEntryId,
    journalEntry: p.journalEntry
      ? {
          ...p.journalEntry,
          entryDate: formatCalendarDate(p.journalEntry.entryDate),
          totalAmount: formatMoney(p.journalEntry.totalAmount),
        }
      : null,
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
    lines: (p.lines || []).map((l) => {
      const origQty = toDecimal(l.quantity);
      const origWt = toDecimal(l.weightKg);
      const origAmt = toDecimal(l.amount);
      const origTax = toDecimal(l.taxAmount || 0);
      const retQty = retQtyByLine.get(l.id) || new Decimal(0);
      const retWt = retWtByLine.get(l.id) || new Decimal(0);
      const retAmt = retAmtByLine.get(l.id) || new Decimal(0);
      const retTax = retTaxByLine.get(l.id) || new Decimal(0);
      const effQty = Decimal.max(0, origQty.minus(retQty));
      const effWt = Decimal.max(0, origWt.minus(retWt));
      const effAmt = Decimal.max(0, origAmt.minus(retAmt));
      const effTax = Decimal.max(0, origTax.minus(retTax));
      return {
        id: l.id,
        lineNo: l.lineNo,
        productId: l.productId,
        product: l.product || null,
        quantity: formatQty(l.quantity),
        returnedQuantity: formatQty(retQty),
        effectiveQuantity: formatQty(effQty),
        unit: l.unit,
        bagWeightKg: l.bagWeightKg !== null && l.bagWeightKg !== undefined ? formatQty(l.bagWeightKg) : null,
        weightKg: formatQty(l.weightKg),
        returnedWeightKg: formatQty(retWt),
        effectiveWeightKg: formatQty(effWt),
        rate: formatMoney(l.rate),
        amount: formatMoney(l.amount),
        returnedAmount: formatMoney(retAmt),
        effectiveAmount: formatMoney(effAmt),
        taxRate: formatMoney(l.taxRate),
        taxAmount: formatMoney(l.taxAmount),
        returnedTaxAmount: formatMoney(retTax),
        effectiveTaxAmount: formatMoney(effTax),
        isFullyReturned: retQty.gt(0) && effQty.lte(0),
        returnVouchers: retRefsByLine.get(l.id) || [],
        remarks: l.remarks,
      };
    }),
    charges: (p.charges || []).map((c) => ({
      id: c.id,
      lineNo: c.lineNo,
      chargeType: c.chargeType,
      amount: formatMoney(c.amount),
      direction: c.direction,
      remarks: c.remarks,
    })),
    ...(p.returns !== undefined
      ? {
          returns: (p.returns || []).map((r) => ({
            ...r,
            returnDate: formatCalendarDate(r.returnDate),
            netAmount: formatMoney(r.netAmount),
          })),
        }
      : {}),
    ...(extra.attachments !== undefined ? { attachments: extra.attachments } : {}),
    ...(extra.approvalHistory !== undefined ? { approvalHistory: extra.approvalHistory } : {}),
    ...(extra.paymentsSummary !== undefined ? { paymentsSummary: extra.paymentsSummary } : {}),
  };
}

function assertPurchaseReadScope(purchase, callerCtx) {
  if (!callerCtx) return;
  if (!callerCtx.canViewAll && purchase.createdById !== callerCtx.userId) {
    throw new AppError('FORBIDDEN', 'You can only view purchases you created');
  }
}

async function fetchFullPurchase(tx, id) {
  const client = tx || prisma;
  if (!tx) {
    // Single PostgreSQL round-trip via JSON aggregation (cuts ~1.8s Prisma nested query fan-out to ~150ms)
    const [pRes, attRes] = await Promise.all([
      pool.query(
        `
        SELECT
          p.id,
          p.voucher_number AS "voucherNumber",
          p.purchase_date AS "purchaseDate",
          p.vendor_id AS "vendorId",
          CASE WHEN v.id IS NOT NULL THEN json_build_object(
            'id', v.id, 'code', v.code, 'name', v.name,
            'mobile', v.mobile, 'state', v.state, 'gstin', v.gstin, 'pan', v.pan
          ) ELSE NULL END AS vendor,
          p.bill_number AS "billNumber",
          p.bill_date AS "billDate",
          p.status,
          p.payment_status AS "paymentStatus",
          p.subtotal,
          p.charges_add AS "chargesAdd",
          p.charges_deduct AS "chargesDeduct",
          p.tax_total AS "taxTotal",
          p.round_off AS "roundOff",
          p.net_payable AS "netPayable",
          p.paid_amount AS "paidAmount",
          p.remarks,
          p.source,
          p.import_row_id AS "importRowId",
          p.journal_entry_id AS "journalEntryId",
          CASE WHEN je.id IS NOT NULL THEN json_build_object(
            'id', je.id, 'entryNumber', je.entry_number, 'entryDate', je.entry_date,
            'sourceNumber', je.source_number, 'totalAmount', je.total_amount
          ) ELSE NULL END AS "journalEntry",
          p.created_by_id AS "createdById",
          CASE WHEN cu.id IS NOT NULL THEN json_build_object('id', cu.id, 'userCode', cu.user_code, 'name', cu.name) ELSE NULL END AS "createdBy",
          p.updated_by_id AS "updatedById",
          CASE WHEN uu.id IS NOT NULL THEN json_build_object('id', uu.id, 'userCode', uu.user_code, 'name', uu.name) ELSE NULL END AS "updatedBy",
          p.submitted_by_id AS "submittedById",
          CASE WHEN su.id IS NOT NULL THEN json_build_object('id', su.id, 'userCode', su.user_code, 'name', su.name) ELSE NULL END AS "submittedBy",
          p.submitted_at AS "submittedAt",
          p.approved_by_id AS "approvedById",
          CASE WHEN au.id IS NOT NULL THEN json_build_object('id', au.id, 'userCode', au.user_code, 'name', au.name) ELSE NULL END AS "approvedBy",
          p.approved_at AS "approvedAt",
          p.cancelled_by_id AS "cancelledById",
          CASE WHEN xu.id IS NOT NULL THEN json_build_object('id', xu.id, 'userCode', xu.user_code, 'name', xu.name) ELSE NULL END AS "cancelledBy",
          p.cancelled_at AS "cancelledAt",
          p.cancel_reason AS "cancelReason",
          p.version,
          p.created_at AS "createdAt",
          p.updated_at AS "updatedAt",
          COALESCE((
            SELECT json_agg(
              json_build_object(
                'id', l.id,
                'lineNo', l.line_no,
                'productId', l.product_id,
                'product', CASE WHEN pr.id IS NOT NULL THEN json_build_object(
                  'id', pr.id, 'code', pr.code, 'name', pr.name, 'unit', pr.unit,
                  'bagWeightKg', pr.bag_weight_kg,
                  'category', CASE WHEN pc.id IS NOT NULL THEN json_build_object('id', pc.id, 'code', pc.code, 'name', pc.name) ELSE NULL END
                ) ELSE NULL END,
                'quantity', l.quantity,
                'unit', l.unit,
                'bagWeightKg', l.bag_weight_kg,
                'weightKg', l.weight_kg,
                'rate', l.rate,
                'amount', l.amount,
                'taxRate', l.tax_rate,
                'taxAmount', l.tax_amount,
                'remarks', l.remarks
              ) ORDER BY l.line_no ASC
            )
            FROM purchase_lines l
            LEFT JOIN products pr ON pr.id = l.product_id
            LEFT JOIN product_categories pc ON pc.id = pr.category_id
            WHERE l.purchase_id = p.id
          ), '[]'::json) AS lines,
          COALESCE((
            SELECT json_agg(
              json_build_object(
                'id', c.id,
                'lineNo', c.line_no,
                'chargeType', c.charge_type,
                'amount', c.amount,
                'direction', c.direction,
                'remarks', c.remarks
              ) ORDER BY c.line_no ASC
            )
            FROM purchase_charges c
            WHERE c.purchase_id = p.id
          ), '[]'::json) AS charges,
          COALESCE((
            SELECT json_agg(
              json_build_object(
                'id', r.id,
                'voucherNumber', r.voucher_number,
                'returnDate', r.return_date,
                'status', r.status,
                'netAmount', r.net_amount,
                'reason', r.reason,
                'journalEntryId', r.journal_entry_id,
                'createdAt', r.created_at
              ) ORDER BY r.created_at DESC
            )
            FROM purchase_returns r
            WHERE r.purchase_id = p.id
          ), '[]'::json) AS returns
        FROM purchases p
        LEFT JOIN parties v ON v.id = p.vendor_id
        LEFT JOIN journal_entries je ON je.id = p.journal_entry_id
        LEFT JOIN users cu ON cu.id = p.created_by_id
        LEFT JOIN users uu ON uu.id = p.updated_by_id
        LEFT JOIN users su ON su.id = p.submitted_by_id
        LEFT JOIN users au ON au.id = p.approved_by_id
        LEFT JOIN users xu ON xu.id = p.cancelled_by_id
        WHERE p.id = $1::uuid
        `,
        [id]
      ),
      pool.query(
        `
        SELECT
          a.id,
          a.owner_type AS "ownerType",
          a.owner_id AS "ownerId",
          a.kind,
          a.document_type AS "documentType",
          a.original_name AS "originalName",
          a.stored_key AS "storedKey",
          a.url,
          a.mime_type AS "mimeType",
          a.size_bytes AS "sizeBytes",
          a.checksum,
          a.uploaded_by_id AS "uploadedById",
          a.created_at AS "createdAt",
          CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'userCode', u.user_code, 'name', u.name) ELSE NULL END AS "uploadedBy",
          NULL::uuid AS "importFileId"
        FROM attachments a
        LEFT JOIN users u ON u.id = a.uploaded_by_id
        WHERE a.owner_type = 'PURCHASE' AND a.owner_id = $1 AND a.deleted_at IS NULL
        UNION ALL
        SELECT
          ia.id,
          ia.owner_type AS "ownerType",
          ia.owner_id AS "ownerId",
          'excel_import_source'::text AS kind,
          ia.document_type AS "documentType",
          ia.original_name AS "originalName",
          ia.stored_key AS "storedKey",
          ia.url,
          ia.mime_type AS "mimeType",
          ia.size_bytes AS "sizeBytes",
          ia.checksum,
          ia.uploaded_by_id AS "uploadedById",
          ia.created_at AS "createdAt",
          CASE WHEN iu.id IS NOT NULL THEN json_build_object('id', iu.id, 'userCode', iu.user_code, 'name', iu.name) ELSE NULL END AS "uploadedBy",
          pig.file_id AS "importFileId"
        FROM purchase_import_groups pig
        JOIN purchase_import_files pif ON pif.id = pig.file_id
        JOIN attachments ia ON ia.id = pif.attachment_id
        LEFT JOIN users iu ON iu.id = ia.uploaded_by_id
        WHERE pig.purchase_id = $1::uuid
        ORDER BY "createdAt" DESC
        `,
        [id]
      ),
    ]);
    const purchase = pRes.rows[0];
    if (!purchase) {
      throw new AppError('NOT_FOUND', 'Purchase voucher not found');
    }
    const attachments = attRes.rows.map((a) => ({
      ...a,
      ...(a.kind ? {} : { kind: undefined, importFileId: undefined }),
    }));
    return { purchase, attachments };
  }

  const purchase = await client.purchase.findUnique({
    where: { id },
    include: PURCHASE_DETAIL_INCLUDE,
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  const attachments = await client.attachment.findMany({
    where: { ownerType: 'PURCHASE', ownerId: id, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    include: { uploadedBy: { select: { id: true, userCode: true, name: true } } },
  });
  if (purchase.source === 'EXCEL_IMPORT') {
    const linkedGroup = await client.purchaseImportGroup.findFirst({
      where: { purchaseId: id },
      select: { fileId: true, file: { select: { attachmentId: true, originalName: true, mimeDetected: true, sizeBytes: true, sha256: true } } },
    });
    if (linkedGroup?.file?.attachmentId) {
      const importAtt = await client.attachment.findUnique({
        where: { id: linkedGroup.file.attachmentId },
        include: { uploadedBy: { select: { id: true, userCode: true, name: true } } },
      });
      if (importAtt) {
        attachments.push({
          ...importAtt,
          kind: 'excel_import_source',
          importFileId: linkedGroup.fileId,
        });
      }
    }
  }
  return { purchase, attachments };
}

/**
 * Dry-run calculation endpoint (POST /purchases/calculate) - saves nothing.
 */
async function calculateDryRun(body) {
  const settings = await getPurchaseAndApprovalSettings(prisma);
  const lines = body?.lines || [];

  // Enrich BAG defaults from products if productId is supplied
  const productIds = [...new Set(lines.map((l) => l.productId).filter(Boolean))];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, unit: true, bagWeightKg: true, gstRate: true },
      })
    : [];
  const pMap = new Map(products.map((p) => [p.id, p]));

  const normalizedLines = lines.map((l) => {
    const prod = pMap.get(l.productId);
    const unit = String(l.unit || prod?.unit || 'KG').trim().toUpperCase();
    let bagWeightKg = l.bagWeightKg;
    if (unit === 'BAG' && (bagWeightKg === null || bagWeightKg === undefined || bagWeightKg === '')) {
      bagWeightKg = prod?.bagWeightKg !== null && prod?.bagWeightKg !== undefined
        ? String(prod.bagWeightKg)
        : String(settings.operations.bagWeightKg || 50);
    }
    return {
      ...l,
      unit,
      bagWeightKg,
      taxRate: l.taxRate !== undefined && l.taxRate !== null && l.taxRate !== ''
        ? l.taxRate
        : (prod?.gstRate !== null && prod?.gstRate !== undefined ? String(prod.gstRate) : '0'),
    };
  });

  return calculatePurchase(
    { lines: normalizedLines, charges: body?.charges || [], clientTotals: body?.clientTotals },
    {
      commissionDirection: settings.purchase.commissionDirection,
      roundNetPayableToRupee: settings.purchase.roundNetPayableToRupee,
    }
  );
}

/**
 * Create DRAFT purchase inside caller's transaction.
 */
async function createPurchaseInTx(tx, data, { actorUserId, ip = null, requestId = null }) {
  const settings = await getPurchaseAndApprovalSettings(tx);
  const { parsedDate, dateStr } = await validateBusinessDate(tx, data.purchaseDate, {
    allowFutureDate: Boolean(settings.purchase.allowFutureDate),
    checkLock: false,
    fieldName: 'purchaseDate',
  });

  let parsedBillDate = null;
  if (data.billDate) {
    parsedBillDate = parseCalendarDate(data.billDate);
    if (!parsedBillDate) {
      throw new AppError('VALIDATION_ERROR', 'billDate must be a valid YYYY-MM-DD date', [
        { field: 'billDate', message: 'Invalid date format' },
      ]);
    }
  }

  const { enrichedLines } = await preparePurchaseLinesAndVendor(tx, {
    vendorId: data.vendorId,
    lines: data.lines,
    defaultBagWeightKg: settings.operations.bagWeightKg || 50,
  });

  const calc = calculatePurchase(
    { lines: enrichedLines, charges: data.charges || [], clientTotals: data.clientTotals },
    {
      commissionDirection: settings.purchase.commissionDirection,
      roundNetPayableToRupee: settings.purchase.roundNetPayableToRupee,
    }
  );

  const dupMatches = await checkAndHandleDuplicatePurchase(tx, {
    vendorId: data.vendorId,
    billNumber: data.billNumber || null,
    billDate: data.billDate || null,
    netPayable: calc.totals.netPayable,
    productIds: calc.lines.map((l) => l.productId),
    confirmDuplicate: Boolean(data.confirmDuplicate),
    actorUserId,
    ip,
    requestId,
  });

  const dupReasonClean = String(data.duplicateReason || data.remarksIfDuplicate || '').trim();
  const totalChargesD = toDecimal(calc.totals.chargesAdd || 0).minus(toDecimal(calc.totals.chargesDeduct || 0));
  await checkDuplicatePurchaseGuard(tx, {
    purchaseDate: data.purchaseDate,
    netPayable: calc.totals.netPayable,
    totalCharges: formatMoney(totalChargesD),
    duplicateReason: dupReasonClean,
  });

  const combinedRemarks = [
    data.remarks ? data.remarks.trim() : '',
    dupReasonClean ? `[Duplicate Override Reason: ${dupReasonClean}]` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const created = await tx.purchase.create({
    data: {
      purchaseDate: parsedDate,
      vendorId: data.vendorId,
      billNumber: data.billNumber ? data.billNumber.trim() : null,
      billDate: parsedBillDate,
      status: 'DRAFT',
      paymentStatus: 'UNPAID',
      subtotal: calc.totals.subtotal,
      chargesAdd: calc.totals.chargesAdd,
      chargesDeduct: calc.totals.chargesDeduct,
      taxTotal: calc.totals.taxTotal,
      roundOff: calc.totals.roundOff,
      netPayable: calc.totals.netPayable,
      paidAmount: '0.00',
      remarks: combinedRemarks || null,
      source: data.source === 'EXCEL_IMPORT' ? 'EXCEL_IMPORT' : 'MANUAL',
      importRowId: data.importRowId || null,
      createdById: actorUserId,
      updatedById: actorUserId,
      lines: { create: calc.lines },
      charges: { create: calc.charges },
    },
    include: PURCHASE_DETAIL_INCLUDE,
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'PURCHASE_CREATED',
    entityType: 'purchase',
    entityId: created.id,
    after: {
      purchaseDate: dateStr,
      vendorId: created.vendorId,
      billNumber: created.billNumber,
      netPayable: formatMoney(created.netPayable),
      status: created.status,
      source: created.source,
      duplicateConfirmed: dupMatches.length > 0,
    },
    ip,
    requestId,
  });

  const serialized = serializePurchase(created, {
    attachments: [],
    approvalHistory: [],
    paymentsSummary: {
      netPayable: formatMoney(created.netPayable),
      paidAmount: '0.00',
      balancePayable: formatMoney(created.netPayable),
      paymentStatus: created.paymentStatus,
    },
  });
  if (dupMatches.length > 0) {
    serialized.duplicateWarningConfirmed = dupMatches;
  }
  return serialized;
}

/**
 * Create DRAFT purchase (POST /purchases).
 */
async function createPurchase(data, ctx) {
  return prisma.$transaction((tx) => createPurchaseInTx(tx, data, ctx), TX_OPTS);
}

async function listPurchases(query = {}, callerCtx = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['purchaseDate', 'createdAt', 'netPayable', 'voucherNumber'],
    '-purchaseDate'
  );

  const where = {};

  if (!callerCtx.canViewAll || query.scope === 'mine') {
    where.createdById = callerCtx.userId;
  } else if (query.createdById) {
    where.createdById = query.createdById;
  }

  if (query.vendorId) where.vendorId = query.vendorId;
  if (query.status) where.status = query.status;
  if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
  if (query.source) where.source = query.source;

  if (query.from || query.to) {
    where.purchaseDate = {};
    if (query.from) where.purchaseDate.gte = parseCalendarDate(query.from);
    if (query.to) where.purchaseDate.lte = parseCalendarDate(query.to);
  }

  if (query.minAmount || query.maxAmount) {
    where.netPayable = {};
    if (query.minAmount) where.netPayable.gte = formatMoney(query.minAmount);
    if (query.maxAmount) where.netPayable.lte = formatMoney(query.maxAmount);
  }

  if (query.productId) {
    where.lines = { some: { productId: query.productId } };
  }

  if (q) {
    where.OR = [
      { voucherNumber: { contains: q, mode: 'insensitive' } },
      { billNumber: { contains: q, mode: 'insensitive' } },
      { vendor: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.purchase.count({ where }),
    prisma.purchase.findMany({
      where,
      skip,
      take,
      orderBy: [orderBy, { createdAt: 'desc' }],
      include: PURCHASE_LIST_INCLUDE,
    }),
  ]);

  const weightByPurchaseId = new Map();
  if (rows.length > 0) {
    const weightAggs = await prisma.purchaseLine.groupBy({
      by: ['purchaseId'],
      where: { purchaseId: { in: rows.map((r) => r.id) } },
      _sum: { weightKg: true },
    });
    for (const agg of weightAggs) {
      weightByPurchaseId.set(agg.purchaseId, formatQty(agg._sum?.weightKg || 0));
    }
  }

  return {
    items: rows.map((r) => ({
      ...serializePurchase(r),
      totalWeightKg: weightByPurchaseId.get(r.id) || '0.000',
    })),
    meta: { page, pageSize, total },
  };
}

async function getPurchaseById(id, callerCtx = {}) {
  const [{ purchase, attachments }, approvalHistory] = await Promise.all([
    fetchFullPurchase(null, id),
    getApprovalHistoryForEntity('PURCHASE', id),
  ]);
  assertPurchaseReadScope(purchase, callerCtx);

  return serializePurchase(purchase, {
    attachments,
    approvalHistory,
    paymentsSummary: {
      netPayable: formatMoney(purchase.netPayable),
      paidAmount: formatMoney(purchase.paidAmount),
      balancePayable: formatMoney(Decimal.max(0, toDecimal(purchase.netPayable).minus(purchase.paidAmount))),
      paymentStatus: purchase.paymentStatus,
    },
  });
}

/**
 * Update purchase in DRAFT or RETURNED only (PATCH /purchases/:id).
 */
async function updatePurchase(id, data, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.purchase.findUnique({
      where: { id },
      include: { lines: true, charges: true },
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Purchase voucher not found');
    }
    if (!canViewAll && existing.createdById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only edit purchases you created');
    }
    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Purchase in status ${existing.status} cannot be edited. Only DRAFT or RETURNED purchases are editable.`
      );
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('VERSION_CONFLICT', 'Purchase was modified concurrently. Please refresh and retry.');
    }

    const settings = await getPurchaseAndApprovalSettings(tx);
    const nextPurchaseDate = data.purchaseDate || formatCalendarDate(existing.purchaseDate);
    const { parsedDate } = await validateBusinessDate(tx, nextPurchaseDate, {
      allowFutureDate: Boolean(settings.purchase.allowFutureDate),
      checkLock: false,
      fieldName: 'purchaseDate',
    });

    let parsedBillDate = existing.billDate;
    if (data.billDate !== undefined) {
      if (data.billDate === null || data.billDate === '') {
        parsedBillDate = null;
      } else {
        parsedBillDate = parseCalendarDate(data.billDate);
        if (!parsedBillDate) {
          throw new AppError('VALIDATION_ERROR', 'billDate must be YYYY-MM-DD', [
            { field: 'billDate', message: 'Invalid date' },
          ]);
        }
      }
    }

    const nextVendorId = data.vendorId || existing.vendorId;
    const rawLines = data.lines || existing.lines.map((l) => ({
      productId: l.productId,
      quantity: String(l.quantity),
      unit: l.unit,
      bagWeightKg: l.bagWeightKg ? String(l.bagWeightKg) : null,
      rate: String(l.rate),
      taxRate: String(l.taxRate),
      remarks: l.remarks,
    }));
    const rawCharges = data.charges !== undefined
      ? data.charges
      : existing.charges.map((c) => ({
          chargeType: c.chargeType,
          amount: String(c.amount),
          direction: c.direction,
          remarks: c.remarks,
        }));

    const { enrichedLines } = await preparePurchaseLinesAndVendor(tx, {
      vendorId: nextVendorId,
      lines: rawLines,
      defaultBagWeightKg: settings.operations.bagWeightKg || 50,
    });

    const calc = calculatePurchase(
      { lines: enrichedLines, charges: rawCharges, clientTotals: data.clientTotals },
      {
        commissionDirection: settings.purchase.commissionDirection,
        roundNetPayableToRupee: settings.purchase.roundNetPayableToRupee,
      }
    );

    const nextBillNumber = data.billNumber !== undefined
      ? (data.billNumber ? data.billNumber.trim() : null)
      : existing.billNumber;

    await checkAndHandleDuplicatePurchase(tx, {
      vendorId: nextVendorId,
      billNumber: nextBillNumber,
      billDate: parsedBillDate ? formatCalendarDate(parsedBillDate) : null,
      netPayable: calc.totals.netPayable,
      productIds: calc.lines.map((l) => l.productId),
      excludePurchaseId: id,
      confirmDuplicate: Boolean(data.confirmDuplicate),
      actorUserId,
      ip,
      requestId,
    });

    await tx.purchaseLine.deleteMany({ where: { purchaseId: id } });
    await tx.purchaseCharge.deleteMany({ where: { purchaseId: id } });

    const updated = await tx.purchase.update({
      where: { id },
      data: {
        purchaseDate: parsedDate,
        vendorId: nextVendorId,
        billNumber: nextBillNumber,
        billDate: parsedBillDate,
        subtotal: calc.totals.subtotal,
        chargesAdd: calc.totals.chargesAdd,
        chargesDeduct: calc.totals.chargesDeduct,
        taxTotal: calc.totals.taxTotal,
        roundOff: calc.totals.roundOff,
        netPayable: calc.totals.netPayable,
        remarks: data.remarks !== undefined ? (data.remarks ? data.remarks.trim() : null) : existing.remarks,
        updatedById: actorUserId,
        version: { increment: 1 },
        lines: { create: calc.lines },
        charges: { create: calc.charges },
      },
      include: PURCHASE_DETAIL_INCLUDE,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_UPDATED',
      entityType: 'purchase',
      entityId: id,
      before: { netPayable: formatMoney(existing.netPayable), status: existing.status, version: existing.version },
      after: { netPayable: formatMoney(updated.netPayable), status: updated.status, version: updated.version },
      ip,
      requestId,
    });

    const approvalHistory = await getApprovalHistoryForEntity('PURCHASE', id);
    const attachments = await tx.attachment.findMany({ where: { ownerType: 'PURCHASE', ownerId: id, deletedAt: null } });
    return serializePurchase(updated, { attachments, approvalHistory });
  }, TX_OPTS);
}

/**
 * Submit purchase for approval inside caller's transaction.
 */
async function submitPurchaseInTx(tx, id, body = {}, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const lockedRows = await tx.$queryRaw`
    SELECT "id", "status" FROM "purchases" WHERE "id" = ${id}::uuid FOR UPDATE
  `;
  if (!lockedRows || lockedRows.length === 0) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }

  const existing = await tx.purchase.findUnique({
    where: { id },
    include: { lines: true, charges: true, vendor: true },
  });
  if (!canViewAll && existing.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only submit purchases you created');
  }
  if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Cannot submit purchase in status ${existing.status}. Only DRAFT or RETURNED can be submitted.`
    );
  }

  const settings = await getPurchaseAndApprovalSettings(tx);
  const dateStr = formatCalendarDate(existing.purchaseDate);
  // Lock date check + open FY + future date check fails early on submit!
  await validateBusinessDate(tx, dateStr, {
    allowFutureDate: Boolean(settings.purchase.allowFutureDate),
    checkLock: true,
    fieldName: 'purchaseDate',
  });

  // Verify vendor & products are still active at submit time
  await preparePurchaseLinesAndVendor(tx, {
    vendorId: existing.vendorId,
    lines: existing.lines.map((l) => ({
      productId: l.productId,
      quantity: String(l.quantity),
      unit: l.unit,
      bagWeightKg: l.bagWeightKg ? String(l.bagWeightKg) : null,
      rate: String(l.rate),
      taxRate: String(l.taxRate),
    })),
    defaultBagWeightKg: settings.operations.bagWeightKg || 50,
  });

  await checkAndHandleDuplicatePurchase(tx, {
    vendorId: existing.vendorId,
    billNumber: existing.billNumber,
    billDate: existing.billDate ? formatCalendarDate(existing.billDate) : null,
    netPayable: existing.netPayable,
    productIds: existing.lines.map((l) => l.productId),
    excludePurchaseId: existing.id,
    confirmDuplicate: Boolean(body.confirmDuplicate),
    actorUserId,
    ip,
    requestId,
  });

  // Assign PUR voucher number once on first submit (never renumbered on Round 2 resubmit)
  const voucherNumber = existing.voucherNumber
    || (await nextVoucherNumber(tx, 'PUR', existing.purchaseDate, settings.operations.financialYearStartMonth || 4));

  const updated = await tx.purchase.update({
    where: { id },
    data: {
      voucherNumber,
      status: 'PENDING_APPROVAL',
      submittedById: actorUserId,
      submittedAt: new Date(),
      updatedById: actorUserId,
      version: { increment: 1 },
    },
  });

  await submitForApproval(
    tx,
    {
      entityType: 'PURCHASE',
      entityId: id,
      amount: formatMoney(existing.netPayable),
      requestedById: actorUserId,
      voucherNumber,
      eventPrefix: 'PURCHASE',
      extraEventPayload: {
        vendorId: existing.vendorId,
        vendorName: existing.vendor?.name || null,
        purchaseDate: dateStr,
      },
      comment: body.comment || null,
    },
    { ip, requestId }
  );

  await logActivity(tx, {
    userId: actorUserId,
    action: 'PURCHASE_SUBMITTED',
    entityType: 'purchase',
    entityId: id,
    before: { status: existing.status, voucherNumber: existing.voucherNumber },
    after: { status: updated.status, voucherNumber },
    ip,
    requestId,
  });

  const { purchase, attachments } = await fetchFullPurchase(tx, id);
  const approvalRequests = await tx.approvalRequest.findMany({
    where: { entityType: 'PURCHASE', entityId: id },
    orderBy: { roundNo: 'asc' },
    include: {
      policy: { select: { id: true, name: true, minAmount: true, maxAmount: true } },
      requestedBy: { select: { id: true, userCode: true, name: true } },
      steps: {
        orderBy: { levelNo: 'asc' },
        include: {
          approverRole: { select: { id: true, code: true, name: true } },
          actedBy: { select: { id: true, userCode: true, name: true } },
        },
      },
      actions: {
        orderBy: { createdAt: 'asc' },
        include: { actor: { select: { id: true, userCode: true, name: true } } },
      },
    },
  });

  const { serializeApprovalRequest } = require('../approvals/approvalService');
  return serializePurchase(purchase, {
    attachments,
    approvalHistory: approvalRequests.map(serializeApprovalRequest),
  });
}

/**
 * Submit purchase for approval (POST /purchases/:id/submit).
 */
async function submitPurchase(id, body = {}, ctx) {
  return prisma.$transaction((tx) => submitPurchaseInTx(tx, id, body, ctx), TX_OPTS);
}

/**
 * Registers generic approval lifecycle callbacks for PURCHASE.
 */
registerApprovalHandler('PURCHASE', {
  approvePermission: 'purchases.approve',

  onApproved: async (tx, { entityId, actorUserId, comment = '' }, context) => {
    const purchase = await tx.purchase.findUnique({
      where: { id: entityId },
      include: { lines: true, charges: true, vendor: true },
    });
    if (!purchase) {
      throw new AppError('NOT_FOUND', 'Purchase voucher not found');
    }
    if (purchase.status !== 'PENDING_APPROVAL') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve purchase in status ${purchase.status}`);
    }

    // Phase 2B-1: Re-run duplicate purchase check at approval time.
    // Shows matching bills to approver and requires a typed reason (min 5 chars).
    const approvalChargesD = toDecimal(purchase.chargesAdd || 0).minus(toDecimal(purchase.chargesDeduct || 0));
    await checkDuplicatePurchaseGuard(tx, {
      purchaseDate: formatCalendarDate(purchase.purchaseDate),
      netPayable: formatMoney(purchase.netPayable),
      totalCharges: formatMoney(approvalChargesD),
      excludePurchaseId: purchase.id,
      duplicateReason: comment || '',
    });

    const settings = await getPurchaseAndApprovalSettings(tx);
    const chargeAccountMap = settings.purchase.chargeAccountCodes || {};
    const taxSplit = splitTaxForVendorState(purchase.taxTotal, purchase.vendor, settings.company);

    const postingLines = buildPurchasePostingLines({
      vendorId: purchase.vendorId,
      goodsAmount: formatMoney(purchase.subtotal),
      charges: purchase.charges.map((c) => ({
        chargeType: c.chargeType,
        direction: c.direction,
        amount: formatMoney(c.amount),
        accountCode: chargeAccountMap[c.chargeType] || undefined,
      })),
      ...taxSplit,
      netPayable: formatMoney(purchase.netPayable),
    });

    const entry = await postingService.postEntry(
      tx,
      {
        postingKey: `PURCHASE:${purchase.id}:APPROVED`,
        entryDate: formatCalendarDate(purchase.purchaseDate),
        voucherType: 'PURCHASE',
        sourceType: 'PURCHASE',
        sourceId: purchase.id,
        sourceNumber: purchase.voucherNumber,
        narration: `Purchase ${purchase.voucherNumber} from ${purchase.vendor?.name || purchase.vendorId}`,
        postedBy: actorUserId,
        lines: postingLines,
      },
      {
        isSystemCaller: true,
        ip: context.ip || null,
        requestId: context.requestId || null,
        fyStartMonth: settings.operations.financialYearStartMonth || 4,
      }
    );

    await tx.purchase.update({
      where: { id: entityId },
      data: {
        status: 'APPROVED',
        approvedById: actorUserId,
        approvedAt: new Date(),
        journalEntryId: entry.id,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    return { journalEntryId: entry.id };
  },

  onRejected: async (tx, { entityId, actorUserId }) => {
    await tx.purchase.update({
      where: { id: entityId },
      data: {
        status: 'REJECTED',
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });
  },

  onReturned: async (tx, { entityId, actorUserId }) => {
    await tx.purchase.update({
      where: { id: entityId },
      data: {
        status: 'RETURNED',
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });
  },

  getSummariesMap: async (ids) => {
    if (!ids || ids.length === 0) return new Map();
    const rows = await prisma.purchase.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        voucherNumber: true,
        purchaseDate: true,
        vendorId: true,
        netPayable: true,
        status: true,
        createdById: true,
        vendor: { select: { name: true, code: true } },
      },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          voucherNumber: r.voucherNumber,
          documentDate: formatCalendarDate(r.purchaseDate),
          vendorId: r.vendorId,
          vendorName: r.vendor?.name || null,
          amount: formatMoney(r.netPayable),
          status: r.status,
          createdById: r.createdById,
        },
      ])
    );
  },
});

async function actOnPurchase(id, { action, comment = null, expectedLevelNo = null }, { actorUserId, ip = null, requestId = null }) {
  await prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: { vendor: { select: { name: true } } },
    });
    if (!purchase) {
      throw new AppError('NOT_FOUND', 'Purchase voucher not found');
    }
    if (purchase.status !== 'PENDING_APPROVAL') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Purchase is in status ${purchase.status} and is not pending approval`
      );
    }

    await actOnApproval(
      tx,
      {
        entityType: 'PURCHASE',
        entityId: id,
        action,
        actorUserId,
        comment,
        entityCreatorId: purchase.createdById,
        voucherNumber: purchase.voucherNumber,
        eventPrefix: 'PURCHASE',
        extraEventPayload: {
          vendorId: purchase.vendorId,
          vendorName: purchase.vendor?.name || null,
          purchaseDate: formatCalendarDate(purchase.purchaseDate),
        },
      },
      { ip, requestId, expectedLevelNo }
    );
  }, TX_OPTS);

  return getPurchaseById(id, { canViewAll: true, userId: actorUserId });
}

/**
 * Cancel purchase: DRAFT/RETURNED (no accounting impact) OR APPROVED (Owner-only with reversal).
 */
async function cancelPurchase(
  id,
  { reason, reversalDate = null },
  { actorUserId, canEditDraft = false, canCancelApproved = false, canViewAll = true, ip = null, requestId = null }
) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Cancellation reason (min 3 chars) is required', [
      { field: 'reason', message: 'Reason is required (min 3 characters)' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "purchases" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const existing = await tx.purchase.findUnique({
      where: { id },
      include: {
        returns: { where: { status: 'APPROVED' }, select: { id: true, voucherNumber: true } },
      },
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Purchase voucher not found');
    }

    if (existing.status === 'DRAFT' || existing.status === 'RETURNED' || existing.status === 'PENDING_APPROVAL') {
      if (!canEditDraft && !canCancelApproved) {
        throw new AppError('FORBIDDEN', 'Missing permission to cancel purchase');
      }
      if (!canViewAll && existing.createdById !== actorUserId) {
        throw new AppError('FORBIDDEN', 'You can only cancel your own unapproved purchases');
      }

      // Close any open PENDING approval request & steps when cancelling before approval
      const pendingReqs = await tx.approvalRequest.findMany({
        where: { entityType: 'PURCHASE', entityId: id, status: 'PENDING' },
        select: { id: true },
      });
      if (pendingReqs.length > 0) {
        const reqIds = pendingReqs.map((r) => r.id);
        await tx.approvalStep.updateMany({
          where: { requestId: { in: reqIds }, status: { in: ['PENDING', 'WAITING'] } },
          data: { status: 'SKIPPED' },
        });
        await tx.approvalRequest.updateMany({
          where: { id: { in: reqIds } },
          data: { status: 'CANCELLED', completedAt: new Date(), version: { increment: 1 } },
        });
      }

      await tx.purchase.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorUserId,
          cancelledAt: new Date(),
          cancelReason: trimmedReason,
          updatedById: actorUserId,
          version: { increment: 1 },
        },
      });

      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.PURCHASE_CANCELLED,
        entityType: 'PURCHASE',
        entityId: id,
        payload: {
          voucherNumber: existing.voucherNumber,
          previousStatus: existing.status,
          reason: trimmedReason,
          cancelledById: actorUserId,
        },
      });

      await logActivity(tx, {
        userId: actorUserId,
        action: 'PURCHASE_CANCELLED',
        entityType: 'purchase',
        entityId: id,
        before: { status: existing.status },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });

      const { purchase, attachments } = await fetchFullPurchase(tx, id);
      return serializePurchase(purchase, { attachments });
    }

    if (existing.status === 'APPROVED') {
      if (!canCancelApproved) {
        throw new AppError('FORBIDDEN', 'Only Owner (purchases.cancel) may cancel an approved purchase');
      }
      if (toDecimal(existing.paidAmount).gt(0)) {
        throw new AppError(
          'PURCHASE_HAS_PAYMENTS',
          `Cannot cancel approved purchase ${existing.voucherNumber}: paidAmount is ₹${formatMoney(existing.paidAmount)}. Cancel payments first.`
        );
      }
      if (existing.returns && existing.returns.length > 0) {
        throw new AppError(
          'PURCHASE_HAS_APPROVED_RETURNS',
          `Cannot cancel approved purchase ${existing.voucherNumber}: ${existing.returns.length} approved purchase return(s) exist. Cancel returns first.`
        );
      }

      if (existing.journalEntryId) {
        const revDate = reversalDate || formatCalendarDate(existing.purchaseDate);
        await postingService.reverseEntry(
          tx,
          {
            entryId: existing.journalEntryId,
            reversalDate: revDate,
            reason: `Purchase ${existing.voucherNumber} cancelled: ${trimmedReason}`,
            postedBy: actorUserId,
          },
          { ip, requestId }
        );
      }

      const updated = await tx.purchase.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledById: actorUserId,
          cancelledAt: new Date(),
          cancelReason: trimmedReason,
          updatedById: actorUserId,
          version: { increment: 1 },
        },
      });

      await onPurchaseCancelled(tx, updated, { actorUserId, reason: trimmedReason, ip, requestId });

      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.PURCHASE_CANCELLED,
        entityType: 'PURCHASE',
        entityId: id,
        payload: {
          voucherNumber: existing.voucherNumber,
          previousStatus: 'APPROVED',
          journalEntryId: existing.journalEntryId,
          reason: trimmedReason,
          cancelledById: actorUserId,
        },
      });

      await logActivity(tx, {
        userId: actorUserId,
        action: 'PURCHASE_APPROVED_CANCELLED',
        entityType: 'purchase',
        entityId: id,
        before: { status: 'APPROVED', journalEntryId: existing.journalEntryId },
        after: { status: 'CANCELLED', reason: trimmedReason },
        ip,
        requestId,
      });

      const { purchase, attachments } = await fetchFullPurchase(tx, id);
      return serializePurchase(purchase, { attachments });
    }

    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Cannot cancel purchase in status ${existing.status}`
    );
  }, TX_OPTS);
}

/**
 * Clone any purchase into a fresh DRAFT (POST /purchases/:id/clone).
 */
async function clonePurchase(id, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const { purchase } = await fetchFullPurchase(prisma, id);
  assertPurchaseReadScope(purchase, { canViewAll, userId: actorUserId });

  return createPurchase(
    {
      purchaseDate: formatCalendarDate(purchase.purchaseDate),
      vendorId: purchase.vendorId,
      billNumber: null,
      billDate: null,
      remarks: purchase.remarks ? `Cloned from ${purchase.voucherNumber || purchase.id}: ${purchase.remarks}` : `Cloned from ${purchase.voucherNumber || purchase.id}`,
      lines: purchase.lines.map((l) => ({
        productId: l.productId,
        quantity: String(l.quantity),
        unit: l.unit,
        bagWeightKg: l.bagWeightKg ? String(l.bagWeightKg) : null,
        rate: String(l.rate),
        taxRate: String(l.taxRate),
        remarks: l.remarks,
      })),
      charges: purchase.charges.map((c) => ({
        chargeType: c.chargeType,
        amount: String(c.amount),
        direction: c.direction,
        remarks: c.remarks,
      })),
      confirmDuplicate: true,
    },
    { actorUserId, ip, requestId }
  );
}

async function getPurchaseSummary(callerCtx = {}) {
  const where = !callerCtx.canViewAll || callerCtx.scope === 'mine'
    ? { createdById: callerCtx.userId }
    : {};

  const groups = await prisma.purchase.groupBy({
    by: ['status'],
    where,
    _count: { _all: true },
    _sum: { netPayable: true, paidAmount: true },
  });

  const byStatus = {};
  let totalCount = 0;
  let totalAmount = new Decimal(0);

  for (const g of groups) {
    const sumNet = toDecimal(g._sum.netPayable || 0);
    const sumPaid = toDecimal(g._sum.paidAmount || 0);
    byStatus[g.status] = {
      count: g._count._all,
      netPayable: formatMoney(sumNet),
      paidAmount: formatMoney(sumPaid),
    };
    totalCount += g._count._all;
    totalAmount = totalAmount.plus(sumNet);
  }

  return {
    totalCount,
    totalNetPayable: formatMoney(totalAmount),
    byStatus,
  };
}

/**
 * Vendor-wise purchase history + summary (GET /vendors/:id/purchase-history).
 */
async function getVendorPurchaseHistory(vendorId, query = {}) {
  const vendor = await prisma.party.findUnique({
    where: { id: vendorId },
    select: { id: true, code: true, name: true, type: true },
  });
  if (!vendor || vendor.type !== 'VENDOR') {
    throw new AppError('NOT_FOUND', 'Vendor not found');
  }

  const { page, pageSize, skip, take } = parsePagination(query, ['purchaseDate', 'netPayable'], '-purchaseDate');
  const where = {
    vendorId,
    status: query.status || 'APPROVED',
  };
  if (query.from || query.to) {
    where.purchaseDate = {};
    if (query.from) where.purchaseDate.gte = parseCalendarDate(query.from);
    if (query.to) where.purchaseDate.lte = parseCalendarDate(query.to);
  }

  const [total, pagedRows, allMatching] = await Promise.all([
    prisma.purchase.count({ where }),
    prisma.purchase.findMany({
      where,
      skip,
      take,
      orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
      include: {
        lines: { include: { product: { select: { id: true, code: true, name: true } } } },
      },
    }),
    prisma.purchase.findMany({
      where,
      orderBy: { purchaseDate: 'desc' },
      select: {
        id: true,
        purchaseDate: true,
        netPayable: true,
        subtotal: true,
        lines: {
          select: {
            productId: true,
            weightKg: true,
            amount: true,
            product: { select: { id: true, code: true, name: true } },
          },
        },
      },
    }),
  ]);

  let totalWeightKg = new Decimal(0);
  let totalAmount = new Decimal(0);
  const byProduct = new Map();

  for (const p of allMatching) {
    totalAmount = totalAmount.plus(toDecimal(p.netPayable));
    for (const l of p.lines) {
      const w = toDecimal(l.weightKg);
      const a = toDecimal(l.amount);
      totalWeightKg = totalWeightKg.plus(w);
      if (!byProduct.has(l.productId)) {
        byProduct.set(l.productId, {
          productId: l.productId,
          productCode: l.product?.code || null,
          productName: l.product?.name || null,
          totalWeightKg: new Decimal(0),
          totalGoodsAmount: new Decimal(0),
        });
      }
      const agg = byProduct.get(l.productId);
      agg.totalWeightKg = agg.totalWeightKg.plus(w);
      agg.totalGoodsAmount = agg.totalGoodsAmount.plus(a);
    }
  }

  const averageRatePerProduct = Array.from(byProduct.values()).map((agg) => ({
    productId: agg.productId,
    productCode: agg.productCode,
    productName: agg.productName,
    totalWeightKg: formatQty(agg.totalWeightKg),
    totalGoodsAmount: formatMoney(agg.totalGoodsAmount),
    avgRatePerKg: agg.totalWeightKg.gt(0)
      ? agg.totalGoodsAmount.div(agg.totalWeightKg).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : '0.00',
    avgRatePerQuintal: agg.totalWeightKg.gt(0)
      ? agg.totalGoodsAmount.times(100).div(agg.totalWeightKg).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : '0.00',
  }));

  return {
    summary: {
      vendor,
      purchaseCount: allMatching.length,
      totalQuantityKg: formatQty(totalWeightKg),
      totalAmount: formatMoney(totalAmount),
      lastPurchaseDate: allMatching[0] ? formatCalendarDate(allMatching[0].purchaseDate) : null,
      averageRatePerProduct,
    },
    items: pagedRows.map((p) => serializePurchase(p)),
    meta: { page, pageSize, total },
  };
}

/**
 * Product-wise purchase history + vendor/month summary + rate trend (GET /products/:id/purchase-history).
 */
async function getProductPurchaseHistory(productId, query = {}) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, code: true, name: true, unit: true },
  });
  if (!product) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }

  const { page, pageSize, skip, take } = parsePagination(query, ['createdAt'], '-createdAt');
  const purchaseWhere = {
    status: query.status || 'APPROVED',
    ...(query.vendorId ? { vendorId: query.vendorId } : {}),
  };
  if (query.from || query.to) {
    purchaseWhere.purchaseDate = {};
    if (query.from) purchaseWhere.purchaseDate.gte = parseCalendarDate(query.from);
    if (query.to) purchaseWhere.purchaseDate.lte = parseCalendarDate(query.to);
  }

  const lineWhere = {
    productId,
    purchase: purchaseWhere,
  };

  const [total, pagedLines, allLines] = await Promise.all([
    prisma.purchaseLine.count({ where: lineWhere }),
    prisma.purchaseLine.findMany({
      where: lineWhere,
      skip,
      take,
      orderBy: [{ purchase: { purchaseDate: 'desc' } }, { id: 'desc' }],
      include: {
        purchase: {
          select: {
            id: true,
            voucherNumber: true,
            purchaseDate: true,
            status: true,
            vendor: { select: { id: true, code: true, name: true } },
          },
        },
      },
    }),
    prisma.purchaseLine.findMany({
      where: lineWhere,
      orderBy: [{ purchase: { purchaseDate: 'asc' } }, { lineNo: 'asc' }],
      include: {
        purchase: {
          select: {
            id: true,
            voucherNumber: true,
            purchaseDate: true,
            vendorId: true,
            vendor: { select: { id: true, code: true, name: true } },
          },
        },
      },
    }),
  ]);

  let totalWeightKg = new Decimal(0);
  let totalAmount = new Decimal(0);
  const byVendorMap = new Map();
  const byMonthMap = new Map();
  const rateTrend = [];

  for (const l of allLines) {
    const w = toDecimal(l.weightKg);
    const a = toDecimal(l.amount);
    const dStr = formatCalendarDate(l.purchase.purchaseDate);
    const monthKey = dStr.slice(0, 7);
    const perKgRate = w.gt(0) ? a.div(w).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0);

    totalWeightKg = totalWeightKg.plus(w);
    totalAmount = totalAmount.plus(a);

    rateTrend.push({
      date: dStr,
      voucherNumber: l.purchase.voucherNumber,
      vendorName: l.purchase.vendor?.name || null,
      unit: l.unit,
      rate: formatMoney(l.rate),
      ratePerKg: formatMoney(perKgRate),
      weightKg: formatQty(w),
    });

    const vId = l.purchase.vendorId;
    if (!byVendorMap.has(vId)) {
      byVendorMap.set(vId, {
        vendorId: vId,
        vendorCode: l.purchase.vendor?.code || null,
        vendorName: l.purchase.vendor?.name || null,
        count: 0,
        weightKg: new Decimal(0),
        amount: new Decimal(0),
      });
    }
    const vAgg = byVendorMap.get(vId);
    vAgg.count += 1;
    vAgg.weightKg = vAgg.weightKg.plus(w);
    vAgg.amount = vAgg.amount.plus(a);

    if (!byMonthMap.has(monthKey)) {
      byMonthMap.set(monthKey, { month: monthKey, count: 0, weightKg: new Decimal(0), amount: new Decimal(0) });
    }
    const mAgg = byMonthMap.get(monthKey);
    mAgg.count += 1;
    mAgg.weightKg = mAgg.weightKg.plus(w);
    mAgg.amount = mAgg.amount.plus(a);
  }

  return {
    summary: {
      product,
      lineCount: allLines.length,
      totalQuantityKg: formatQty(totalWeightKg),
      totalGoodsAmount: formatMoney(totalAmount),
      avgRatePerKg: totalWeightKg.gt(0)
        ? totalAmount.div(totalWeightKg).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
        : '0.00',
      byVendor: Array.from(byVendorMap.values()).map((v) => ({
        vendorId: v.vendorId,
        vendorCode: v.vendorCode,
        vendorName: v.vendorName,
        count: v.count,
        totalWeightKg: formatQty(v.weightKg),
        totalAmount: formatMoney(v.amount),
      })),
      byMonth: Array.from(byMonthMap.values()).map((m) => ({
        month: m.month,
        count: m.count,
        totalWeightKg: formatQty(m.weightKg),
        totalAmount: formatMoney(m.amount),
      })),
      rateTrend,
    },
    items: pagedLines.map((l) => ({
      lineId: l.id,
      purchaseId: l.purchase.id,
      voucherNumber: l.purchase.voucherNumber,
      purchaseDate: formatCalendarDate(l.purchase.purchaseDate),
      vendor: l.purchase.vendor,
      quantity: formatQty(l.quantity),
      unit: l.unit,
      weightKg: formatQty(l.weightKg),
      rate: formatMoney(l.rate),
      amount: formatMoney(l.amount),
    })),
    meta: { page, pageSize, total },
  };
}

/**
 * M6 Service Hook: updates paidAmount and paymentStatus strictly inside a payment transaction.
 */
async function applyPaymentToPurchase(tx, { purchaseId, amountDelta }) {
  const rows = await tx.$queryRaw`
    SELECT "id", "status", "net_payable", "paid_amount"
    FROM "purchases"
    WHERE "id" = ${purchaseId}::uuid
    FOR UPDATE
  `;
  if (!rows || rows.length === 0) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  const p = rows[0];
  if (p.status !== 'APPROVED') {
    throw new AppError('INVALID_STATE_TRANSITION', 'Payments can only be applied to APPROVED purchases');
  }

  const net = toDecimal(p.net_payable);
  const nextPaid = toDecimal(p.paid_amount).plus(toDecimal(amountDelta)).toDecimalPlaces(2);
  if (nextPaid.isNegative() || nextPaid.gt(net)) {
    throw new AppError('VALIDATION_ERROR', 'Payment delta exceeds net payable bounds');
  }

  const nextPaymentStatus = nextPaid.isZero()
    ? 'UNPAID'
    : nextPaid.equals(net)
      ? 'PAID'
      : 'PARTIAL';

  return tx.purchase.update({
    where: { id: purchaseId },
    data: {
      paidAmount: formatMoney(nextPaid),
      paymentStatus: nextPaymentStatus,
      version: { increment: 1 },
    },
  });
}

module.exports = {
  calculateDryRun,
  createPurchase,
  createPurchaseInTx,
  listPurchases,
  getPurchaseById,
  updatePurchase,
  submitPurchase,
  submitPurchaseInTx,
  actOnPurchase,
  cancelPurchase,
  clonePurchase,
  getPurchaseSummary,
  getVendorPurchaseHistory,
  getProductPurchaseHistory,
  applyPaymentToPurchase,
  registerPurchaseCancelledHook,
  onPurchaseCancelled,
  serializePurchase,
};
