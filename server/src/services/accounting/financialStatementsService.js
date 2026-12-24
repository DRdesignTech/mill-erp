const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { SYSTEM_ACCOUNT_CODES, BANK_GROUP_CODE } = require('../../utils/defaultChartOfAccounts');
const { normalizeReportDateRange } = require('./reportService');
const { closingVisibilitySql, parseBooleanFlag } = require('./closingVisibility');
const { getLatestStockValuationAt } = require('../inventory/stockValuationService');
const { getAccountStatement } = require('../books/booksService');

async function resolveDefaultFiscalRange({ from, to }) {
  if (from && to) {
    return normalizeReportDateRange({ from, to });
  }
  const todayStr = getTodayIstDateString();
  const todayDate = parseCalendarDate(todayStr);
  const fy = await prisma.financialYear.findFirst({
    where: { startDate: { lte: todayDate }, endDate: { gte: todayDate } },
  }) || await prisma.financialYear.findFirst({ orderBy: { endDate: 'desc' } });

  const startStr = from || (fy ? formatCalendarDate(fy.startDate) : `${todayStr.slice(0, 4)}-04-01`);
  const endStr = to || todayStr;
  return normalizeReportDateRange({ from: startStr, to: endStr });
}

/**
 * Core Trading & Profit and Loss calculator for a single period [fromDate, toDate].
 */
