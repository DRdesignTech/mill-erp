const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { splitTaxForVendorState } = require('../purchases/purchaseHelpers');
const { normalizeReportDateRange } = require('./reportService');
const { closingVisibilitySql } = require('./closingVisibility');

async function getCompanySettings() {
  const row = await prisma.appSetting.findUnique({ where: { key: 'company' } });
  return { ...DEFAULT_SETTINGS.company, ...(row?.value || {}) };
}

function resolveGstPeriod({ from, to, month } = {}) {
  if (month) {
    const m = String(month).trim();
    if (!/^\d{4}-\d{2}$/.test(m)) {
      throw new AppError('VALIDATION_ERROR', 'month must be in YYYY-MM format', [
        { field: 'month', message: 'Expected YYYY-MM' },
      ]);
    }
    const [yr, mo] = m.split('-').map((x) => Number.parseInt(x, 10));
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    return normalizeReportDateRange({
      from: `${m}-01`,
      to: `${m}-${String(lastDay).padStart(2, '0')}`,
    });
  }
  const todayStr = getTodayIstDateString();
  const f = from || `${todayStr.slice(0, 7)}-01`;
  const t = to || todayStr;
  return normalizeReportDateRange({ from: f, to: t });
}

function gstDisabledResponse(companySettings, range, extra = {}) {
  return {
    gstApplicable: false,
    gstScheme: companySettings.gstScheme || 'UNREGISTERED',
    note: `GST reporting is not applicable under GST scheme "${companySettings.gstScheme || 'UNREGISTERED'}"`,
    period: { from: range.fromStr, to: range.toStr },
    ...extra,
  };
}

async function getLedgerGstTotals(fromDate, toDate, accountCodes, side) {
  const closingSql = closingVisibilitySql(toDate, false);
  const rows = await prisma.$queryRaw`
    SELECT
      a."code",
      COALESCE(SUM(jl."debit"), 0)::text AS total_debit,
      COALESCE(SUM(jl."credit"), 0)::text AS total_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "accounts" a ON a."id" = jl."account_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE a."code" = ANY(${accountCodes}::text[])
      AND je."entry_date" >= ${fromDate}::date
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
    GROUP BY a."code"
  `;
  const map = new Map(rows.map((r) => [r.code, r]));
  const pickNet = (code) => {
    const r = map.get(code);
    if (!r) return new Decimal(0);
    const dr = toDecimal(r.total_debit);
    const cr = toDecimal(r.total_credit);
    return (side === 'CREDIT' ? cr.minus(dr) : dr.minus(cr)).toDecimalPlaces(2);
  };
  const cgst = pickNet(accountCodes[0]);
  const sgst = pickNet(accountCodes[1]);
  const igst = pickNet(accountCodes[2]);
  return {
    cgst,
    sgst,
    igst,
    total: cgst.plus(sgst).plus(igst).toDecimalPlaces(2),
  };
}

function buildTieOut(registerTotals, ledgerTotals) {
  const diffCgst = registerTotals.cgst.minus(ledgerTotals.cgst).toDecimalPlaces(2);
  const diffSgst = registerTotals.sgst.minus(ledgerTotals.sgst).toDecimalPlaces(2);
  const diffIgst = registerTotals.igst.minus(ledgerTotals.igst).toDecimalPlaces(2);
  const diffTotal = registerTotals.total.minus(ledgerTotals.total).toDecimalPlaces(2);
  return {
    register: {
      cgst: formatMoney(registerTotals.cgst),
      sgst: formatMoney(registerTotals.sgst),
      igst: formatMoney(registerTotals.igst),
      total: formatMoney(registerTotals.total),
    },
    ledger: {
      cgst: formatMoney(ledgerTotals.cgst),
      sgst: formatMoney(ledgerTotals.sgst),
      igst: formatMoney(ledgerTotals.igst),
      total: formatMoney(ledgerTotals.total),
    },
    difference: {
      cgst: formatMoney(diffCgst),
      sgst: formatMoney(diffSgst),
      igst: formatMoney(diffIgst),
      total: formatMoney(diffTotal),
    },
    isMatched: diffCgst.isZero() && diffSgst.isZero() && diffIgst.isZero() && diffTotal.isZero(),
  };
}

/**
 * Outward GST Sales Register (Sales Invoices - Sales Returns + Sales Debit Notes - Sales Credit Notes).
 */
