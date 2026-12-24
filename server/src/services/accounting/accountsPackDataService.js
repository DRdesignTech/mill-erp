const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { getCompanyProfile } = require('../finance/financeSettingsService');
const { getProfitAndLoss, getBalanceSheet } = require('./financialStatementsService');
const { normalizeReportDateRange } = require('./reportService');
const { closingVisibilitySql } = require('./closingVisibility');

const ZERO = new Decimal(0);

function d(val) {
  return toDecimal(val || 0).toDecimalPlaces(2);
}

function addDaysIso(iso, days) {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + (Number(days) || 0));
  return dt.toISOString().slice(0, 10);
}

function daysBetween(laterIso, earlierIso) {
  if (!laterIso || !earlierIso) return 0;
  const a = new Date(`${laterIso}T00:00:00Z`).getTime();
  const b = new Date(`${earlierIso}T00:00:00Z`).getTime();
  return Math.floor((a - b) / 86400000);
}

function bucketForAge(daysOverdue) {
  if (daysOverdue <= 0) return 'notDue';
  if (daysOverdue <= 30) return 'd0_30';
  if (daysOverdue <= 60) return 'd31_60';
  if (daysOverdue <= 90) return 'd61_90';
  return 'd90p';
}

function emptyAging() {
  return { notDue: ZERO, d0_30: ZERO, d31_60: ZERO, d61_90: ZERO, d90p: ZERO };
}

function serializeAging(ag) {
  return {
    notDue: formatMoney(ag.notDue),
    d0_30: formatMoney(ag.d0_30),
    d31_60: formatMoney(ag.d31_60),
    d61_90: formatMoney(ag.d61_90),
    d90p: formatMoney(ag.d90p),
  };
}

function monthKey(iso) {
  if (!iso || iso.length < 7) return null;
  return iso.slice(0, 7);
}