async function computeProfitAndLossPeriod({ fromDate, toDate, fromStr, toStr, includeClosing = false }) {
  const closingSql = closingVisibilitySql(toDate, includeClosing);

  // 1. Income & Expense totals in [fromDate, toDate]
  const aggRows = await prisma.$queryRaw`
    WITH period_agg AS (
      SELECT
        jl."account_id",
        COALESCE(SUM(jl."debit"), 0) AS period_debit,
        COALESCE(SUM(jl."credit"), 0) AS period_credit
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE je."entry_date" >= ${fromDate}::date
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
      GROUP BY jl."account_id"
    )
    SELECT
      a."id" AS account_id,
      a."code" AS account_code,
      a."name" AS account_name,
      ag."code" AS group_code,
      ag."name" AS group_name,
      ag."nature" AS group_nature,
      COALESCE(pa.period_debit, 0)::text AS period_debit,
      COALESCE(pa.period_credit, 0)::text AS period_credit
    FROM "accounts" a
    JOIN "account_groups" ag ON ag."id" = a."group_id"
    LEFT JOIN period_agg pa ON pa."account_id" = a."id"
    WHERE ag."nature" IN ('INCOME', 'EXPENSE')
    ORDER BY ag."sort_order" ASC, a."code" ASC
  `;

  // 2. Opening Stock & Ledger Stock Movement on 1200 Stock in Hand
  const stockAggRows = await prisma.$queryRaw`
    SELECT
      COALESCE(SUM(
        CASE
          WHEN je."entry_date" < ${fromDate}::date
            OR (je."entry_date" = ${fromDate}::date AND je."voucher_type" = 'OPENING_BALANCE')
          THEN jl."debit" - jl."credit"
          ELSE 0
        END
      ), 0)::text AS open_stock_ledger,
      COALESCE(SUM(jl."debit" - jl."credit"), 0)::text AS end_stock_ledger,
      COUNT(*) FILTER (
        WHERE je."entry_date" >= ${fromDate}::date
          AND je."entry_date" <= ${toDate}::date
          AND NOT (je."entry_date" = ${fromDate}::date AND je."voucher_type" = 'OPENING_BALANCE')
          AND je."voucher_type" <> 'CLOSING'
      )::int AS manual_stock_tx_count
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "accounts" a ON a."id" = jl."account_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE a."code" = ${SYSTEM_ACCOUNT_CODES.STOCK_IN_HAND}
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
  `;

  const stockInfo = stockAggRows[0] || {};
  const openingStock = toDecimal(stockInfo.open_stock_ledger || '0').toDecimalPlaces(2);
  const endStockLedger = toDecimal(stockInfo.end_stock_ledger || '0').toDecimalPlaces(2);
  const manualStockMovement = endStockLedger.minus(openingStock).toDecimalPlaces(2);
  const hasManualStockTx = (stockInfo.manual_stock_tx_count || 0) > 0;

  const warnings = [];
  if (hasManualStockTx) {
    warnings.push({
      code: 'MANUAL_STOCK_JOURNAL',
      message: 'Direct journal entries were posted to 1200 Stock in Hand during this period; included in COGS stock adjustment',
    });
  }

  // Closing Stock from StockValuation snapshot <= toDate (fallback to 1200 ledger balance + warning)
  const latestValuation = await getLatestStockValuationAt(prisma, toDate);
  let closingStock = endStockLedger;
  let closingStockSource = 'LEDGER_FALLBACK';
  let valuationId = null;
  let valuationAsOnDate = null;

  if (latestValuation) {
    closingStock = toDecimal(latestValuation.totalValue).toDecimalPlaces(2);
    closingStockSource = 'VALUATION';
    valuationId = latestValuation.id;
    valuationAsOnDate = formatCalendarDate(latestValuation.asOnDate);
  } else {
    warnings.push({
      code: 'STOCK_NOT_VALUED',
      message: `No finalized stock valuation found on or before ${toStr}; falling back to 1200 Stock in Hand ledger balance`,
    });
  }

  // Classify Income & Expense rows cleanly
  let grossSales = new Decimal(0);
  let salesReturns = new Decimal(0);
  let otherIncomeTotal = new Decimal(0);
  let grossPurchases = new Decimal(0);
  let purchaseReturns = new Decimal(0);
  let directExpensesTotal = new Decimal(0);
  let indirectExpensesTotal = new Decimal(0);

  const salesLines = [];
  const otherIncomeLines = [];
  const purchaseLines = [];
  const directExpenseLines = [];
  const indirectExpenseLines = [];

  for (const r of aggRows) {
    const debit = toDecimal(r.period_debit).toDecimalPlaces(2);
    const credit = toDecimal(r.period_credit).toDecimalPlaces(2);
    if (r.group_nature === 'INCOME') {
      const netCredit = credit.minus(debit).toDecimalPlaces(2);
      if (r.account_code === SYSTEM_ACCOUNT_CODES.SALES) {
        grossSales = grossSales.plus(netCredit);
        salesLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(netCredit) });
      } else if (r.account_code === SYSTEM_ACCOUNT_CODES.SALES_RETURNS) {
        const retAmt = debit.minus(credit).toDecimalPlaces(2);
        salesReturns = salesReturns.plus(retAmt);
        salesLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(retAmt.negated()) });
      } else {
        otherIncomeTotal = otherIncomeTotal.plus(netCredit);
        if (!netCredit.isZero()) {
          otherIncomeLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(netCredit) });
        }
      }
    } else if (r.group_nature === 'EXPENSE') {
      const netDebit = debit.minus(credit).toDecimalPlaces(2);
      if (r.account_code === SYSTEM_ACCOUNT_CODES.PURCHASE) {
        grossPurchases = grossPurchases.plus(netDebit);
        purchaseLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(netDebit) });
      } else if (r.account_code === SYSTEM_ACCOUNT_CODES.PURCHASE_RETURNS) {
        const retAmt = credit.minus(debit).toDecimalPlaces(2);
        purchaseReturns = purchaseReturns.plus(retAmt);
        purchaseLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(retAmt.negated()) });
      } else if (r.group_code === 'DIR_EXP') {
        directExpensesTotal = directExpensesTotal.plus(netDebit);
        if (!netDebit.isZero()) {
          directExpenseLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(netDebit) });
        }
      } else {
        indirectExpensesTotal = indirectExpensesTotal.plus(netDebit);
        if (!netDebit.isZero()) {
          indirectExpenseLines.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, amount: formatMoney(netDebit) });
        }
      }
    }
  }

  const netSales = grossSales.minus(salesReturns).toDecimalPlaces(2);
  const netPurchases = grossPurchases.minus(purchaseReturns).toDecimalPlaces(2);
  const cogs = openingStock
    .plus(netPurchases)
    .plus(directExpensesTotal)
    .plus(manualStockMovement)
    .minus(closingStock)
    .toDecimalPlaces(2);
  const grossProfit = netSales.minus(cogs).toDecimalPlaces(2);
  const netProfit = grossProfit.plus(otherIncomeTotal).minus(indirectExpensesTotal).toDecimalPlaces(2);

  return {
    period: { from: fromStr, to: toStr },
    includeClosing,
    tradingAccount: {
      sales: {
        grossSales: formatMoney(grossSales),
        lessSalesReturns: formatMoney(salesReturns),
        netSales: formatMoney(netSales),
        lines: salesLines,
      },
      costOfGoodsSold: {
        openingStock: formatMoney(openingStock),
        grossPurchases: formatMoney(grossPurchases),
        lessPurchaseReturns: formatMoney(purchaseReturns),
        netPurchases: formatMoney(netPurchases),
        purchaseLines,
        directExpenses: formatMoney(directExpensesTotal),
        directExpenseLines,
        manualStockAdjustment: formatMoney(manualStockMovement),
        lessClosingStock: formatMoney(closingStock),
        closingStockSource,
        valuationId,
        valuationAsOnDate,
        totalCogs: formatMoney(cogs),
      },
      grossProfit: formatMoney(grossProfit),
    },
    profitAndLossAccount: {
      grossProfit: formatMoney(grossProfit),
      otherIncome: {
        total: formatMoney(otherIncomeTotal),
        lines: otherIncomeLines,
      },
      indirectExpenses: {
        total: formatMoney(indirectExpensesTotal),
        lines: indirectExpenseLines,
      },
      netProfit: formatMoney(netProfit),
    },
    summary: {
      netSales: formatMoney(netSales),
      cogs: formatMoney(cogs),
      grossProfit: formatMoney(grossProfit),
      otherIncome: formatMoney(otherIncomeTotal),
      indirectExpenses: formatMoney(indirectExpensesTotal),
      netProfit: formatMoney(netProfit),
      openingStock: formatMoney(openingStock),
      closingStock: formatMoney(closingStock),
    },
    warnings,
  };
}