async function getSalesRegister(query = {}) {
  const company = await getCompanySettings();
  const range = resolveGstPeriod(query);
  if (company.gstScheme && company.gstScheme !== 'REGULAR') {
    return {
      report: gstDisabledResponse(company, range, { rows: [], summary: null, b2bSummary: null, b2cSummary: null, ledgerTieOut: null }),
      meta: { page: 1, pageSize: 50, total: 0 },
    };
  }

  const { fromDate, toDate, fromStr, toStr } = range;
  const partyIdFilter = query.partyId || null;
  const supplyFilter = query.supplyType ? String(query.supplyType).toUpperCase() : null;
  const categoryFilter = query.category ? String(query.category).toUpperCase() : null; // B2B | B2C

  const [invoices, salesReturns, notes] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: {
        status: 'APPROVED',
        invoiceDate: { gte: fromDate, lte: toDate },
        ...(partyIdFilter ? { customerId: partyIdFilter } : {}),
      },
      include: { customer: { select: { id: true, code: true, name: true, gstin: true, state: true } } },
      orderBy: [{ invoiceDate: 'asc' }, { invoiceNumber: 'asc' }],
    }),
    prisma.salesReturn.findMany({
      where: {
        status: 'APPROVED',
        returnDate: { gte: fromDate, lte: toDate },
        ...(partyIdFilter ? { customerId: partyIdFilter } : {}),
      },
      include: { customer: { select: { id: true, code: true, name: true, gstin: true, state: true } } },
      orderBy: [{ returnDate: 'asc' }, { returnNumber: 'asc' }],
    }),
    prisma.adjustmentNote.findMany({
      where: {
        status: 'APPROVED',
        noteType: { in: ['SALES_CREDIT', 'SALES_DEBIT'] },
        noteDate: { gte: fromDate, lte: toDate },
        ...(partyIdFilter ? { partyId: partyIdFilter } : {}),
      },
      include: { party: { select: { id: true, code: true, name: true, gstin: true, state: true } } },
      orderBy: [{ noteDate: 'asc' }, { noteNumber: 'asc' }],
    }),
  ]);

  let rows = [];
  for (const inv of invoices) {
    const gstin = inv.customerGstin || inv.customer?.gstin || null;
    const category = gstin ? 'B2B' : 'B2C';
    rows.push({
      documentType: 'SALES_INVOICE',
      documentId: inv.id,
      documentNumber: inv.invoiceNumber,
      documentDate: formatCalendarDate(inv.invoiceDate),
      partyId: inv.customerId,
      partyCode: inv.customer?.code || null,
      partyName: inv.customer?.name || null,
      partyGstin: gstin,
      placeOfSupplyState: inv.placeOfSupplyState,
      supplyType: inv.supplyType,
      category,
      taxableValue: toDecimal(inv.taxableTotal),
      cgstAmount: toDecimal(inv.cgstTotal),
      sgstAmount: toDecimal(inv.sgstTotal),
      igstAmount: toDecimal(inv.igstTotal),
      totalValue: toDecimal(inv.grandTotal),
    });
  }

  for (const sr of salesReturns) {
    const gstin = sr.customer?.gstin || null;
    rows.push({
      documentType: 'SALES_RETURN',
      documentId: sr.id,
      documentNumber: sr.returnNumber,
      documentDate: formatCalendarDate(sr.returnDate),
      partyId: sr.customerId,
      partyCode: sr.customer?.code || null,
      partyName: sr.customer?.name || null,
      partyGstin: gstin,
      placeOfSupplyState: sr.customer?.state || null,
      supplyType: sr.isInterState ? 'INTER_STATE' : 'INTRA_STATE',
      category: gstin ? 'B2B' : 'B2C',
      taxableValue: toDecimal(sr.taxableTotal).negated(),
      cgstAmount: toDecimal(sr.cgstTotal).negated(),
      sgstAmount: toDecimal(sr.sgstTotal).negated(),
      igstAmount: toDecimal(sr.igstTotal).negated(),
      totalValue: toDecimal(sr.totalAmount).negated(),
    });
  }

  for (const note of notes) {
    const sign = note.noteType === 'SALES_CREDIT' ? -1 : 1;
    const gstin = note.party?.gstin || null;
    rows.push({
      documentType: note.noteType,
      documentId: note.id,
      documentNumber: note.noteNumber,
      documentDate: formatCalendarDate(note.noteDate),
      partyId: note.partyId,
      partyCode: note.party?.code || null,
      partyName: note.party?.name || null,
      partyGstin: gstin,
      placeOfSupplyState: note.placeOfSupplyState || note.party?.state || null,
      supplyType: note.isInterState ? 'INTER_STATE' : 'INTRA_STATE',
      category: gstin ? 'B2B' : 'B2C',
      taxableValue: toDecimal(note.taxableAmount).times(sign),
      cgstAmount: toDecimal(note.cgstAmount).times(sign),
      sgstAmount: toDecimal(note.sgstAmount).times(sign),
      igstAmount: toDecimal(note.igstAmount).times(sign),
      totalValue: toDecimal(note.totalAmount).times(sign),
    });
  }

  if (supplyFilter) rows = rows.filter((r) => r.supplyType === supplyFilter);
  if (categoryFilter) rows = rows.filter((r) => r.category === categoryFilter);
  rows.sort((a, b) => a.documentDate.localeCompare(b.documentDate) || String(a.documentNumber).localeCompare(String(b.documentNumber)));

  const acc = (filterFn) => {
    const sub = filterFn ? rows.filter(filterFn) : rows;
    const taxable = sub.reduce((s, r) => s.plus(r.taxableValue), new Decimal(0)).toDecimalPlaces(2);
    const cgst = sub.reduce((s, r) => s.plus(r.cgstAmount), new Decimal(0)).toDecimalPlaces(2);
    const sgst = sub.reduce((s, r) => s.plus(r.sgstAmount), new Decimal(0)).toDecimalPlaces(2);
    const igst = sub.reduce((s, r) => s.plus(r.igstAmount), new Decimal(0)).toDecimalPlaces(2);
    const totalVal = sub.reduce((s, r) => s.plus(r.totalValue), new Decimal(0)).toDecimalPlaces(2);
    return {
      count: sub.length,
      taxableValue: formatMoney(taxable),
      cgstAmount: formatMoney(cgst),
      sgstAmount: formatMoney(sgst),
      igstAmount: formatMoney(igst),
      totalTax: formatMoney(cgst.plus(sgst).plus(igst)),
      totalValue: formatMoney(totalVal),
      _rawTax: { cgst, sgst, igst, total: cgst.plus(sgst).plus(igst) },
    };
  };

  const fullSummary = acc();
  const b2bSummary = acc((r) => r.category === 'B2B');
  const b2cSummary = acc((r) => r.category === 'B2C');

  let ledgerTieOut = null;
  if (!partyIdFilter && !supplyFilter && !categoryFilter) {
    const ledgerTotals = await getLedgerGstTotals(
      fromDate,
      toDate,
      [SYSTEM_ACCOUNT_CODES.GST_OUTPUT_CGST, SYSTEM_ACCOUNT_CODES.GST_OUTPUT_SGST, SYSTEM_ACCOUNT_CODES.GST_OUTPUT_IGST],
      'CREDIT'
    );
    ledgerTieOut = buildTieOut(fullSummary._rawTax, ledgerTotals);
  }

  delete fullSummary._rawTax;
  delete b2bSummary._rawTax;
  delete b2cSummary._rawTax;

  const pageNum = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const sizeNum = Math.min(200, Math.max(1, Number.parseInt(query.pageSize, 10) || 50));
  const pagedRows = rows.slice((pageNum - 1) * sizeNum, pageNum * sizeNum).map((r) => ({
    ...r,
    taxableValue: formatMoney(r.taxableValue),
    cgstAmount: formatMoney(r.cgstAmount),
    sgstAmount: formatMoney(r.sgstAmount),
    igstAmount: formatMoney(r.igstAmount),
    totalTax: formatMoney(r.cgstAmount.plus(r.sgstAmount).plus(r.igstAmount)),
    totalValue: formatMoney(r.totalValue),
  }));

  return {
    report: {
      gstApplicable: true,
      gstScheme: company.gstScheme || 'REGULAR',
      period: { from: fromStr, to: toStr },
      summary: fullSummary,
      b2bSummary,
      b2cSummary,
      ledgerTieOut,
      rows: pagedRows,
    },
    meta: { page: pageNum, pageSize: sizeNum, total: rows.length },
  };
}

