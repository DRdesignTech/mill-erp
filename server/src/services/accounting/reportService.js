const { Prisma } = require('@prisma/client');
const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { formatMoney, formatSignedBalance, toDecimal, Decimal } = require('../../utils/money');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { resolveAccountByCode } = require('./accountResolver');
const { closingVisibilitySql, parseBooleanFlag } = require('./closingVisibility');

function normalizeReportDateRange({ from, to }) {
  const fromDate = parseCalendarDate(from);
  const toDate = parseCalendarDate(to);
  if (!fromDate || !toDate) {
    throw new AppError('VALIDATION_ERROR', 'Both "from" and "to" query parameters must be valid YYYY-MM-DD dates', [
      { field: 'from', message: 'Valid YYYY-MM-DD required' },
      { field: 'to', message: 'Valid YYYY-MM-DD required' },
    ]);
  }
  const fromStr = formatCalendarDate(fromDate);
  const toStr = formatCalendarDate(toDate);
  if (fromStr > toStr) {
    throw new AppError('VALIDATION_ERROR', '"from" date cannot be after "to" date', [
      { field: 'from', message: 'Must be <= to' },
    ]);
  }
  return { fromDate, toDate, fromStr, toStr };
}

/**
 * Account Ledger / Party Statement computed via PostgreSQL aggregates and window functions.
 */