async function getProfitAndLoss(query = {}) {
  const { fromDate, toDate, fromStr, toStr } = await resolveDefaultFiscalRange(query);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);

  const primary = await computeProfitAndLossPeriod({
    fromDate,
    toDate,
    fromStr,
    toStr,
    includeClosing,
  });

  let comparative = null;
  if (query.compareFrom && query.compareTo) {
    const cmp = normalizeReportDateRange({ from: query.compareFrom, to: query.compareTo });
    comparative = await computeProfitAndLossPeriod({
      fromDate: cmp.fromDate,
      toDate: cmp.toDate,
      fromStr: cmp.fromStr,
      toStr: cmp.toStr,
      includeClosing,
    });
  }

  return {
    ...primary,
    comparative,
  };
}

async function getProfitAndLossLineDrilldown(query = {}) {
  const { accountId, from, to, includeClosing = false, page = 1, pageSize = 50 } = query;
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    include: { group: true },
  });
  if (!account) {
    throw new AppError('NOT_FOUND', 'Account not found');
  }
  const { fromStr, toStr } = await resolveDefaultFiscalRange({ from, to });
  return getAccountStatement(accountId, {
    from: fromStr,
    to: toStr,
    includeClosing,
    page,
    pageSize,
  });
}

/**
 * Core Balance Sheet snapshot as of `asOnDate`, strictly obeying:
 *   Assets == Liabilities + Equity + Net Profit  (difference === "0.00")
 * Handles per-party advances classification (`books.showAdvancesSeparately`) and Stock Valuation.
 */