/**
 * Inward GST / ITC Purchase Register (Purchases - Purchase Returns + GST Expenses + Purchase Notes).
 */
async function getPurchaseRegister(query = {}) {
  const company = await getCompanySettings();
  const range = resolveGstPeriod(query);
  if (company.gstScheme && company.gstScheme !== 'REGULAR') {
    return {
      report: gstDisabledResponse(company, range, { rows: [], summary: null, ledgerTieOut: null }),
      meta: { page: 1, pageSize: 50, total: 0 },
    };
  }

  const { fromDate, toDate, fromStr, toStr } = range;
  const partyIdFilter = query.partyId || null;

  const [purchases, purchaseReturns, gstExpenses, notes] = await Promise.all([
    prisma.purchase.findMany({
      where: {
        status: { in: ['APPROVED', 'RETURNED'] },
        purchaseDate: { gte: fromDate, lte: toDate },
        ...(partyIdFilter ? { vendorId: partyIdFilter } : {}),
      },
      include: { vendor: { select: { id: true, code: true, name: true, gstin: true, state: true } } },
      orderBy: [{ purchaseDate: 'asc' }, { voucherNumber: 'asc' }],
    }),
    prisma.purchaseReturn.findMany({
      where: {
        status: 'APPROVED',
        returnDate: { gte: fromDate, lte: toDate },
        ...(partyIdFilter ? { vendorId: partyIdFilter } : {}),
      },
      include: { vendor: { select: { id: true, code: true, name: true, gstin: true, state: true } } },
      orderBy: [{ returnDate: 'asc' }, { voucherNumber: 'asc' }],
    }),
    partyIdFilter
      ? Promise.resolve([])
      : prisma.expense.findMany({
          where: {
            status: 'APPROVED',
            gstApplicable: true,
            expenseDate: { gte: fromDate, lte: toDate },
          },
          include: { category: { select: { name: true } } },
          orderBy: [{ expenseDate: 'asc' }, { expenseNumber: 'asc' }],
        }),
    prisma.adjustmentNote.findMany({
      where: {
        status: 'APPROVED',
        noteType: { in: ['PURCHASE_DEBIT', 'PURCHASE_CREDIT'] },
        noteDate: { gte: fromDate, lte: toDate },
        ...(partyIdFilter ? { partyId: partyIdFilter } : {}),
      },
      include: { party: { select: { id: true, code: true, name: true, gstin: true, state: true } } },
      orderBy: [{ noteDate: 'asc' }, { noteNumber: 'asc' }],
    }),
  ]);

  const rows = [];

  for (const pu of purchases) {
    const split = splitTaxForVendorState(pu.taxTotal, pu.vendor, company);
    rows.push({
      documentType: 'PURCHASE',
      documentId: pu.id,
      documentNumber: pu.voucherNumber,
      billNumber: pu.billNumber || null,
      documentDate: formatCalendarDate(pu.purchaseDate),
      partyId: pu.vendorId,
      partyCode: pu.vendor?.code || null,
      partyName: pu.vendor?.name || null,
      partyGstin: pu.vendor?.gstin || null,
      taxableValue: toDecimal(pu.subtotal),
      cgstAmount: toDecimal(split.cgstAmount),
      sgstAmount: toDecimal(split.sgstAmount),
      igstAmount: toDecimal(split.igstAmount),
      totalValue: toDecimal(pu.netPayable),
    });
  }

  for (const pr of purchaseReturns) {
    const split = splitTaxForVendorState(pr.taxTotal, pr.vendor, company);
    rows.push({
      documentType: 'PURCHASE_RETURN',
      documentId: pr.id,
      documentNumber: pr.voucherNumber,
      billNumber: null,
      documentDate: formatCalendarDate(pr.returnDate),
      partyId: pr.vendorId,
      partyCode: pr.vendor?.code || null,
      partyName: pr.vendor?.name || null,
      partyGstin: pr.vendor?.gstin || null,
      taxableValue: toDecimal(pr.subtotal).negated(),
      cgstAmount: toDecimal(split.cgstAmount).negated(),
      sgstAmount: toDecimal(split.sgstAmount).negated(),
      igstAmount: toDecimal(split.igstAmount).negated(),
      totalValue: toDecimal(pr.netAmount).negated(),
    });
  }

  for (const exp of gstExpenses) {
    rows.push({
      documentType: 'EXPENSE_ITC',
      documentId: exp.id,
      documentNumber: exp.expenseNumber,
      billNumber: null,
      documentDate: formatCalendarDate(exp.expenseDate),
      partyId: null,
      partyCode: null,
      partyName: exp.payeeName || exp.category?.name || 'Expense',
      partyGstin: null,
      taxableValue: toDecimal(exp.amount),
      cgstAmount: toDecimal(exp.cgstAmount),
      sgstAmount: toDecimal(exp.sgstAmount),
      igstAmount: toDecimal(exp.igstAmount),
      totalValue: toDecimal(exp.totalAmount),
    });
  }

  for (const note of notes) {
    const sign = note.noteType === 'PURCHASE_DEBIT' ? -1 : 1;
    rows.push({
      documentType: note.noteType,
      documentId: note.id,
      documentNumber: note.noteNumber,
      billNumber: null,
      documentDate: formatCalendarDate(note.noteDate),
      partyId: note.partyId,
      partyCode: note.party?.code || null,
      partyName: note.party?.name || null,
      partyGstin: note.party?.gstin || null,
      taxableValue: toDecimal(note.taxableAmount).times(sign),
      cgstAmount: toDecimal(note.cgstAmount).times(sign),
      sgstAmount: toDecimal(note.sgstAmount).times(sign),
      igstAmount: toDecimal(note.igstAmount).times(sign),
      totalValue: toDecimal(note.totalAmount).times(sign),
    });
  }

  rows.sort((a, b) => a.documentDate.localeCompare(b.documentDate) || String(a.documentNumber).localeCompare(String(b.documentNumber)));

  const taxable = rows.reduce((s, r) => s.plus(r.taxableValue), new Decimal(0)).toDecimalPlaces(2);
  const cgst = rows.reduce((s, r) => s.plus(r.cgstAmount), new Decimal(0)).toDecimalPlaces(2);
  const sgst = rows.reduce((s, r) => s.plus(r.sgstAmount), new Decimal(0)).toDecimalPlaces(2);
  const igst = rows.reduce((s, r) => s.plus(r.igstAmount), new Decimal(0)).toDecimalPlaces(2);
  const totalVal = rows.reduce((s, r) => s.plus(r.totalValue), new Decimal(0)).toDecimalPlaces(2);

  let ledgerTieOut = null;
  if (!partyIdFilter) {
    const ledgerTotals = await getLedgerGstTotals(
      fromDate,
      toDate,
      [SYSTEM_ACCOUNT_CODES.GST_INPUT_CGST, SYSTEM_ACCOUNT_CODES.GST_INPUT_SGST, SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST],
      'DEBIT'
    );
    ledgerTieOut = buildTieOut({ cgst, sgst, igst, total: cgst.plus(sgst).plus(igst) }, ledgerTotals);
  }

  const pageNum = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const sizeNum = Math.min(200, Math.max(1, Number.parseInt(query.pageSize, 10) || 50));
  const pagedRows = rows.slice((pageNum - 1) * sizeNum, pageNum * sizeNum).map((r) => ({
    ...r,
    taxableValue: formatMoney(r.taxableValue),
    cgstAmount: formatMoney(r.cgstAmount),
    sgstAmount: formatMoney(r.sgstAmount),
    igstAmount: formatMoney(r.igstAmount),
    totalTax: formatMoney(r.cgstAmount.plus(r.sgstAmount).plus(r.igstAmount)),
    totalValue: formatMoney(r.totalValue),
  }));

  return {
    report: {
      gstApplicable: true,
      gstScheme: company.gstScheme || 'REGULAR',
      period: { from: fromStr, to: toStr },
      summary: {
        count: rows.length,
        taxableValue: formatMoney(taxable),
        cgstAmount: formatMoney(cgst),
        sgstAmount: formatMoney(sgst),
        igstAmount: formatMoney(igst),
        totalTax: formatMoney(cgst.plus(sgst).plus(igst)),
        totalValue: formatMoney(totalVal),
      },
      ledgerTieOut,
      rows: pagedRows,
    },
    meta: { page: pageNum, pageSize: sizeNum, total: rows.length },
  };
}

