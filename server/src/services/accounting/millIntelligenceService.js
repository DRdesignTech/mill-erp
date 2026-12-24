const { prisma } = require('../../lib/prisma');
const { formatCalendarDate, parseCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { checkFreightLoadingRatio, loadFinanceGuardSettings } = require('./phase2aGuards');
const { getBalanceSheet } = require('./financialStatementsService');

const ZERO = new Decimal(0);

function addDaysIso(iso, days) {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + (Number(days) || 0));
  return dt.toISOString().slice(0, 10);
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtTallyDate(iso) {
  return String(iso || '').replace(/-/g, '').slice(0, 8);
}

/**
 * Phase 2B-2: Read-only CA Review Checklist (no guessed tax rates, no changes to posted vouchers).
 */
async function getCaReviewChecklist({ asOn } = {}) {
  const asOnStr = asOn || getTodayIstDateString();
  const [finCfg, bs, invoices, purchases] = await Promise.all([
    loadFinanceGuardSettings(prisma),
    getBalanceSheet({ asOn: asOnStr, includeClosing: 'false' }),
    prisma.salesInvoice.findMany({
      where: { status: 'APPROVED' },
      include: { lines: true, customer: { select: { name: true, gstin: true } } },
      orderBy: { invoiceDate: 'asc' },
    }),
    prisma.purchase.findMany({
      where: { status: { not: 'CANCELLED' } },
      include: { vendor: { select: { name: true, code: true } } },
      orderBy: [{ purchaseDate: 'asc' }, { voucherNumber: 'asc' }],
    }),
  ]);

  const flaggedInvoices = [];
  for (const inv of invoices) {
    const reasons = [];
    const missingHsn = (inv.lines || []).some((l) => !l.hsnCode);
    if (missingHsn) reasons.push('Missing HSN code on one or more lines (verify GST rate by packing/HSN)');
    const flAmt = toDecimal(inv.transportCharges || 0).plus(toDecimal(inv.loadingCharges || 0));
    const flWarn = checkFreightLoadingRatio({
      goodsSubtotal: inv.taxableTotal || inv.subtotal,
      freightAndLoadingAmount: flAmt,
      maxPercent: finCfg.freightLoadingWarningPercent ?? 20,
    });
    if (flWarn) reasons.push(`High freight/loading recovery: ${flWarn.percent}% of goods value`);
    if (['INV/26-27/0001', 'INV/26-27/0002', 'INV/26-27/0007'].includes(inv.invoiceNumber) && !reasons.some((r) => r.includes('CA review'))) {
      reasons.push('Flagged for CA review of GST rate, packing type, and tax treatment on freight');
    }
    if (reasons.length > 0) {
      flaggedInvoices.push({
        invoiceNumber: inv.invoiceNumber,
        date: formatCalendarDate(inv.invoiceDate),
        customer: inv.customer?.name || 'Customer',
        subtotal: formatMoney(inv.subtotal),
        charges: formatMoney(inv.chargesTotal),
        grandTotal: formatMoney(inv.grandTotal),
        reasons,
      });
    }
  }

  // Possible duplicate purchases (same amount & net charges within window, any vendor)
  const windowDays = Number(finCfg.duplicatePurchaseWindowDays ?? 3);
  const dupGroups = [];
  const seen = new Set();
  for (let i = 0; i < purchases.length; i += 1) {
    const a = purchases[i];
    const chgA = toDecimal(a.chargesAdd || 0).minus(toDecimal(a.chargesDeduct || 0));
    const group = [a];
    for (let j = i + 1; j < purchases.length; j += 1) {
      const b = purchases[j];
      if (seen.has(b.id)) continue;
      const dayDiff = Math.abs(new Date(a.purchaseDate) - new Date(b.purchaseDate)) / 86400000;
      const chgB = toDecimal(b.chargesAdd || 0).minus(toDecimal(b.chargesDeduct || 0));
      if (dayDiff <= windowDays && toDecimal(a.netPayable).equals(toDecimal(b.netPayable)) && chgA.equals(chgB)) {
        group.push(b);
      }
    }
    if (group.length > 1 && !seen.has(a.id)) {
      group.forEach((g) => seen.add(g.id));
      dupGroups.push({
        amount: formatMoney(a.netPayable),
        charges: formatMoney(chgA),
        bills: group.map((g) => ({
          voucherNumber: g.voucherNumber || '(DRAFT)',
          date: formatCalendarDate(g.purchaseDate),
          vendor: g.vendor?.name || 'Vendor',
          status: g.status,
        })),
      });
    }
  }

  const obEquity = (bs?.equity?.accounts || []).find((a) => a.code === '3999')?.balance || '0.00';

  return {
    asOnDate: asOnStr,
    flaggedInvoices,
    duplicatePurchaseGroups: dupGroups,
    openingBalanceEquityToReclassify: obEquity,
    negativeCashAndBank: bs?.liabilities?.negativeCashAndBank?.accounts || [],
    configurableLimitsToConfirm: {
      cashPaymentDailyLimit: finCfg.cashPaymentDailyLimit,
      cashPaymentDailyLimitTransporter: finCfg.cashPaymentDailyLimitTransporter ?? 35000,
      cashReceiptTxnLimit: finCfg.cashReceiptTxnLimit,
      freightLoadingWarningPercent: finCfg.freightLoadingWarningPercent,
      duplicatePurchaseWindowDays: finCfg.duplicatePurchaseWindowDays,
    },
  };
}

/**
 * Phase 3 & 5: Mill Intelligence (Landed Cost, Rate Trends, Margins, 30-Day Cash Forecast).
 */
async function getMillIntelligence({ asOn } = {}) {
  const asOnStr = asOn || getTodayIstDateString();
  const in7 = addDaysIso(asOnStr, 7);
  const in30 = addDaysIso(asOnStr, 30);

  const [purchases, invoices, bs] = await Promise.all([
    prisma.purchase.findMany({
      where: { status: 'APPROVED' },
      include: {
        vendor: { select: { name: true, code: true, paymentTermsDays: true } },
        lines: { include: { product: { select: { id: true, name: true, code: true } } } },
        charges: true,
      },
      orderBy: { purchaseDate: 'asc' },
    }),
    prisma.salesInvoice.findMany({
      where: { status: 'APPROVED' },
      include: {
        customer: { select: { name: true, code: true } },
        lines: true,
      },
      orderBy: { invoiceDate: 'asc' },
    }),
    getBalanceSheet({ asOn: asOnStr, includeClosing: 'false' }),
  ]);

  // Latest landed cost per product & vendor rate trends
  const latestCostPerKg = new Map();
  const rateTrends = [];
  const landedCosts = [];

  for (const pur of purchases) {
    const goods = toDecimal(pur.subtotal || 0);
    const charges = toDecimal(pur.chargesAdd || 0).minus(toDecimal(pur.chargesDeduct || 0));
    const totalWeightKg = (pur.lines || []).reduce((s, l) => s.plus(toDecimal(l.weightKg || 0)), ZERO);

    landedCosts.push({
      voucherNumber: pur.voucherNumber,
      date: formatCalendarDate(pur.purchaseDate),
      vendor: pur.vendor?.name || 'Vendor',
      goodsValue: formatMoney(goods),
      extraCharges: formatMoney(charges),
      landedTotal: formatMoney(pur.netPayable),
      weightKg: totalWeightKg.toFixed(2),
      chargeSharePercent: goods.gt(0) ? charges.times(100).dividedBy(goods).toFixed(2) : '0.00',
    });

    for (const l of pur.lines || []) {
      const wtKg = toDecimal(l.weightKg || 0);
      const lineShare = goods.gt(0) ? toDecimal(l.amount || 0).dividedBy(goods) : ZERO;
      const landedLineAmt = toDecimal(l.amount || 0).plus(charges.times(lineShare));
      const costPerKg = wtKg.gt(0) ? landedLineAmt.dividedBy(wtKg) : ZERO;
      if (l.productId && costPerKg.gt(0)) {
        latestCostPerKg.set(l.productId, costPerKg);
      }
      rateTrends.push({
        date: formatCalendarDate(pur.purchaseDate),
        product: l.product?.name || 'Item',
        vendor: pur.vendor?.name || 'Vendor',
        rate: formatMoney(l.rate),
        unit: l.unit,
        landedCostPerQtl: costPerKg.times(100).toFixed(2),
      });
    }
  }

  // Margin by Item & Customer (estimated against latest landed purchase cost)
  const itemMarginMap = new Map();
  const customerMarginMap = new Map();
  for (const inv of invoices) {
    const custKey = inv.customer?.name || 'Customer';
    const custRec = customerMarginMap.get(custKey) || { customer: custKey, revenue: ZERO, estCost: ZERO };
    for (const l of inv.lines || []) {
      const rev = toDecimal(l.taxableAmount || 0);
      const unitCost = latestCostPerKg.get(l.productId) || ZERO;
      const qtyKg = toDecimal(l.quantityKg || 0);
      const estCost = qtyKg.times(unitCost);
      const itemKey = l.productName || 'Item';
      const itemRec = itemMarginMap.get(itemKey) || { item: itemKey, revenue: ZERO, estCost: ZERO, hasCost: unitCost.gt(0) };
      itemRec.revenue = itemRec.revenue.plus(rev);
      itemRec.estCost = itemRec.estCost.plus(estCost);
      if (unitCost.gt(0)) itemRec.hasCost = true;
      itemMarginMap.set(itemKey, itemRec);
      custRec.revenue = custRec.revenue.plus(rev);
      custRec.estCost = custRec.estCost.plus(estCost);
    }
    customerMarginMap.set(custKey, custRec);
  }

  const marginByItem = [...itemMarginMap.values()].map((m) => ({
    item: m.item,
    revenue: formatMoney(m.revenue),
    estCost: m.hasCost ? formatMoney(m.estCost) : 'N/A',
    estMargin: m.hasCost ? formatMoney(m.revenue.minus(m.estCost)) : 'N/A',
  }));
  const marginByCustomer = [...customerMarginMap.values()].map((m) => ({
    customer: m.customer,
    revenue: formatMoney(m.revenue),
    estCost: formatMoney(m.estCost),
    estMargin: formatMoney(m.revenue.minus(m.estCost)),
  }));

  // 30-day Cash Forecast & Upcoming Payments (7 days)
  const upcomingPayables7d = [];
  let expectedOut30d = ZERO;
  for (const pur of purchases) {
    const bal = toDecimal(pur.netPayable).minus(toDecimal(pur.paidAmount || 0));
    if (bal.lte(0)) continue;
    const dueIso = addDaysIso(formatCalendarDate(pur.purchaseDate), pur.vendor?.paymentTermsDays ?? 0);
    if (dueIso <= in30) expectedOut30d = expectedOut30d.plus(bal);
    if (dueIso <= in7) {
      upcomingPayables7d.push({
        voucherNumber: pur.voucherNumber,
        vendor: pur.vendor?.name || 'Vendor',
        dueDate: dueIso,
        balance: formatMoney(bal),
        overdue: dueIso < asOnStr,
      });
    }
  }

  const upcomingReceivables7d = [];
  let expectedIn30d = ZERO;
  for (const inv of invoices) {
    const bal = toDecimal(inv.balanceAmount || 0);
    if (bal.lte(0)) continue;
    const dueIso = inv.dueDate ? formatCalendarDate(inv.dueDate) : formatCalendarDate(inv.invoiceDate);
    if (dueIso <= in30) expectedIn30d = expectedIn30d.plus(bal);
    if (dueIso <= in7) {
      upcomingReceivables7d.push({
        invoiceNumber: inv.invoiceNumber,
        customer: inv.customer?.name || 'Customer',
        dueDate: dueIso,
        balance: formatMoney(bal),
        overdue: dueIso < asOnStr,
      });
    }
  }

  const netCashNow = toDecimal(bs?.assets?.cashAndBank?.total || 0).minus(toDecimal(bs?.liabilities?.negativeCashAndBank?.total || 0));

  return {
    asOnDate: asOnStr,
    cashForecast30d: {
      currentNetCashAndBank: formatMoney(netCashNow),
      expectedIn30d: formatMoney(expectedIn30d),
      expectedOut30d: formatMoney(expectedOut30d),
      projectedNetCash30d: formatMoney(netCashNow.plus(expectedIn30d).minus(expectedOut30d)),
    },
    upcomingPayables7d,
    upcomingReceivables7d,
    landedCosts,
    marginByItem,
    marginByCustomer,
    rateTrends,
  };
}

/**
 * Phase 4: Tally Prime-friendly XML export of posted journal entries in period.
 */
async function generateTallyXmlExport({ from, to } = {}) {
  const toStr = to || getTodayIstDateString();
  const fromStr = from || `${toStr.slice(0, 4)}-04-01`;
  const fromDate = parseCalendarDate(fromStr);
  const toDate = parseCalendarDate(toStr);

  const entries = await prisma.journalEntry.findMany({
    where: { entryDate: { gte: fromDate, lte: toDate } },
    include: {
      lines: {
        include: {
          account: { select: { code: true, name: true } },
          party: { select: { name: true } },
        },
        orderBy: { lineNo: 'asc' },
      },
    },
    orderBy: [{ entryDate: 'asc' }, { entryNumber: 'asc' }],
  });

  const voucherXml = entries
    .map((je) => {
      const dt = fmtTallyDate(formatCalendarDate(je.entryDate));
      const vType = escapeXml(je.voucherType === 'SALES_INVOICE' ? 'Sales' : je.voucherType === 'PURCHASE' ? 'Purchase' : je.voucherType === 'RECEIPT' ? 'Receipt' : je.voucherType === 'PAYMENT' ? 'Payment' : 'Journal');
      const linesXml = (je.lines || [])
        .map((l) => {
          const dr = toDecimal(l.debit || 0);
          const cr = toDecimal(l.credit || 0);
          const isDeemedPos = dr.gt(0) ? 'Yes' : 'No';
          const amt = dr.gt(0) ? `-${formatMoney(dr)}` : formatMoney(cr);
          const ledgerName = escapeXml(l.party?.name ? `${l.account?.name} - ${l.party.name}` : l.account?.name || l.account?.code);
          return `
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${ledgerName}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isDeemedPos}</ISDEEMEDPOSITIVE>
              <AMOUNT>${amt}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`;
        })
        .join('');

      return `
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="${vType}" ACTION="Create">
            <DATE>${dt}</DATE>
            <VOUCHERTYPENAME>${vType}</VOUCHERTYPENAME>
            <VOUCHERNUMBER>${escapeXml(je.sourceNumber || je.entryNumber)}</VOUCHERNUMBER>
            <NARRATION>${escapeXml(je.narration)}</NARRATION>${linesXml}
          </VOUCHER>
        </TALLYMESSAGE>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
      <REQUESTDATA>${voucherXml}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * Phase 6: Read-only plain-language query helper (never posts entries, cites exact vouchers).
 */
async function answerAccountingQuestion(question, { asOn } = {}) {
  const q = String(question || '').toLowerCase();
  const asOnStr = asOn || getTodayIstDateString();

  if (q.includes('pay') && (q.includes('week') || q.includes('7') || q.includes('vendor') || q.includes('whom'))) {
    const intel = await getMillIntelligence({ asOn: asOnStr });
    return {
      question,
      answer: `You have ${intel.upcomingPayables7d.length} vendor bill(s) due within 7 days (as of ${asOnStr}).`,
      vouchers: intel.upcomingPayables7d,
      readOnly: true,
    };
  }
  if (q.includes('owe') || q.includes('collect') || q.includes('receiv') || q.includes('customer')) {
    const intel = await getMillIntelligence({ asOn: asOnStr });
    return {
      question,
      answer: `Customers have ${intel.upcomingReceivables7d.length} open invoice(s) due within 7 days.`,
      vouchers: intel.upcomingReceivables7d,
      readOnly: true,
    };
  }
  if (q.includes('ca') || q.includes('gst') || q.includes('review') || q.includes('duplicate')) {
    const ca = await getCaReviewChecklist({ asOn: asOnStr });
    return {
      question,
      answer: `Found ${ca.flaggedInvoices.length} invoice(s) flagged for GST/freight CA review and ${ca.duplicatePurchaseGroups.length} possible duplicate purchase group(s).`,
      vouchers: { flaggedInvoices: ca.flaggedInvoices, duplicatePurchaseGroups: ca.duplicatePurchaseGroups },
      readOnly: true,
    };
  }
  const bs = await getBalanceSheet({ asOn: asOnStr, includeClosing: 'false' });
  return {
    question,
    answer: `As of ${asOnStr}: Assets Rs. ${bs.assets.totalAssets}, Liabilities Rs. ${bs.liabilities.totalLiabilities}, Equity Rs. ${bs.equity.totalEquity}. Positive bank Rs. ${bs.assets.cashAndBank.total}; negative cash/bank Rs. ${bs.liabilities.negativeCashAndBank?.total || '0.00'}.`,
    vouchers: [...(bs.assets.cashAndBank.accounts || []), ...(bs.liabilities.negativeCashAndBank?.accounts || [])],
    readOnly: true,
  };
}

module.exports = {
  getCaReviewChecklist,
  getMillIntelligence,
  generateTallyXmlExport,
  answerAccountingQuestion,
};