async function computeBalanceSheetSnapshot({ targetDate, asOnStr, includeClosing = false }) {
  const closingSql = closingVisibilitySql(targetDate, includeClosing);

  const [booksSettingRow, fy] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: 'books' } }),
    prisma.financialYear.findFirst({
      where: { startDate: { lte: targetDate }, endDate: { gte: targetDate } },
    }),
  ]);
  const booksSettings = { ...DEFAULT_SETTINGS.books, ...(booksSettingRow?.value || {}) };
  const showAdvancesSeparately = booksSettings.showAdvancesSeparately !== false;

  // 1. Account balances (all Asset/Liability/Equity up to asOnDate)
  const accountRows = await prisma.$queryRaw`
    WITH agg AS (
      SELECT
        jl."account_id",
        COALESCE(SUM(jl."debit"), 0) AS total_debit,
        COALESCE(SUM(jl."credit"), 0) AS total_credit
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE je."entry_date" <= ${targetDate}::date
        ${closingSql}
      GROUP BY jl."account_id"
    )
    SELECT
      a."id" AS account_id,
      a."code" AS account_code,
      a."name" AS account_name,
      a."normal_side",
      a."control_type",
      a."company_bank_account_id",
      ag."code" AS group_code,
      ag."name" AS group_name,
      ag."nature" AS group_nature,
      COALESCE(agg.total_debit, 0)::text AS total_debit,
      COALESCE(agg.total_credit, 0)::text AS total_credit
    FROM "accounts" a
    JOIN "account_groups" ag ON ag."id" = a."group_id"
    LEFT JOIN agg ON agg."account_id" = a."id"
    WHERE ag."nature" IN ('ASSET', 'LIABILITY', 'EQUITY')
    ORDER BY ag."sort_order" ASC, a."code" ASC
  `;

  // 2. Per-party control balances on 1100 (DEBTORS) and 2001 (CREDITORS)
  const partyRows = await prisma.$queryRaw`
    SELECT
      a."control_type",
      jl."party_id",
      p."code" AS party_code,
      p."name" AS party_name,
      COALESCE(SUM(jl."debit"), 0)::text AS total_debit,
      COALESCE(SUM(jl."credit"), 0)::text AS total_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "accounts" a ON a."id" = jl."account_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    LEFT JOIN "parties" p ON p."id" = jl."party_id"
    WHERE a."control_type" IN ('DEBTORS', 'CREDITORS')
      AND je."entry_date" <= ${targetDate}::date
      ${closingSql}
    GROUP BY a."control_type", jl."party_id", p."code", p."name"
  `;

  let debtorsPositive = new Decimal(0);
  let debtorsNegativeAdvance = new Decimal(0); // customer credit balances
  let creditorsPositive = new Decimal(0);
  let creditorsNegativeAdvance = new Decimal(0); // vendor debit balances

  for (const pr of partyRows) {
    const dr = toDecimal(pr.total_debit);
    const cr = toDecimal(pr.total_credit);
    if (pr.control_type === 'DEBTORS') {
      const signed = dr.minus(cr).toDecimalPlaces(2);
      if (signed.gte(0)) debtorsPositive = debtorsPositive.plus(signed);
      else debtorsNegativeAdvance = debtorsNegativeAdvance.plus(signed.abs());
    } else if (pr.control_type === 'CREDITORS') {
      const signed = cr.minus(dr).toDecimalPlaces(2);
      if (signed.gte(0)) creditorsPositive = creditorsPositive.plus(signed);
      else creditorsNegativeAdvance = creditorsNegativeAdvance.plus(signed.abs());
    }
  }

  // Extract explicit special ledger balances (1150, 2050, 1200)
  let ledger1150 = new Decimal(0);
  let ledger2050 = new Decimal(0);
  let ledger1200 = new Decimal(0);

  const cashBankItems = [];
  const negativeCashBankItems = [];
  const otherAssetItems = [];
  const otherLiabilityItems = [];
  const equityItems = [];

  for (const r of accountRows) {
    const dr = toDecimal(r.total_debit);
    const cr = toDecimal(r.total_credit);
    if (r.account_code === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS || r.account_code === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS) {
      continue;
    }
    if (r.account_code === SYSTEM_ACCOUNT_CODES.ADVANCES_TO_VENDORS) {
      ledger1150 = dr.minus(cr).toDecimalPlaces(2);
      continue;
    }
    if (r.account_code === SYSTEM_ACCOUNT_CODES.ADVANCES_FROM_CUSTOMERS) {
      ledger2050 = cr.minus(dr).toDecimalPlaces(2);
      continue;
    }
    if (r.account_code === SYSTEM_ACCOUNT_CODES.STOCK_IN_HAND) {
      ledger1200 = dr.minus(cr).toDecimalPlaces(2);
      continue;
    }

    if (r.group_nature === 'ASSET') {
      const bal = dr.minus(cr).toDecimalPlaces(2);
      const isCashOrBank =
        r.account_code === SYSTEM_ACCOUNT_CODES.CASH_IN_HAND ||
        r.group_code === BANK_GROUP_CODE ||
        r.company_bank_account_id;
      if (isCashOrBank) {
        if (bal.gt(0)) {
          cashBankItems.push({
            accountId: r.account_id,
            code: r.account_code,
            name: r.account_name,
            balance: formatMoney(bal),
            isCash: r.account_code === SYSTEM_ACCOUNT_CODES.CASH_IN_HAND,
          });
        } else if (bal.lt(0)) {
          const isCash = r.account_code === SYSTEM_ACCOUNT_CODES.CASH_IN_HAND;
          const shortName = String(r.account_name || '').replace(/\s*-\s*/g, ' ').replace(/\bBank\s+/i, '');
          negativeCashBankItems.push({
            accountId: r.account_id,
            code: r.account_code,
            name: isCash
              ? 'Cash in Hand (negative - check entries)'
              : `${shortName} (negative balance / overdraft)`,
            balance: formatMoney(bal.abs()),
            isCash,
          });
        }
      } else if (!bal.isZero()) {
        otherAssetItems.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, balance: formatMoney(bal) });
      }
    } else if (r.group_nature === 'LIABILITY') {
      const bal = cr.minus(dr).toDecimalPlaces(2);
      if (!bal.isZero()) {
        otherLiabilityItems.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, balance: formatMoney(bal) });
      }
    } else if (r.group_nature === 'EQUITY') {
      const bal = cr.minus(dr).toDecimalPlaces(2);
      if (!bal.isZero() || r.account_code === SYSTEM_ACCOUNT_CODES.CAPITAL || r.account_code === SYSTEM_ACCOUNT_CODES.RETAINED_EARNINGS) {
        equityItems.push({ accountId: r.account_id, code: r.account_code, name: r.account_name, balance: formatMoney(bal) });
      }
    }
  }

  // Closing Stock from Valuation (or 1200 fallback)
  const latestValuation = await getLatestStockValuationAt(prisma, targetDate);
  const warnings = [];
  if (negativeCashBankItems.some((i) => i.isCash)) {
    warnings.push({
      code: 'NEGATIVE_CASH_ALERT',
      severity: 'error',
      message: 'Cash in Hand is negative — check missing cash receipts or wrong payment entries immediately.',
    });
  }
  if (negativeCashBankItems.some((i) => !i.isCash)) {
    warnings.push({
      code: 'NEGATIVE_BANK_ALERT',
      severity: 'error',
      message: 'One or more bank accounts have a negative balance / overdraft.',
    });
  }
  let closingStock = ledger1200;
  let closingStockSource = 'LEDGER_FALLBACK';
  if (latestValuation) {
    closingStock = toDecimal(latestValuation.totalValue).toDecimalPlaces(2);
    closingStockSource = 'VALUATION';
  } else {
    warnings.push({
      code: 'STOCK_NOT_VALUED',
      severity: 'warning',
      message: `Provisional - closing stock not updated (no finalized stock valuation on or before ${asOnStr}; using 1200 Stock in Hand ledger balance)`,
    });
  }

  // Compute P&L for the FY covering targetDate + any unclosed prior-year income/expense surplus
  const fyStartDate = fy ? fy.startDate : new Date('1900-01-01T00:00:00.000Z');
  const fyStartStr = formatCalendarDate(fyStartDate);
  const currentPl = await computeProfitAndLossPeriod({
    fromDate: fyStartDate,
    toDate: targetDate,
    fromStr: fyStartStr,
    toStr: asOnStr,
    includeClosing,
  });
  const currentPeriodProfit = toDecimal(currentPl.summary.netProfit);

  const priorPlRows = await prisma.$queryRaw`
    SELECT
      COALESCE(SUM(CASE WHEN ag."nature" = 'INCOME' THEN jl."credit" - jl."debit" ELSE 0 END), 0)::text AS prior_income,
      COALESCE(SUM(CASE WHEN ag."nature" = 'EXPENSE' THEN jl."debit" - jl."credit" ELSE 0 END), 0)::text AS prior_expense
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "accounts" a ON a."id" = jl."account_id"
    JOIN "account_groups" ag ON ag."id" = a."group_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE ag."nature" IN ('INCOME', 'EXPENSE')
      AND je."entry_date" < ${fyStartDate}::date
      ${closingSql}
  `;
  const priorYearsSurplus = toDecimal(priorPlRows[0]?.prior_income || '0')
    .minus(toDecimal(priorPlRows[0]?.prior_expense || '0'))
    .toDecimalPlaces(2);

  // Assemble Asset side
  const tradeReceivables = showAdvancesSeparately
    ? debtorsPositive
    : debtorsPositive.minus(debtorsNegativeAdvance).toDecimalPlaces(2);
  const advancesToVendors = showAdvancesSeparately
    ? ledger1150.plus(creditorsNegativeAdvance).toDecimalPlaces(2)
    : ledger1150;

  // Assemble Liability side
  const tradePayables = showAdvancesSeparately
    ? creditorsPositive
    : creditorsPositive.minus(creditorsNegativeAdvance).toDecimalPlaces(2);
  const advancesFromCustomers = showAdvancesSeparately
    ? ledger2050.plus(debtorsNegativeAdvance).toDecimalPlaces(2)
    : ledger2050;

  const cashBankTotal = cashBankItems.reduce((acc, i) => acc.plus(i.balance), new Decimal(0));
  const negativeCashBankTotal = negativeCashBankItems.reduce((acc, i) => acc.plus(i.balance), new Decimal(0));
  const otherAssetTotal = otherAssetItems.reduce((acc, i) => acc.plus(i.balance), new Decimal(0));
  const totalAssets = cashBankTotal
    .plus(tradeReceivables)
    .plus(advancesToVendors)
    .plus(closingStock)
    .plus(otherAssetTotal)
    .toDecimalPlaces(2);

  const otherLiabTotal = otherLiabilityItems.reduce((acc, i) => acc.plus(i.balance), new Decimal(0));
  const totalLiabilities = tradePayables
    .plus(advancesFromCustomers)
    .plus(otherLiabTotal)
    .plus(negativeCashBankTotal)
    .toDecimalPlaces(2);

  const baseEquityTotal = equityItems.reduce((acc, i) => acc.plus(i.balance), new Decimal(0));
  const totalEquity = baseEquityTotal.plus(priorYearsSurplus).plus(currentPeriodProfit).toDecimalPlaces(2);

  const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity).toDecimalPlaces(2);
  const difference = totalAssets.minus(totalLiabilitiesAndEquity).toDecimalPlaces(2);

  return {
    asOnDate: asOnStr,
    financialYear: fy ? fy.label : null,
    includeClosing,
    showAdvancesSeparately,
    assets: {
      cashAndBank: {
        total: formatMoney(cashBankTotal),
        accounts: cashBankItems,
      },
      tradeReceivables: formatMoney(tradeReceivables),
      advancesToVendors: formatMoney(advancesToVendors),
      closingStock: {
        amount: formatMoney(closingStock),
        source: closingStockSource,
        valuationId: latestValuation?.id || null,
        valuationAsOnDate: latestValuation ? formatCalendarDate(latestValuation.asOnDate) : null,
      },
      otherCurrentAssets: {
        total: formatMoney(otherAssetTotal),
        accounts: otherAssetItems,
      },
      totalAssets: formatMoney(totalAssets),
    },
    liabilities: {
      tradePayables: formatMoney(tradePayables),
      advancesFromCustomers: formatMoney(advancesFromCustomers),
      negativeCashAndBank: {
        total: formatMoney(negativeCashBankTotal),
        accounts: negativeCashBankItems,
      },
      otherCurrentLiabilities: {
        total: formatMoney(otherLiabTotal),
        accounts: otherLiabilityItems,
      },
      totalLiabilities: formatMoney(totalLiabilities),
    },
    equity: {
      accounts: equityItems,
      priorYearsSurplus: formatMoney(priorYearsSurplus),
      currentPeriodProfit: formatMoney(currentPeriodProfit),
      totalEquity: formatMoney(totalEquity),
    },
    totalLiabilitiesAndEquity: formatMoney(totalLiabilitiesAndEquity),
    difference: formatMoney(difference.abs()),
    isBalanced: difference.isZero(),
    warnings,
  };
}