/**
 * HSN Summary for outward (sales - sales returns) and inward (purchases - purchase returns).
 */
async function getHsnSummary(query = {}) {
  const company = await getCompanySettings();
  const range = resolveGstPeriod(query);
  if (company.gstScheme && company.gstScheme !== 'REGULAR') {
    return gstDisabledResponse(company, range, { outward: [], inward: [] });
  }

  const { fromDate, toDate, fromStr, toStr } = range;

  const outwardRows = await prisma.$queryRaw`
    WITH combined AS (
      SELECT
        COALESCE(NULLIF(TRIM(sil."hsn_code"), ''), 'UNSPECIFIED') AS hsn_code,
        sil."unit",
        sil."gst_rate"::text AS gst_rate,
        sil."quantity",
        sil."quantity_kg" AS weight_kg,
        sil."taxable_amount",
        sil."cgst_amount",
        sil."sgst_amount",
        sil."igst_amount",
        sil."line_total"
      FROM "sales_invoice_lines" sil
      JOIN "sales_invoices" si ON si."id" = sil."invoice_id"
      WHERE si."status" = 'APPROVED'
        AND si."invoice_date" >= ${fromDate}::date
        AND si."invoice_date" <= ${toDate}::date

      UNION ALL

      SELECT
        COALESCE(NULLIF(TRIM(p."hsn_code"), ''), 'UNSPECIFIED') AS hsn_code,
        srl."unit",
        srl."gst_rate"::text AS gst_rate,
        -srl."quantity",
        -srl."weight_kg",
        -srl."taxable_amount",
        -srl."cgst_amount",
        -srl."sgst_amount",
        -srl."igst_amount",
        -srl."line_total"
      FROM "sales_return_lines" srl
      JOIN "sales_returns" sr ON sr."id" = srl."sales_return_id"
      JOIN "products" p ON p."id" = srl."product_id"
      WHERE sr."status" = 'APPROVED'
        AND sr."return_date" >= ${fromDate}::date
        AND sr."return_date" <= ${toDate}::date
    )
    SELECT
      hsn_code,
      unit,
      gst_rate,
      COALESCE(SUM(quantity), 0)::text AS total_quantity,
      COALESCE(SUM(weight_kg), 0)::text AS total_weight_kg,
      COALESCE(SUM(taxable_amount), 0)::text AS taxable_value,
      COALESCE(SUM(cgst_amount), 0)::text AS cgst_amount,
      COALESCE(SUM(sgst_amount), 0)::text AS sgst_amount,
      COALESCE(SUM(igst_amount), 0)::text AS igst_amount,
      COALESCE(SUM(line_total), 0)::text AS total_value
    FROM combined
    GROUP BY hsn_code, unit, gst_rate
    ORDER BY hsn_code ASC, gst_rate ASC, unit ASC
  `;

  const inwardRows = await prisma.$queryRaw`
    WITH combined AS (
      SELECT
        COALESCE(NULLIF(TRIM(p."hsn_code"), ''), 'UNSPECIFIED') AS hsn_code,
        pl."unit",
        pl."tax_rate"::text AS gst_rate,
        pl."quantity",
        pl."weight_kg",
        pl."amount" AS taxable_amount,
        pl."tax_amount"
      FROM "purchase_lines" pl
      JOIN "purchases" pu ON pu."id" = pl."purchase_id"
      JOIN "products" p ON p."id" = pl."product_id"
      WHERE pu."status" IN ('APPROVED', 'RETURNED')
        AND pu."purchase_date" >= ${fromDate}::date
        AND pu."purchase_date" <= ${toDate}::date

      UNION ALL

      SELECT
        COALESCE(NULLIF(TRIM(p."hsn_code"), ''), 'UNSPECIFIED') AS hsn_code,
        prl."unit",
        prl."tax_rate"::text AS gst_rate,
        -prl."quantity",
        -prl."weight_kg",
        -prl."amount",
        -prl."tax_amount"
      FROM "purchase_return_lines" prl
      JOIN "purchase_returns" pr ON pr."id" = prl."purchase_return_id"
      JOIN "products" p ON p."id" = prl."product_id"
      WHERE pr."status" = 'APPROVED'
        AND pr."return_date" >= ${fromDate}::date
        AND pr."return_date" <= ${toDate}::date
    )
    SELECT
      hsn_code,
      unit,
      gst_rate,
      COALESCE(SUM(quantity), 0)::text AS total_quantity,
      COALESCE(SUM(weight_kg), 0)::text AS total_weight_kg,
      COALESCE(SUM(taxable_amount), 0)::text AS taxable_value,
      COALESCE(SUM(tax_amount), 0)::text AS total_tax
    FROM combined
    GROUP BY hsn_code, unit, gst_rate
    ORDER BY hsn_code ASC, gst_rate ASC, unit ASC
  `;

  return {
    gstApplicable: true,
    gstScheme: company.gstScheme || 'REGULAR',
    period: { from: fromStr, to: toStr },
    outward: outwardRows.map((r) => {
      const cgst = toDecimal(r.cgst_amount);
      const sgst = toDecimal(r.sgst_amount);
      const igst = toDecimal(r.igst_amount);
      return {
        hsnCode: r.hsn_code,
        unit: r.unit,
        gstRate: formatMoney(r.gst_rate),
        totalQuantity: toDecimal(r.total_quantity).toDecimalPlaces(3).toFixed(3),
        totalWeightKg: toDecimal(r.total_weight_kg).toDecimalPlaces(3).toFixed(3),
        taxableValue: formatMoney(r.taxable_value),
        cgstAmount: formatMoney(cgst),
        sgstAmount: formatMoney(sgst),
        igstAmount: formatMoney(igst),
        totalTax: formatMoney(cgst.plus(sgst).plus(igst)),
        totalValue: formatMoney(r.total_value),
      };
    }),
    inward: inwardRows.map((r) => {
      const tax = toDecimal(r.total_tax);
      const taxable = toDecimal(r.taxable_value);
      return {
        hsnCode: r.hsn_code,
        unit: r.unit,
        gstRate: formatMoney(r.gst_rate),
        totalQuantity: toDecimal(r.total_quantity).toDecimalPlaces(3).toFixed(3),
        totalWeightKg: toDecimal(r.total_weight_kg).toDecimalPlaces(3).toFixed(3),
        taxableValue: formatMoney(taxable),
        totalTax: formatMoney(tax),
        totalValue: formatMoney(taxable.plus(tax)),
      };
    }),
  };
}