function monthLabel(ym) {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(m) - 1] || m} ${String(y).slice(2)}`;
}

async function resolvePackRange({ from, to }) {
  const todayStr = getTodayIstDateString();
  if (from && to) {
    return normalizeReportDateRange({ from, to });
  }
  const todayDate = parseCalendarDate(todayStr);
  const fy =
    (await prisma.financialYear.findFirst({
      where: { startDate: { lte: todayDate }, endDate: { gte: todayDate } },
    })) || (await prisma.financialYear.findFirst({ orderBy: { endDate: 'desc' } }));

  const defaultFrom = fy ? formatCalendarDate(fy.startDate) : `${todayStr.slice(0, 4)}-04-01`;
  return normalizeReportDateRange({ from: from || defaultFrom, to: to || todayStr });
}

function sumAging(ag) {
  return d(ag.notDue).plus(d(ag.d0_30)).plus(d(ag.d31_60)).plus(d(ag.d61_90)).plus(d(ag.d90p));
}

/**
 * FIFO aging builder directly from control-ledger journal_lines (1100 / 2001).
 * Handles opening balances, invoices/bills, returns, payments/receipts, and on-account manual journals.
 */
function computeLedgerAging({ entries, controlCode, isDebitNormal, dueDateBySourceNo, partyTermsById, asOnStr }) {
  // Sort chronologically so FIFO always settles oldest open items first
  const chrono = [...entries].sort((a, b) => {
    const da = formatCalendarDate(a.entryDate);
    const db = formatCalendarDate(b.entryDate);
    if (da !== db) return da < db ? -1 : 1;
    return new Date(a.postedAt).getTime() - new Date(b.postedAt).getTime();
  });

  const openLotsByParty = new Map();
  const unappliedByParty = new Map();

  for (const je of chrono) {
    const entryIso = formatCalendarDate(je.entryDate);
    if (entryIso > asOnStr) continue;

    for (const l of je.lines || []) {
      if (l.account?.code !== controlCode || !l.partyId) continue;
      const partyId = l.partyId;
      const inc = isDebitNormal ? d(l.debit).minus(d(l.credit)) : d(l.credit).minus(d(l.debit));
      if (inc.isZero()) continue;

      if (inc.gt(0)) {
        const termsDays = partyTermsById.get(partyId) ?? 0;
        const explicitDue = je.sourceNumber ? dueDateBySourceNo.get(je.sourceNumber) : null;
        const dueIso = explicitDue || addDaysIso(entryIso, termsDays);
        const lots = openLotsByParty.get(partyId) || [];
        lots.push({ entryIso, dueIso, remaining: inc });
        openLotsByParty.set(partyId, lots);
      } else {
        let toSettle = inc.abs();
        const lots = openLotsByParty.get(partyId) || [];
        for (const lot of lots) {
          if (toSettle.isZero()) break;
          if (lot.remaining.isZero()) continue;
          const applied = Decimal.min(lot.remaining, toSettle);
          lot.remaining = lot.remaining.minus(applied);
          toSettle = toSettle.minus(applied);
        }
        if (toSettle.gt(0)) {
          unappliedByParty.set(partyId, (unappliedByParty.get(partyId) || ZERO).plus(toSettle));
        }
      }
    }
  }

  const aging = emptyAging();
  for (const lots of openLotsByParty.values()) {
    for (const lot of lots) {
      if (lot.remaining.lte(0)) continue;
      const overDays = Math.max(0, daysBetween(asOnStr, lot.dueIso));
      const bk = bucketForAge(overDays);
      aging[bk] = aging[bk].plus(lot.remaining);
    }
  }
  for (const unapplied of unappliedByParty.values()) {
    if (unapplied.gt(0)) {
      aging.notDue = aging.notDue.minus(unapplied);
    }
  }
  return aging;
}

/**
 * Independent ledger tie-out queries (Correction D).
 * Queries journal_lines directly without reusing Balance Sheet / P&L builders.
 */
async function runIndependentLedgerTieOut({ toDate, fromDate, pack, includeClosing = false }) {
  const closingSql = closingVisibilitySql(toDate, includeClosing);

  const [tbRows, controlRows, gstRows, cashBankRows, pnlRows] = await Promise.all([
    prisma.$queryRaw`
      SELECT
        COALESCE(SUM(jl."debit"), 0)::text AS total_dr,
        COALESCE(SUM(jl."credit"), 0)::text AS total_cr
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE je."entry_date" <= ${toDate}::date
        ${closingSql}
    `,
    prisma.$queryRaw`
      SELECT
        a."code",
        COALESCE(SUM(jl."debit"), 0)::text AS total_dr,
        COALESCE(SUM(jl."credit"), 0)::text AS total_cr
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "accounts" a ON a."id" = jl."account_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE a."code" IN ('1100', '2001')
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
      GROUP BY a."code"
    `,
    prisma.$queryRaw`
      SELECT COALESCE(SUM(jl."credit" - jl."debit"), 0)::text AS net_cr
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "accounts" a ON a."id" = jl."account_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE a."code" IN ('2101', '2102', '2103')
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
    `,
    prisma.$queryRaw`
      SELECT COALESCE(SUM(jl."debit" - jl."credit"), 0)::text AS net_dr
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "accounts" a ON a."id" = jl."account_id"
      JOIN "account_groups" ag ON ag."id" = a."group_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE (a."code" = '1001' OR ag."code" = 'BANK')
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
    `,
    prisma.$queryRaw`
      SELECT
        COALESCE(SUM(CASE WHEN ag."nature" = 'INCOME' THEN jl."credit" - jl."debit" ELSE 0 END), 0)::text AS total_income,
        COALESCE(SUM(CASE WHEN ag."nature" = 'EXPENSE' THEN jl."debit" - jl."credit" ELSE 0 END), 0)::text AS total_expense
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "accounts" a ON a."id" = jl."account_id"
      JOIN "account_groups" ag ON ag."id" = a."group_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE ag."nature" IN ('INCOME', 'EXPENSE')
        AND je."entry_date" >= ${fromDate}::date
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
    `,
  ]);

  const tbDr = d(tbRows[0]?.total_dr);
  const tbCr = d(tbRows[0]?.total_cr);

  const arRow = controlRows.find((r) => r.code === '1100');
  const apRow = controlRows.find((r) => r.code === '2001');
  const ledgerReceivables = arRow ? d(arRow.total_dr).minus(d(arRow.total_cr)) : ZERO;
  const ledgerPayables = apRow ? d(apRow.total_cr).minus(d(apRow.total_dr)) : ZERO;
  const ledgerGst = d(gstRows[0]?.net_cr);
  const ledgerCashBank = d(cashBankRows[0]?.net_dr);
  const ledgerNetPnl = d(pnlRows[0]?.total_income).minus(d(pnlRows[0]?.total_expense));

  const reportReceivables = d(pack.kpis.totalCustomerDue);
  const reportPayables = d(pack.kpis.totalVendorDue);
  const reportGst = d(pack.kpis.gstPayable);
  const reportAssets = d(pack.kpis.totalAssets);
  const reportLiabPlusEq = d(pack.kpis.totalLiabilities).plus(d(pack.kpis.totalEquity));
  const reportCashClosing = d(pack.kpis.totalCashAndBank);
  const reportCashFormula = d(pack.kpis.openingCashAndBank).plus(d(pack.kpis.totalMoneyIn)).minus(d(pack.kpis.totalMoneyOut));
  const arAgingTotal = sumAging(pack.arAging);
  const apAgingTotal = sumAging(pack.apAging);
  const reportNetPnl = d(pack.pnlSummary.netProfitLoss);

  const makeCheck = (key, name, expectedD, actualD) => {
    const diff = expectedD.minus(actualD);
    return {
      key,
      name,
      expected: formatMoney(expectedD),
      actual: formatMoney(actualD),
      diff: formatMoney(diff),
      pass: diff.isZero(),
    };
  };

  return [
    makeCheck('trial_balance', 'Trial Balance (Total Debit = Total Credit)', tbDr, tbCr),
    makeCheck('ar_control', 'Customer Receivables = Ledger 1100', ledgerReceivables, reportReceivables),
    makeCheck('ap_control', 'Vendor Payables = Ledger 2001', ledgerPayables, reportPayables),
    makeCheck('ar_aging', 'Customer Aging Total = Ledger 1100', ledgerReceivables, arAgingTotal),
    makeCheck('ap_aging', 'Vendor Aging Total = Ledger 2001', ledgerPayables, apAgingTotal),
    makeCheck('gst_payable', 'GST Output Payable = Ledgers 2101+2102+2103', ledgerGst, reportGst),
    makeCheck('balance_sheet', 'Balance Sheet (Assets = Liabilities + Equity)', reportAssets, reportLiabPlusEq),
    makeCheck('pnl_net', 'P&L Net Profit / (Loss) = Ledger Income - Expense', ledgerNetPnl, reportNetPnl),
    makeCheck('cash_closing', 'Closing Cash+Bank = Ledger 1001+BANK', ledgerCashBank, reportCashClosing),
    makeCheck('cash_formula', 'Cash Flow (Opening + Money In - Money Out = Closing)', reportCashFormula, reportCashClosing),
  ];
}

async function buildAccountsPackData({ from, to, strictTieOut = true } = {}) {
  const { fromDate, toDate, fromStr, toStr } = await resolvePackRange({ from, to });
  const todayStr = toStr; // evaluate aging as of report end date

  const [
    profile,
    pnl,
    bs,
    parties,
    purchases,
    salesInvoices,
    payments,
    receipts,
    expenses,
    companyBanks,
    cashBankAccounts,
    allEntriesUpToEnd,
  ] = await Promise.all([
    getCompanyProfile().catch(() => ({ legalName: 'Mill ERP', tradeName: 'Mill ERP' })),
    getProfitAndLoss({ from: fromStr, to: toStr, includeClosing: 'false' }),
    getBalanceSheet({ asOn: toStr, includeClosing: 'false' }),
    prisma.party.findMany({
      select: { id: true, code: true, type: true, name: true, mobile: true, gstin: true, paymentTermsDays: true, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.purchase.findMany({
      where: {
        status: 'APPROVED',
        purchaseDate: { gte: fromDate, lte: toDate },
      },
      include: {
        vendor: { select: { id: true, code: true, name: true, type: true, paymentTermsDays: true } },
        charges: true,
      },
      orderBy: { purchaseDate: 'desc' },
    }),
    prisma.salesInvoice.findMany({
      where: {
        status: 'APPROVED',
        invoiceDate: { gte: fromDate, lte: toDate },
      },
      include: {
        customer: { select: { id: true, code: true, name: true, paymentTermsDays: true } },
      },
      orderBy: { invoiceDate: 'desc' },
    }),
    prisma.payment.findMany({
      where: {
        status: 'APPROVED',
        paymentDate: { gte: fromDate, lte: toDate },
      },
      include: {
        party: { select: { id: true, code: true, type: true, name: true } },
        companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
      },
      orderBy: { paymentDate: 'desc' },
    }),
    prisma.receipt.findMany({
      where: {
        status: 'APPROVED',
        receiptDate: { gte: fromDate, lte: toDate },
      },
      include: {
        customer: { select: { id: true, code: true, name: true } },
        companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
      },
      orderBy: { receiptDate: 'desc' },
    }),
    prisma.expense.findMany({
      where: {
        status: 'APPROVED',
        expenseDate: { gte: fromDate, lte: toDate },
      },
      include: {
        category: { select: { id: true, code: true, name: true } },
        companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
      },
      orderBy: { expenseDate: 'desc' },
    }),
    prisma.companyBankAccount.findMany({
      include: { ledgerAccount: { select: { id: true, code: true, name: true } } },
      orderBy: [{ isDefault: 'desc' }, { label: 'asc' }],
    }),
    prisma.account.findMany({
      where: {
        OR: [{ code: '1001' }, { group: { code: 'BANK' } }],
      },
      select: { id: true, code: true, name: true, isActive: true, companyBankAccountId: true },
      orderBy: { code: 'asc' },
    }),
    prisma.journalEntry.findMany({
      where: {
        entryDate: { lte: toDate },
      },
      include: {
        lines: {
          include: {
            account: { select: { id: true, code: true, name: true } },
            party: { select: { id: true, code: true, name: true, type: true } },
          },
        },
      },
      orderBy: [{ entryDate: 'desc' }, { postedAt: 'desc' }],
    }),
  ]);

  // --- Identify Reversal Pairs where BOTH entries fall inside [fromStr, toStr] (Correction B) ---
  const entryDateMap = new Map();
  for (const je of allEntriesUpToEnd) {
    entryDateMap.set(je.id, formatCalendarDate(je.entryDate));
  }
  const nettedReversalPairIds = new Set();
  for (const je of allEntriesUpToEnd) {
    if (!je.reversesEntryId) continue;
    const revDate = formatCalendarDate(je.entryDate);
    const origDate = entryDateMap.get(je.reversesEntryId);
    if (
      revDate >= fromStr && revDate <= toStr &&
      origDate && origDate >= fromStr && origDate <= toStr
    ) {
      nettedReversalPairIds.add(je.id);
      nettedReversalPairIds.add(je.reversesEntryId);
    }
  }

  // --- Cash & Bank Position per Account (Correction A: keep CONTRA per account; Opening dated inside period goes to Opening) ---
  const cashBankIdSet = new Set(cashBankAccounts.map((a) => a.id));
  const bankPosMap = new Map();
  for (const a of cashBankAccounts) {
    const meta = companyBanks.find((b) => b.ledgerAccount?.id === a.id || b.id === a.companyBankAccountId);
    bankPosMap.set(a.id, {
      id: a.id,
      code: a.code,
      name:
        a.code === '1001'
          ? 'Cash in Hand'
          : meta
            ? `${meta.label || meta.bankName} (..${meta.accountLast4 || '****'})`
            : a.name,
      isActive: a.isActive && (!meta || meta.isActive),
      opening: ZERO,
      moneyIn: ZERO,
      moneyOut: ZERO,
      closing: ZERO,
    });
  }

  // Company-wide Money In / Money Out (excludes OPENING_BALANCE, CONTRA, and netted reversal pairs)
  let companyOpeningCashBank = ZERO;
  let companyMoneyIn = ZERO;
  let companyMoneyOut = ZERO;
  const monthlyCashMap = new Map();
  const manualCustomerReceipts = [];

  for (const je of allEntriesUpToEnd) {
    const dt = formatCalendarDate(je.entryDate);
    const isOpening = je.voucherType === 'OPENING_BALANCE' || dt < fromStr;
    const isInPeriod = dt >= fromStr && dt <= toStr;
    const isNettedPair = nettedReversalPairIds.has(je.id);
    const isContra = je.voucherType === 'CONTRA';

    for (const l of je.lines || []) {
      if (!cashBankIdSet.has(l.accountId)) continue;
      const bp = bankPosMap.get(l.accountId);
      const dr = d(l.debit);
      const cr = d(l.credit);
      const net = dr.minus(cr);

      if (isOpening) {
        bp.opening = bp.opening.plus(net);
        companyOpeningCashBank = companyOpeningCashBank.plus(net);
      } else if (isInPeriod && !isNettedPair) {
        // Per-account: include CONTRA so Opening + In - Out = Closing for EVERY account
        bp.moneyIn = bp.moneyIn.plus(dr);
        bp.moneyOut = bp.moneyOut.plus(cr);

        // Company-wide: exclude CONTRA so internal transfers never inflate Money In / Out
        if (!isContra) {
          companyMoneyIn = companyMoneyIn.plus(dr);
          companyMoneyOut = companyMoneyOut.plus(cr);

          const mk = monthKey(dt);
          if (mk) {
            const prev = monthlyCashMap.get(mk) || { key: mk, label: monthLabel(mk), moneyIn: ZERO, moneyOut: ZERO };
            prev.moneyIn = prev.moneyIn.plus(dr);
            prev.moneyOut = prev.moneyOut.plus(cr);
            monthlyCashMap.set(mk, prev);
          }
        }
      }
    }

    // Detect manual journal receipts against Sundry Debtors (1100) for Customer Summary
    if (isInPeriod && !isNettedPair && je.voucherType === 'MANUAL_JOURNAL') {
      const cashDrLines = (je.lines || []).filter((l) => cashBankIdSet.has(l.accountId) && d(l.debit).gt(0));
      const debtorCrLines = (je.lines || []).filter((l) => l.account?.code === '1100' && d(l.credit).gt(0) && l.partyId);
      if (cashDrLines.length > 0 && debtorCrLines.length > 0) {
        for (const dl of debtorCrLines) {
          manualCustomerReceipts.push({
            date: dt,
            refNumber: je.sourceNumber || je.entryNumber,
            partyId: dl.partyId,
            partyName: dl.party?.name || 'Customer',
            amount: d(dl.credit),
            remarks: dl.narration || je.narration || 'Manual journal receipt (On Account)',
          });
        }
      }
    }
  }

  // Filter inactive zero-activity bank accounts (Answer #2: hide 1500 if opening, closing & movement all zero)
  const allBankPositions = [...bankPosMap.values()].map((bp) => {
    const closing = bp.opening.plus(bp.moneyIn).minus(bp.moneyOut);
    return {
      ...bp,
      closing,
    };
  });
  const bankPositions = allBankPositions
    .filter((bp) => {
      if (!bp.isActive && bp.opening.isZero() && bp.moneyIn.isZero() && bp.moneyOut.isZero() && bp.closing.isZero()) {
        return false;
      }
      return true;
    })
    .map((bp) => ({
      code: bp.code,
      name: bp.name,
      opening: formatMoney(bp.opening),
      moneyIn: formatMoney(bp.moneyIn),
      moneyOut: formatMoney(bp.moneyOut),
      closing: formatMoney(bp.closing),
    }));

  const totalCashAndBankD = allBankPositions.reduce((s, b) => s.plus(b.closing), ZERO);
  const netCashFlowD = companyMoneyIn.minus(companyMoneyOut);

  // --- Balance Sheet & Equity Extraction (exact fields, Decimal math) ---
  const equityAccounts = Array.isArray(bs?.equity?.accounts) ? bs.equity.accounts : [];
  const capitalAccountObj = equityAccounts.find((a) => a.code === '3001');
  const openingBalEquityObj = equityAccounts.find((a) => a.code === '3999');
  const totalCapitalD = d(capitalAccountObj?.balance || 0);
  const openingBalanceEquityD = d(openingBalEquityObj?.balance || 0);
  const totalAssetsD = d(bs?.assets?.totalAssets || 0);
  const totalLiabilitiesD = d(bs?.liabilities?.totalLiabilities || 0);
  const totalEquityD = d(bs?.equity?.totalEquity || 0);
  const stockValueD = d(bs?.assets?.closingStock?.amount || pnl?.summary?.closingStock || 0);
  const gstPayableD = d(bs?.liabilities?.otherCurrentLiabilities?.total || 0);
  const negativeCashBankD = d(bs?.liabilities?.negativeCashAndBank?.total || 0);
  const positiveBankD = d(bs?.assets?.cashAndBank?.total || 0);
  const profitIsProvisional = bs?.assets?.closingStock?.source !== 'VALUATION';

  // --- Customer Summary (tied to Control Ledger 1100, including Manual Journals) ---
  const partyById = new Map(parties.map((p) => [p.id, p]));
  const customerMap = new Map();
  const ensureCustomer = (id, fallbackName = 'Customer', fallbackCode = '') => {
    if (!customerMap.has(id)) {
      const p = partyById.get(id);
      customerMap.set(id, {
        id,
        code: p?.code || fallbackCode,
        name: p?.name || fallbackName,
        invoiceCount: 0,
        openingBalance: ZERO,
        billed: ZERO,
        receivedInvoices: ZERO,
        manualReceived: ZERO,
        balanceDue: ZERO,
        overdue: ZERO,
      });
    }
    return customerMap.get(id);
  };

  const arAging = emptyAging();
  let totalSalesBilledD = ZERO;
  let totalSalesReceivedD = ZERO;
  let totalCustomerOverdueD = ZERO;

  for (const inv of salesInvoices) {
    const billed = d(inv.grandTotal);
    const recv = d(inv.receivedAmount);
    const bal = d(inv.balanceAmount);
    totalSalesBilledD = totalSalesBilledD.plus(billed);
    totalSalesReceivedD = totalSalesReceivedD.plus(recv);

    const dueIso = inv.dueDate ? formatCalendarDate(inv.dueDate) : formatCalendarDate(inv.invoiceDate);
    const overDays = bal.gt(0) ? Math.max(0, daysBetween(todayStr, dueIso)) : 0;
    if (bal.gt(0)) {
      const bk = bucketForAge(overDays);
      arAging[bk] = arAging[bk].plus(bal);
      if (overDays > 0) totalCustomerOverdueD = totalCustomerOverdueD.plus(bal);
    }

    const entry = ensureCustomer(inv.customerId, inv.customer?.name, inv.customer?.code);
    entry.invoiceCount += 1;
    entry.billed = entry.billed.plus(billed);
    entry.receivedInvoices = entry.receivedInvoices.plus(recv);
    if (overDays > 0 && bal.gt(0)) entry.overdue = entry.overdue.plus(bal);
  }

  for (const mr of manualCustomerReceipts) {
    const entry = ensureCustomer(mr.partyId, mr.partyName);
    entry.manualReceived = entry.manualReceived.plus(mr.amount);
    totalSalesReceivedD = totalSalesReceivedD.plus(mr.amount);
  }

  // Reconcile each customer's exact balance directly from 1100 journal_lines up to toDate
  for (const je of allEntriesUpToEnd) {
    for (const l of je.lines || []) {
      if (l.account?.code !== '1100' || !l.partyId) continue;
      const entry = ensureCustomer(l.partyId, l.party?.name, l.party?.code);
      const net = d(l.debit).minus(d(l.credit));
      if (je.voucherType === 'OPENING_BALANCE') {
        entry.openingBalance = entry.openingBalance.plus(net);
      }
      entry.balanceDue = entry.balanceDue.plus(net);
    }
  }

  const customersSummary = [...customerMap.values()]
    .filter((c) => c.invoiceCount > 0 || !c.balanceDue.isZero() || !c.manualReceived.isZero() || !c.openingBalance.isZero())
    .sort((a, b) => b.balanceDue.minus(a.balanceDue).toNumber() || b.billed.minus(a.billed).toNumber())
    .map((c) => ({
      code: c.code,
      name: c.name,
      invoiceCount: c.invoiceCount,
      openingBalance: formatMoney(c.openingBalance),
      billed: formatMoney(c.billed),
      received: formatMoney(c.receivedInvoices.plus(c.manualReceived)),
      manualReceived: formatMoney(c.manualReceived),
      balanceDue: formatMoney(c.balanceDue),
      overdue: formatMoney(c.overdue),
    }));

  const totalCustomerDueD = customersSummary.reduce((s, c) => s.plus(d(c.balanceDue)), ZERO);

  // --- Vendor & Transporter Summary (tied to Control Ledger 2001: includes Opening Balance & Purchase Returns) ---
  const vendorMap = new Map();
  const transporterMap = new Map();
  const ensureVendor = (id, fallbackName = 'Vendor', fallbackCode = '') => {
    if (!vendorMap.has(id)) {
      const p = partyById.get(id);
      vendorMap.set(id, {
        id,
        code: p?.code || fallbackCode,
        name: p?.name || fallbackName,
        paymentTermsDays: p?.paymentTermsDays ?? 0,
        billCount: 0,
        openingBalance: ZERO,
        goodsValue: ZERO,
        extraCharges: ZERO,
        returns: ZERO,
        totalBilled: ZERO,
        paid: ZERO,
        balanceToPay: ZERO,
      });
    }
    return vendorMap.get(id);
  };
  const ensureTransporter = (id, fallbackName = 'Transporter', fallbackCode = '') => {
    if (!transporterMap.has(id)) {
      const p = partyById.get(id);
      transporterMap.set(id, {
        id,
        code: p?.code || fallbackCode,
        name: p?.name || fallbackName,
        paymentCount: 0,
        totalBilled: ZERO,
        paid: ZERO,
        balanceToPay: ZERO,
      });
    }
    return transporterMap.get(id);
  };

  const apAging = emptyAging();
  let totalPurchasesGoodsD = ZERO;
  let totalPurchaseChargesD = ZERO;
  let totalPurchasesNetD = ZERO;
  let totalVendorPaidOnBillsD = ZERO;
  const purchaseChargeRows = [];
  const chargeTotalsByType = new Map();

  for (const pur of purchases) {
    const goods = d(pur.subtotal || pur.netPayable);
    const chargesSum = (pur.charges || []).reduce(
      (s, c) => s.plus(c.direction === 'DEDUCT' ? d(c.amount).neg() : d(c.amount)),
      ZERO
    );
    const net = d(pur.netPayable);
    const paid = d(pur.paidAmount);
    const bal = d(pur.balancePayable ?? Decimal.max(0, net.minus(paid)));

    totalPurchasesGoodsD = totalPurchasesGoodsD.plus(goods);
    totalPurchaseChargesD = totalPurchaseChargesD.plus(chargesSum);
    totalPurchasesNetD = totalPurchasesNetD.plus(net);
    totalVendorPaidOnBillsD = totalVendorPaidOnBillsD.plus(paid);

    const purIso = formatCalendarDate(pur.purchaseDate);
    const termsDays = pur.vendor?.paymentTermsDays ?? 0;
    const dueIso = addDaysIso(purIso, termsDays);
    if (bal.gt(0)) {
      const overDays = Math.max(0, daysBetween(todayStr, dueIso));
      const bk = bucketForAge(overDays);
      apAging[bk] = apAging[bk].plus(bal);
    }

    const vType = pur.vendor?.type || 'VENDOR';
    if (vType === 'TRANSPORTER') {
      const t = ensureTransporter(pur.vendorId, pur.vendor?.name, pur.vendor?.code);
      t.totalBilled = t.totalBilled.plus(net);
      t.paid = t.paid.plus(paid);
      t.balanceToPay = t.balanceToPay.plus(bal);
    } else {
      const v = ensureVendor(pur.vendorId, pur.vendor?.name, pur.vendor?.code);
      v.billCount += 1;
      v.goodsValue = v.goodsValue.plus(goods);
      v.extraCharges = v.extraCharges.plus(chargesSum);
      v.totalBilled = v.totalBilled.plus(net);
      v.paid = v.paid.plus(paid);
    }

    for (const c of pur.charges || []) {
      const amt = c.direction === 'DEDUCT' ? d(c.amount).neg() : d(c.amount);
      if (amt.isZero()) continue;
      const typeLabel = String(c.chargeType || 'OTHER')
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
      chargeTotalsByType.set(typeLabel, (chargeTotalsByType.get(typeLabel) || ZERO).plus(amt));
      purchaseChargeRows.push({
        source: 'Purchase Charge',
        date: purIso,
        refNumber: pur.voucherNumber || 'PUR',
        category: typeLabel,
        payee: pur.vendor?.name || 'Vendor',
        description: c.remarks || `Added on purchase ${pur.voucherNumber || ''}`,
        mode: 'Bill Charge',
        amount: formatMoney(amt),
      });
    }
  }

  // Reconcile EVERY vendor balance directly from Control Ledger 2001 (picks up opening balances & purchase returns!)
  for (const je of allEntriesUpToEnd) {
    for (const l of je.lines || []) {
      if (l.account?.code !== '2001' || !l.partyId) continue;
      const v = ensureVendor(l.partyId, l.party?.name, l.party?.code);
      const net = d(l.credit).minus(d(l.debit));
      if (je.voucherType === 'OPENING_BALANCE') {
        v.openingBalance = v.openingBalance.plus(net);
      } else if (je.voucherType === 'PURCHASE_RETURN') {
        v.returns = v.returns.plus(d(l.debit).minus(d(l.credit)));
      }
      v.balanceToPay = v.balanceToPay.plus(net);
    }
  }

  for (const pay of payments) {
    if (pay.party?.type === 'TRANSPORTER') {
      const t = ensureTransporter(pay.partyId, pay.party?.name, pay.party?.code);
      t.paymentCount += 1;
      t.paid = t.paid.plus(d(pay.amount));
    }
  }

  const vendorsSummary = [...vendorMap.values()]
    .filter((v) => v.billCount > 0 || !v.balanceToPay.isZero() || !v.openingBalance.isZero() || !v.returns.isZero())
    .sort((a, b) => b.balanceToPay.minus(a.balanceToPay).toNumber() || b.totalBilled.minus(a.totalBilled).toNumber())
    .map((v) => ({
      code: v.code,
      name: v.name,
      paymentTermsDays: v.paymentTermsDays,
      billCount: v.billCount,
      openingBalance: formatMoney(v.openingBalance),
      goodsValue: formatMoney(v.goodsValue),
      extraCharges: formatMoney(v.extraCharges),
      returns: formatMoney(v.returns),
      totalBilled: formatMoney(v.totalBilled),
      paid: formatMoney(v.paid),
      balanceToPay: formatMoney(v.balanceToPay),
    }));

  const totalVendorDueD = vendorsSummary.reduce((s, v) => s.plus(d(v.balanceToPay)), ZERO);

  const transportersSummary = [...transporterMap.values()]
    .filter((t) => !t.totalBilled.isZero() || !t.paid.isZero() || !t.balanceToPay.isZero())
    .sort((a, b) => b.paid.minus(a.paid).toNumber())
    .map((t) => ({
      code: t.code,
      name: t.name,
      paymentCount: t.paymentCount,
      totalBilled: formatMoney(t.totalBilled),
      paid: formatMoney(t.paid),
      balanceToPay: formatMoney(t.balanceToPay),
    }));

  // --- Standalone In-House Expenses ---
  let totalInHouseExpensesD = ZERO;
  const inHouseByCategory = new Map();
  const inHouseExpenseRows = expenses.map((e) => {
    const amt = d(e.totalAmount ?? e.amount);
    totalInHouseExpensesD = totalInHouseExpensesD.plus(amt);
    const cat = e.category?.name || 'General Expense';
    inHouseByCategory.set(cat, (inHouseByCategory.get(cat) || ZERO).plus(amt));
    return {
      source: 'In-House Expense',
      date: formatCalendarDate(e.expenseDate),
      refNumber: e.expenseNumber || 'EXP',
      category: cat,
      payee: e.payeeName || '—',
      description: e.description || '',
      mode: e.paymentMode,
      amount: formatMoney(amt),
    };
  });

  const allExpenses = [...inHouseExpenseRows, ...purchaseChargeRows].sort((a, b) => (a.date < b.date ? 1 : -1));
  const totalAllExpensesD = totalInHouseExpensesD.plus(totalPurchaseChargesD);

  // Spend slices for Donut Chart
  const spendSlices = [];
  if (totalPurchasesGoodsD.gt(0)) spendSlices.push({ label: 'Raw Material Bought', value: Number(formatMoney(totalPurchasesGoodsD)) });
  for (const [k, v] of chargeTotalsByType.entries()) {
    if (v.gt(0)) spendSlices.push({ label: k, value: Number(formatMoney(v)) });
  }
  for (const [k, v] of inHouseByCategory.entries()) {
    if (v.gt(0)) spendSlices.push({ label: k, value: Number(formatMoney(v)) });
  }
  spendSlices.sort((a, b) => b.value - a.value);

  const monthlyCashFlow = [...monthlyCashMap.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((m) => ({
      key: m.key,
      label: m.label,
      moneyIn: formatMoney(m.moneyIn),
      moneyOut: formatMoney(m.moneyOut),
    }));

  // --- Receipts & Payments Register (incl. manual journal customer receipts) ---
  const cashRegister = [
    ...receipts.map((r) => ({
      date: formatCalendarDate(r.receiptDate),
      type: 'Money In (Receipt)',
      refNumber: r.receiptNumber || 'RCT',
      party: r.customer?.name || 'Customer',
      mode: r.paymentMode,
      bank: r.companyBankAccount
        ? `${r.companyBankAccount.label || r.companyBankAccount.bankName} (..${r.companyBankAccount.accountLast4 || '****'})`
        : r.paymentMode === 'CASH'
          ? 'Cash in Hand'
          : '—',
      moneyIn: formatMoney(d(r.receivedAmount)),
      moneyOut: '0.00',
      remarks: r.utr || r.rrn || r.remarks || '',
    })),
    ...manualCustomerReceipts.map((mr) => ({
      date: mr.date,
      type: 'Money In (Journal — On Account)',
      refNumber: mr.refNumber,
      party: mr.partyName,
      mode: 'JOURNAL',
      bank: 'Cash / Bank',
      moneyIn: formatMoney(mr.amount),
      moneyOut: '0.00',
      remarks: mr.remarks,
    })),
    ...payments.map((p) => ({
      date: formatCalendarDate(p.paymentDate),
      type: p.party?.type === 'TRANSPORTER' ? 'Money Out (Transporter)' : p.payeeType === 'CUSTOMER' ? 'Money Out (Refund)' : 'Money Out (Vendor)',
      refNumber: p.paymentNumber || 'PAY',
      party: p.party?.name || 'Party',
      mode: p.paymentMode,
      bank: p.companyBankAccount
        ? `${p.companyBankAccount.label || p.companyBankAccount.bankName} (..${p.companyBankAccount.accountLast4 || '****'})`
        : p.paymentMode === 'CASH'
          ? 'Cash in Hand'
          : '—',
      moneyIn: '0.00',
      moneyOut: formatMoney(d(p.amount)),
      remarks: p.utr || p.rrn || p.remarks || '',
    })),
    ...expenses.map((e) => ({
      date: formatCalendarDate(e.expenseDate),
      type: `Money Out (Expense: ${e.category?.name || 'Mill'})`,
      refNumber: e.expenseNumber || 'EXP',
      party: e.payeeName || '—',
      mode: e.paymentMode,
      bank: e.companyBankAccount
        ? `${e.companyBankAccount.label || e.companyBankAccount.bankName} (..${e.companyBankAccount.accountLast4 || '****'})`
        : e.paymentMode === 'CASH'
          ? 'Cash in Hand'
          : '—',
      moneyIn: '0.00',
      moneyOut: formatMoney(d(e.totalAmount ?? e.amount)),
      remarks: e.description || e.remarks || '',
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));

  // --- Day Book Ledger Lines (ALL entries in period, incl. contra & reversals for audit trail) ---
  const dayBookRows = [];
  for (const je of allEntriesUpToEnd) {
    const dt = formatCalendarDate(je.entryDate);
    if (dt < fromStr || dt > toStr) continue;
    for (const l of je.lines || []) {
      dayBookRows.push({
        date: dt,
        entryNumber: je.entryNumber,
        voucherType: je.voucherType,
        sourceNumber: je.sourceNumber || '',
        account: `${l.account?.code || ''} ${l.account?.name || ''}`.trim(),
        party: l.party?.name || '',
        narration: l.narration || je.narration || '',
        debit: formatMoney(d(l.debit)),
        credit: formatMoney(d(l.credit)),
      });
    }
  }

  // --- Red Alerts (no duplicate lines, clear plain English) ---
  const redAlerts = [];
  const negItems = bs?.liabilities?.negativeCashAndBank?.accounts || [];
  if (negItems.some((i) => i.isCash)) {
    redAlerts.push('RED ALERT: Cash in Hand is negative — check missing cash receipts or wrong entries.');
  }
  if (negItems.some((i) => !i.isCash)) {
    redAlerts.push('RED ALERT: Bank account balance is negative (overdraft) — verify bank entries.');
  }
  if (totalCustomerOverdueD.gt(0)) {
    redAlerts.push(`Overdue from customers: Rs. ${formatMoney(totalCustomerOverdueD)}`);
  }

  const infoAlerts = [];
  if (profitIsProvisional) {
    infoAlerts.push('Provisional - closing stock not updated (using opening stock ledger balance).');
  }
  if (totalInHouseExpensesD.isZero()) {
    infoAlerts.push('No standalone in-house expenses recorded in this period (only purchase-linked charges appear).');
  }
  if (spendSlices.length > 0) {
    infoAlerts.push(`Largest spend area: ${spendSlices[0].label} (Rs. ${formatMoney(spendSlices[0].value)})`);
  }

  // --- Ledger-based FIFO Aging for Customers (1100) and Vendors (2001) ---
  const partyTermsById = new Map(parties.map((p) => [p.id, p.paymentTermsDays ?? 0]));
  const invDueDateMap = new Map(
    salesInvoices.map((inv) => [
      inv.invoiceNumber,
      inv.dueDate ? formatCalendarDate(inv.dueDate) : formatCalendarDate(inv.invoiceDate),
    ])
  );
  const purDueDateMap = new Map(
    purchases.map((pur) => [
      pur.voucherNumber,
      addDaysIso(formatCalendarDate(pur.purchaseDate), pur.vendor?.paymentTermsDays ?? 0),
    ])
  );

  const arAgingD = computeLedgerAging({
    entries: allEntriesUpToEnd,
    controlCode: '1100',
    isDebitNormal: true,
    dueDateBySourceNo: invDueDateMap,
    partyTermsById,
    asOnStr: todayStr,
  });
  const apAgingD = computeLedgerAging({
    entries: allEntriesUpToEnd,
    controlCode: '2001',
    isDebitNormal: false,
    dueDateBySourceNo: purDueDateMap,
    partyTermsById,
    asOnStr: todayStr,
  });

  // --- P&L Breakdown (Excl. GST — straight from ledger accounts) ---
  const salesExclGstD = d(pnl?.summary?.netSales || 0);
  const freightRecoveredD = d(pnl?.summary?.otherIncome || 0);
  const totalRevenueExclGstD = salesExclGstD.plus(freightRecoveredD);
  let purchaseReturnsD = ZERO;
  for (const je of allEntriesUpToEnd) {
    const dt = formatCalendarDate(je.entryDate);
    if (dt < fromStr || dt > toStr) continue;
    for (const l of je.lines || []) {
      if (l.account?.code === '5002') {
        purchaseReturnsD = purchaseReturnsD.plus(d(l.credit).minus(d(l.debit)));
      }
    }
  }
  const netPurchasesD = totalPurchasesGoodsD.minus(purchaseReturnsD);
  const totalCostsD = netPurchasesD.plus(totalPurchaseChargesD).plus(totalInHouseExpensesD);
  const grossProfitD = d(pnl?.summary?.grossProfit || 0);
  const netProfitLossD = totalRevenueExclGstD.minus(totalCostsD);

  const pack = {
    meta: {
      companyName: profile.tradeName || profile.legalName || 'Mill ERP',
      legalName: profile.legalName || profile.tradeName || 'Mill ERP',
      gstin: profile.gstin || '',
      address: [profile.addressLine1, profile.city, profile.state, profile.pincode].filter(Boolean).join(', '),
      fromStr,
      toStr,
      generatedAt: getTodayIstDateString(),
      profitIsProvisional,
      profitLabel: profitIsProvisional ? 'Net Profit / (Loss) — Provisional' : 'Net Profit / (Loss)',
    },
    pnlSummary: {
      salesExclGst: formatMoney(salesExclGstD),
      freightRecovered: formatMoney(freightRecoveredD),
      totalRevenue: formatMoney(totalRevenueExclGstD),
      rawPurchases: formatMoney(totalPurchasesGoodsD),
      purchaseReturns: formatMoney(purchaseReturnsD),
      netPurchases: formatMoney(netPurchasesD),
      purchaseCharges: formatMoney(totalPurchaseChargesD),
      inHouseExpenses: formatMoney(totalInHouseExpensesD),
      totalCosts: formatMoney(totalCostsD),
      netProfitLoss: formatMoney(netProfitLossD),
    },
    kpis: {
      capitalInvestment: formatMoney(totalCapitalD),
      openingBalanceEquity: formatMoney(openingBalanceEquityD),
      totalSalesBilled: formatMoney(totalSalesBilledD),
      totalSalesReceived: formatMoney(totalSalesReceivedD),
      totalCustomerDue: formatMoney(totalCustomerDueD),
      totalCustomerOverdue: formatMoney(totalCustomerOverdueD),
      totalPurchasesGoods: formatMoney(totalPurchasesGoodsD),
      totalPurchaseCharges: formatMoney(totalPurchaseChargesD),
      totalPurchasesNet: formatMoney(totalPurchasesNetD),
      totalVendorPaidOnBills: formatMoney(totalVendorPaidOnBillsD),
      totalVendorDue: formatMoney(totalVendorDueD),
      gstPayable: formatMoney(gstPayableD),
      negativeCashBank: formatMoney(negativeCashBankD),
      positiveBank: formatMoney(positiveBankD),
      totalInHouseExpenses: formatMoney(totalInHouseExpensesD),
      totalAllExpenses: formatMoney(totalAllExpensesD),
      openingCashAndBank: formatMoney(companyOpeningCashBank),
      totalMoneyIn: formatMoney(companyMoneyIn),
      totalMoneyOut: formatMoney(companyMoneyOut),
      netCashFlow: formatMoney(netCashFlowD),
      grossProfit: formatMoney(grossProfitD),
      netProfitLoss: formatMoney(netProfitLossD),
      totalCashAndBank: formatMoney(totalCashAndBankD),
      stockValue: formatMoney(stockValueD),
      totalAssets: formatMoney(totalAssetsD),
      totalLiabilities: formatMoney(totalLiabilitiesD),
      totalEquity: formatMoney(totalEquityD),
    },
    bankPositions,
    arAging: serializeAging(arAgingD),
    apAging: serializeAging(apAgingD),
    arAgingTotal: formatMoney(sumAging(arAgingD)),
    apAgingTotal: formatMoney(sumAging(apAgingD)),
    monthlyCashFlow,
    spendSlices,
    customersSummary,
    vendorsSummary,
    transportersSummary,
    allExpenses,
    inHouseExpenseRows,
    purchaseChargeRows,
    cashRegister,
    dayBookRows,
    pnl,
    bs,
    redAlerts,
    infoAlerts,
    checks: [],
  };

  // Run independent tie-out verification against journal_lines (Correction D)
  pack.checks = await runIndependentLedgerTieOut({ toDate, fromDate, pack, includeClosing: false });
  const failed = pack.checks.filter((c) => !c.pass);
  if (strictTieOut && failed.length > 0) {
    const details = failed.map((f) => `${f.name}: expected ${f.expected}, got ${f.actual} (diff ${f.diff})`).join('; ');
    throw new AppError('INTERNAL', `Accounts report failed ledger tie-out check — export blocked. ${details}`);
  }

  return pack;
}

module.exports = {
  buildAccountsPackData,
  runIndependentLedgerTieOut,
};