async function getAccountLedgerReport({ accountId, accountIds = null, from, to, partyId = null, includeClosing = false, page = 1, pageSize = 50 }) {
  const parsedAccountIds = typeof accountIds === 'string' && accountIds.trim()
    ? accountIds
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    : Array.isArray(accountIds)
      ? accountIds.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      : [];
  const hasMultiAccounts = parsedAccountIds.length > 0;
  const isAllAccounts = !hasMultiAccounts && (!accountId || accountId === 'ALL');
  let account = null;
  if (hasMultiAccounts) {
    account = {
      id: 'MULTI',
      code: 'GROUP',
      name: 'Selected Ledger Accounts',
      normalSide: 'DEBIT',
      controlType: 'NONE',
      group: null,
    };
  } else if (isAllAccounts) {
    account = {
      id: 'ALL',
      code: 'ALL',
      name: 'All Ledger Accounts',
      normalSide: 'DEBIT',
      controlType: 'NONE',
      group: null,
    };
  } else {
    account = await prisma.account.findUnique({
      where: { id: accountId },
      include: { group: { select: { id: true, code: true, name: true, nature: true } } },
    });
    if (!account) {
      throw new AppError('NOT_FOUND', 'Account not found');
    }
  }

  let party = null;
  if (partyId) {
    party = await prisma.party.findUnique({
      where: { id: partyId },
      select: { id: true, code: true, name: true, type: true },
    });
    if (!party) {
      throw new AppError('NOT_FOUND', 'Party not found');
    }
  }

  const { fromDate, toDate, fromStr, toStr } = normalizeReportDateRange({ from, to });
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const sizeNum = Math.min(200, Math.max(1, Number.parseInt(pageSize, 10) || 50));
  const offset = (pageNum - 1) * sizeNum;

  const accountFilterSql = hasMultiAccounts
    ? Prisma.sql`jl."account_id" IN (${Prisma.join(parsedAccountIds.map((id) => Prisma.sql`${id}::uuid`))})`
    : isAllAccounts
      ? Prisma.sql`TRUE`
      : Prisma.sql`jl."account_id" = ${accountId}::uuid`;
  const partyFilterSql = partyId
    ? Prisma.sql`AND jl."party_id" = ${partyId}::uuid`
    : Prisma.empty;
  const closingFilterSql = closingVisibilitySql(toDate, includeClosing);

  const defaultZeroSide = account.normalSide === 'CREDIT' ? 'CR' : 'DR';

  // 1. Opening balance BEFORE `from`
  const openingRows = await prisma.$queryRaw`
    SELECT
      COALESCE(SUM(jl."debit"), 0)::text AS open_debit,
      COALESCE(SUM(jl."credit"), 0)::text AS open_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE ${accountFilterSql}
      ${partyFilterSql}
      AND je."entry_date" < ${fromDate}::date
      ${closingFilterSql}
  `;
  const openDr = toDecimal(openingRows[0]?.open_debit || '0');
  const openCr = toDecimal(openingRows[0]?.open_credit || '0');
  const openingSigned = openDr.minus(openCr).toDecimalPlaces(2);

  // 2. Period totals over the ENTIRE [from, to] range
  const periodRows = await prisma.$queryRaw`
    SELECT
      COUNT(*)::int AS total_count,
      COALESCE(SUM(jl."debit"), 0)::text AS period_debit,
      COALESCE(SUM(jl."credit"), 0)::text AS period_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE ${accountFilterSql}
      ${partyFilterSql}
      AND je."entry_date" >= ${fromDate}::date
      AND je."entry_date" <= ${toDate}::date
      ${closingFilterSql}
  `;
  const totalCount = periodRows[0]?.total_count || 0;
  const periodDebit = toDecimal(periodRows[0]?.period_debit || '0');
  const periodCredit = toDecimal(periodRows[0]?.period_credit || '0');
  const closingSigned = openingSigned.plus(periodDebit).minus(periodCredit).toDecimalPlaces(2);

  // 3. Paged rows with cumulative running balance computed strictly in SQL window function
  const lineRows = await prisma.$queryRaw`
    WITH ordered AS (
      SELECT
        jl."id" AS line_id,
        jl."entry_id",
        jl."line_no",
        jl."debit",
        jl."credit",
        jl."narration" AS line_narration,
        jl."account_id",
        acc."code" AS account_code,
        acc."name" AS account_name,
        jl."party_id",
        p."code" AS party_code,
        p."name" AS party_name,
        je."entry_number",
        je."entry_date",
        je."voucher_type",
        je."source_type",
        je."source_id",
        je."source_number",
        je."narration" AS entry_narration,
        je."reverses_entry_id",
        rev_origin."entry_number" AS reverses_entry_number,
        rev_by."id" AS reversed_by_entry_id,
        rev_by."entry_number" AS reversed_by_entry_number,
        (${formatMoney(openingSigned)}::numeric(14,2) + SUM(jl."debit" - jl."credit") OVER (
          ORDER BY je."entry_date" ASC, je."entry_number" ASC, jl."line_no" ASC, jl."id" ASC
        )) AS running_signed
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      JOIN "accounts" acc ON acc."id" = jl."account_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      LEFT JOIN "parties" p ON p."id" = jl."party_id"
      LEFT JOIN "journal_entries" rev_origin ON rev_origin."id" = je."reverses_entry_id"
      LEFT JOIN "journal_entries" rev_by ON rev_by."reverses_entry_id" = je."id"
      WHERE ${accountFilterSql}
        ${partyFilterSql}
        AND je."entry_date" >= ${fromDate}::date
        AND je."entry_date" <= ${toDate}::date
        ${closingFilterSql}
    )
    SELECT
      line_id,
      entry_id,
      line_no,
      debit::text,
      credit::text,
      line_narration,
      account_id,
      account_code,
      account_name,
      party_id,
      party_code,
      party_name,
      entry_number,
      entry_date,
      voucher_type,
      source_type,
      source_id,
      source_number,
      entry_narration,
      reverses_entry_id,
      reverses_entry_number,
      reversed_by_entry_id,
      reversed_by_entry_number,
      running_signed::text
    FROM ordered
    ORDER BY entry_date ASC, entry_number ASC, line_no ASC, line_id ASC
    LIMIT ${sizeNum} OFFSET ${offset}
  `;

  const lines = lineRows.map((r) => ({
    lineId: r.line_id,
    entryId: r.entry_id,
    entryNumber: r.entry_number,
    entryDate: formatCalendarDate(r.entry_date),
    voucherType: r.voucher_type,
    sourceType: r.source_type,
    sourceId: r.source_id,
    sourceNumber: r.source_number,
    narration: r.line_narration || r.entry_narration,
    entryNarration: r.entry_narration,
    accountId: r.account_id,
    accountCode: r.account_code,
    accountName: r.account_name,
    partyId: r.party_id,
    partyCode: r.party_code,
    partyName: r.party_name,
    debit: formatMoney(r.debit),
    credit: formatMoney(r.credit),
    runningBalance: formatSignedBalance(r.running_signed, defaultZeroSide),
    isReversal: Boolean(r.reverses_entry_id),
    reversesEntryId: r.reverses_entry_id,
    reversesEntryNumber: r.reverses_entry_number,
    isReversed: Boolean(r.reversed_by_entry_id),
    reversedByEntryId: r.reversed_by_entry_id,
    reversedByEntryNumber: r.reversed_by_entry_number,
  }));

  return {
    report: {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        normalSide: account.normalSide,
        controlType: account.controlType,
        group: account.group,
      },
      party,
      from: fromStr,
      to: toStr,
      openingBalance: formatSignedBalance(openingSigned, defaultZeroSide),
      periodTotals: {
        debit: formatMoney(periodDebit),
        credit: formatMoney(periodCredit),
      },
      closingBalance: formatSignedBalance(closingSigned, defaultZeroSide),
      lines,
    },
    meta: {
      page: pageNum,
      pageSize: sizeNum,
      total: totalCount,
    },
  };
}

/**
 * Party Statement computed on the party's control account (1100 Sundry Debtors / 2001 Sundry Creditors).
 */