async function getBalanceSheet(query = {}) {
  const targetStr = query.asOn ? String(query.asOn).trim() : getTodayIstDateString();
  const targetDate = parseCalendarDate(targetStr);
  if (!targetDate) {
    throw new AppError('VALIDATION_ERROR', 'asOn must be a valid YYYY-MM-DD date', [
      { field: 'asOn', message: 'Valid YYYY-MM-DD required' },
    ]);
  }
  const asOnStr = formatCalendarDate(targetDate);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);

  const primary = await computeBalanceSheetSnapshot({
    targetDate,
    asOnStr,
    includeClosing,
  });

  let comparative = null;
  if (query.compareAsOn) {
    const cmpDate = parseCalendarDate(query.compareAsOn);
    if (!cmpDate) {
      throw new AppError('VALIDATION_ERROR', 'compareAsOn must be a valid YYYY-MM-DD date', [
        { field: 'compareAsOn', message: 'Valid YYYY-MM-DD required' },
      ]);
    }
    comparative = await computeBalanceSheetSnapshot({
      targetDate: cmpDate,
      asOnStr: formatCalendarDate(cmpDate),
      includeClosing,
    });
  }

  return {
    ...primary,
    comparative,
  };
}

module.exports = {
  computeProfitAndLossPeriod,
  getProfitAndLoss,
  getProfitAndLossLineDrilldown,
  computeBalanceSheetSnapshot,
  getBalanceSheet,
};