/**
 * Monthly GST Summary (Output GST vs Input ITC + Net Payable/ITC Credit + Ledger Tie-out).
 */
async function getMonthlyGstSummary(query = {}) {
  const company = await getCompanySettings();
  const range = resolveGstPeriod(query);
  if (company.gstScheme && company.gstScheme !== 'REGULAR') {
    return gstDisabledResponse(company, range, { months: [], totals: null, ledgerTieOut: null });
  }

  const [salesRes, purchaseRes] = await Promise.all([
    getSalesRegister({ ...query, page: 1, pageSize: 200 }),
    getPurchaseRegister({ ...query, page: 1, pageSize: 200 }),
  ]);

  const outSummary = salesRes.report.summary;
  const inSummary = purchaseRes.report.summary;

  const outTotal = toDecimal(outSummary.totalTax);
  const inTotal = toDecimal(inSummary.totalTax);
  const netPayable = Decimal.max(0, outTotal.minus(inTotal)).toDecimalPlaces(2);
  const itcCarriedForward = Decimal.max(0, inTotal.minus(outTotal)).toDecimalPlaces(2);

  return {
    gstApplicable: true,
    gstScheme: company.gstScheme || 'REGULAR',
    period: { from: range.fromStr, to: range.toStr },
    outward: {
      taxableValue: outSummary.taxableValue,
      cgstAmount: outSummary.cgstAmount,
      sgstAmount: outSummary.sgstAmount,
      igstAmount: outSummary.igstAmount,
      totalOutputTax: outSummary.totalTax,
      b2bCount: salesRes.report.b2bSummary.count,
      b2bTotalTax: salesRes.report.b2bSummary.totalTax,
      b2cCount: salesRes.report.b2cSummary.count,
      b2cTotalTax: salesRes.report.b2cSummary.totalTax,
    },
    inwardItc: {
      taxableValue: inSummary.taxableValue,
      cgstAmount: inSummary.cgstAmount,
      sgstAmount: inSummary.sgstAmount,
      igstAmount: inSummary.igstAmount,
      totalInputTaxCredit: inSummary.totalTax,
    },
    netTaxPosition: {
      netGstPayable: formatMoney(netPayable),
      itcCarriedForward: formatMoney(itcCarriedForward),
    },
    ledgerTieOut: {
      outputGst: salesRes.report.ledgerTieOut,
      inputGst: purchaseRes.report.ledgerTieOut,
    },
  };
}

module.exports = {
  getSalesRegister,
  getPurchaseRegister,
  getHsnSummary,
  getMonthlyGstSummary,
};