async function getPartyStatementReport({ partyId, from, to, includeClosing = false, page = 1, pageSize = 50 }) {
  const party = await prisma.party.findUnique({
    where: { id: partyId },
    select: { id: true, code: true, name: true, type: true },
  });
  if (!party) {
    throw new AppError('NOT_FOUND', 'Party not found');
  }

  const controlCode =
    party.type === 'CUSTOMER'
      ? SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS
      : SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS;

  const controlAcc = await resolveAccountByCode(null, controlCode);
  return getAccountLedgerReport({
    accountId: controlAcc.id,
    from,
    to,
    partyId: party.id,
    includeClosing,
    page,
    pageSize,
  });
}

/**
 * Trial Balance grouped by account group, computed from SQL aggregates over journal_lines.
 */
async function getTrialBalanceReport({ asOn = null, from = null, to = null, includeClosing = false, hideZero = false } = {}) {
  let fromDate = null;
  let toDate = null;
  let fromStr = null;
  let toStr = null;

  if (from && to) {
    const range = normalizeReportDateRange({ from, to });
    fromDate = range.fromDate;
    toDate = range.toDate;
    fromStr = range.fromStr;
    toStr = range.toStr;
  } else {
    const targetStr = asOn ? String(asOn).trim() : getTodayIstDateString();
    const targetDate = parseCalendarDate(targetStr);
    if (!targetDate) {
      throw new AppError('VALIDATION_ERROR', 'asOn must be a valid YYYY-MM-DD date', [
        { field: 'asOn', message: 'Valid YYYY-MM-DD required' },
      ]);
    }
    toDate = targetDate;
    toStr = formatCalendarDate(targetDate);

    // Find FY covering asOn so opening = prior years, period = FY start..asOn
    const fy = await prisma.financialYear.findFirst({
      where: {
        startDate: { lte: targetDate },
        endDate: { gte: targetDate },
      },
    });
    if (fy) {
      fromDate = fy.startDate;
      fromStr = formatCalendarDate(fy.startDate);
    } else {
      fromDate = new Date('1900-01-01T00:00:00.000Z');
      fromStr = '1900-01-01';
    }
  }

  const includeClosingFlag = parseBooleanFlag(includeClosing, false);
  const hideZeroFlag = parseBooleanFlag(hideZero, false);
  const closingFilterSql = closingVisibilitySql(toDate, includeClosingFlag);

  const rawRows = await prisma.$queryRaw`
    WITH acct_agg AS (
      SELECT
        jl."account_id",
        COALESCE(SUM(CASE WHEN je."entry_date" < ${fromDate}::date THEN jl."debit" ELSE 0 END), 0) AS open_debit,
        COALESCE(SUM(CASE WHEN je."entry_date" < ${fromDate}::date THEN jl."credit" ELSE 0 END), 0) AS open_credit,
        COALESCE(SUM(CASE WHEN je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date THEN jl."debit" ELSE 0 END), 0) AS period_debit,
        COALESCE(SUM(CASE WHEN je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date THEN jl."credit" ELSE 0 END), 0) AS period_credit
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE je."entry_date" <= ${toDate}::date
        ${closingFilterSql}
      GROUP BY jl."account_id"
    )
    SELECT
      ag."id" AS group_id,
      ag."code" AS group_code,
      ag."name" AS group_name,
      ag."nature" AS group_nature,
      ag."sort_order" AS group_sort_order,
      a."id" AS account_id,
      a."code" AS account_code,
      a."name" AS account_name,
      a."normal_side",
      a."control_type",
      a."is_active",
      COALESCE(agg.open_debit, 0)::text AS open_debit,
      COALESCE(agg.open_credit, 0)::text AS open_credit,
      COALESCE(agg.period_debit, 0)::text AS period_debit,
      COALESCE(agg.period_credit, 0)::text AS period_credit
    FROM "accounts" a
    JOIN "account_groups" ag ON ag."id" = a."group_id"
    LEFT JOIN acct_agg agg ON agg."account_id" = a."id"
    ORDER BY ag."sort_order" ASC, ag."code" ASC, a."code" ASC
  `;

  const groupMap = new Map();
  const warnings = [];
  let grandOpeningDr = new Decimal(0);
  let grandOpeningCr = new Decimal(0);
  let grandPeriodDr = new Decimal(0);
  let grandPeriodCr = new Decimal(0);
  let grandClosingDr = new Decimal(0);
  let grandClosingCr = new Decimal(0);

  for (const r of rawRows) {
    const defaultSide = r.normal_side === 'CREDIT' ? 'CR' : 'DR';
    const openSigned = toDecimal(r.open_debit).minus(toDecimal(r.open_credit)).toDecimalPlaces(2);
    const pDebit = toDecimal(r.period_debit).toDecimalPlaces(2);
    const pCredit = toDecimal(r.period_credit).toDecimalPlaces(2);
    const closeSigned = openSigned.plus(pDebit).minus(pCredit).toDecimalPlaces(2);

    if (
      r.account_code === SYSTEM_ACCOUNT_CODES.OPENING_BALANCE_ADJUSTMENT &&
      !closeSigned.isZero()
    ) {
      warnings.push({
        code: 'OPENING_BALANCE_UNADJUSTED',
        message: `Account ${r.account_code} (${r.account_name}) has an unadjusted balance of ${formatMoney(closeSigned.abs())} ${closeSigned.gt(0) ? 'DR' : 'CR'}`,
        accountId: r.account_id,
        accountCode: r.account_code,
        amount: formatMoney(closeSigned.abs()),
        side: closeSigned.gt(0) ? 'DR' : 'CR',
      });
    }

    if (
      hideZeroFlag &&
      openSigned.isZero() &&
      pDebit.isZero() &&
      pCredit.isZero() &&
      closeSigned.isZero()
    ) {
      continue;
    }

    const openPair = formatSignedBalance(openSigned, defaultSide);
    const closePair = formatSignedBalance(closeSigned, defaultSide);

    const closeDrAmt = closeSigned.gt(0) ? closeSigned : new Decimal(0);
    const closeCrAmt = closeSigned.lt(0) ? closeSigned.abs() : new Decimal(0);
    const openDrAmt = openSigned.gt(0) ? openSigned : new Decimal(0);
    const openCrAmt = openSigned.lt(0) ? openSigned.abs() : new Decimal(0);

    grandOpeningDr = grandOpeningDr.plus(openDrAmt);
    grandOpeningCr = grandOpeningCr.plus(openCrAmt);
    grandPeriodDr = grandPeriodDr.plus(pDebit);
    grandPeriodCr = grandPeriodCr.plus(pCredit);
    grandClosingDr = grandClosingDr.plus(closeDrAmt);
    grandClosingCr = grandClosingCr.plus(closeCrAmt);

    if (!groupMap.has(r.group_id)) {
      groupMap.set(r.group_id, {
        groupId: r.group_id,
        groupCode: r.group_code,
        groupName: r.group_name,
        nature: r.group_nature,
        sortOrder: r.group_sort_order,
        accounts: [],
        _openDr: new Decimal(0),
        _openCr: new Decimal(0),
        _periodDr: new Decimal(0),
        _periodCr: new Decimal(0),
        _closeDr: new Decimal(0),
        _closeCr: new Decimal(0),
      });
    }

    const grp = groupMap.get(r.group_id);
    grp._openDr = grp._openDr.plus(openDrAmt);
    grp._openCr = grp._openCr.plus(openCrAmt);
    grp._periodDr = grp._periodDr.plus(pDebit);
    grp._periodCr = grp._periodCr.plus(pCredit);
    grp._closeDr = grp._closeDr.plus(closeDrAmt);
    grp._closeCr = grp._closeCr.plus(closeCrAmt);

    grp.accounts.push({
      accountId: r.account_id,
      code: r.account_code,
      name: r.account_name,
      normalSide: r.normal_side,
      controlType: r.control_type,
      isActive: r.is_active,
      openingBalance: openPair,
      periodDebit: formatMoney(pDebit),
      periodCredit: formatMoney(pCredit),
      closingBalance: closePair,
      closingDebit: formatMoney(closeDrAmt),
      closingCredit: formatMoney(closeCrAmt),
    });
  }

  const groups = Array.from(groupMap.values()).map((g) => ({
    groupId: g.groupId,
    groupCode: g.groupCode,
    groupName: g.groupName,
    nature: g.nature,
    totals: {
      openingDebit: formatMoney(g._openDr),
      openingCredit: formatMoney(g._openCr),
      periodDebit: formatMoney(g._periodDr),
      periodCredit: formatMoney(g._periodCr),
      closingDebit: formatMoney(g._closeDr),
      closingCredit: formatMoney(g._closeCr),
    },
    accounts: g.accounts,
  }));

  const difference = grandClosingDr.minus(grandClosingCr).toDecimalPlaces(2);

  return {
    asOn: toStr,
    from: fromStr,
    to: toStr,
    includeClosing: includeClosingFlag,
    hideZero: hideZeroFlag,
    groups,
    totals: {
      openingDebit: formatMoney(grandOpeningDr),
      openingCredit: formatMoney(grandOpeningCr),
      periodDebit: formatMoney(grandPeriodDr),
      periodCredit: formatMoney(grandPeriodCr),
      closingDebit: formatMoney(grandClosingDr),
      closingCredit: formatMoney(grandClosingCr),
    },
    difference: formatMoney(difference.abs()),
    isBalanced: difference.isZero(),
    warnings,
  };
}

module.exports = {
  normalizeReportDateRange,
  getAccountLedgerReport,
  getPartyStatementReport,
  getTrialBalanceReport,
};
