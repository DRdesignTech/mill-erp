const { Prisma } = require('@prisma/client');
const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney, formatSignedBalance } = require('../../utils/money');
const { SYSTEM_ACCOUNT_CODES, BANK_GROUP_CODE } = require('../../utils/defaultChartOfAccounts');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const { normalizeReportDateRange } = require('../accounting/reportService');
const { closingVisibilitySql, parseBooleanFlag } = require('../accounting/closingVisibility');

function resolveOptionalDateRange({ from, to }) {
  const today = getTodayIstDateString();
  const f = from ? String(from).trim() : today;
  const t = to ? String(to).trim() : today;
  return normalizeReportDateRange({ from: f, to: t });
}

function normalizePaging(page = 1, pageSize = 50, max = 200) {
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
  const sizeNum = Math.min(max, Math.max(1, Number.parseInt(pageSize, 10) || 50));
  return { page: pageNum, pageSize: sizeNum, offset: (pageNum - 1) * sizeNum };
}

function maskBankInfo(cba) {
  if (!cba) return null;
  return {
    id: cba.id,
    label: cba.label,
    bankName: cba.bankName,
    branch: cba.branch || null,
    accountNumberMasked: `****${cba.accountLast4}`,
    accountLast4: cba.accountLast4,
    ifsc: cba.ifsc,
    accountType: cba.accountType,
    isActive: cba.isActive,
  };
}

function buildVoucherTypeList(voucherType) {
  if (!voucherType) return null;
  const parts = String(voucherType)
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return parts.length > 0 ? parts : null;
}

/**
 * Day Book: every posted journal entry in [from, to], with full-range totals & paged entries.
 */
async function getDayBook(query = {}) {
  const { fromDate, toDate, fromStr, toStr } = resolveOptionalDateRange(query);
  const { page, pageSize, offset } = normalizePaging(query.page, query.pageSize);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);
  const voucherTypes = buildVoucherTypeList(query.voucherType);
  const qText = typeof query.q === 'string' && query.q.trim() ? `%${query.q.trim()}%` : null;

  const closingSql = closingVisibilitySql(toDate, includeClosing);
  const voucherTypeSql = voucherTypes
    ? Prisma.sql`AND je."voucher_type" = ANY(${voucherTypes}::text[])`
    : Prisma.empty;
  const accountSql = query.accountId
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM "journal_lines" jlf WHERE jlf."entry_id" = je."id" AND jlf."account_id" = ${query.accountId}::uuid)`
    : Prisma.empty;
  const partySql = query.partyId
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM "journal_lines" jlf WHERE jlf."entry_id" = je."id" AND jlf."party_id" = ${query.partyId}::uuid)`
    : Prisma.empty;
  const searchSql = qText
    ? Prisma.sql`AND (
        je."entry_number" ILIKE ${qText}
        OR COALESCE(je."source_number", '') ILIKE ${qText}
        OR je."narration" ILIKE ${qText}
      )`
    : Prisma.empty;

  const totalRows = await prisma.$queryRaw`
    SELECT
      COUNT(*)::int AS total_count,
      COALESCE(SUM(je."total_amount"), 0)::text AS total_amount
    FROM "journal_entries" je
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE je."entry_date" >= ${fromDate}::date
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
      ${voucherTypeSql}
      ${accountSql}
      ${partySql}
      ${searchSql}
  `;

  const totalCount = totalRows[0]?.total_count || 0;
  const grandTotalAmount = formatMoney(totalRows[0]?.total_amount || '0');

  const pagedIds = await prisma.$queryRaw`
    SELECT je."id"
    FROM "journal_entries" je
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE je."entry_date" >= ${fromDate}::date
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
      ${voucherTypeSql}
      ${accountSql}
      ${partySql}
      ${searchSql}
    ORDER BY je."entry_date" ASC, je."entry_number" ASC, je."id" ASC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  const ids = pagedIds.map((r) => r.id);
  let entries = [];
  if (ids.length > 0) {
    const dbEntries = await prisma.journalEntry.findMany({
      where: { id: { in: ids } },
      include: {
        reversedBy: { select: { id: true, entryNumber: true } },
        reversesEntry: { select: { id: true, entryNumber: true } },
        postedBy: { select: { id: true, userCode: true, name: true } },
        lines: {
          orderBy: { lineNo: 'asc' },
          include: {
            account: { select: { id: true, code: true, name: true, controlType: true } },
            party: { select: { id: true, code: true, name: true, type: true } },
          },
        },
      },
    });
    const map = new Map(dbEntries.map((e) => [e.id, e]));
    entries = ids.map((id) => map.get(id)).filter(Boolean);
  }

  const items = entries.map((e) => ({
    id: e.id,
    entryNumber: e.entryNumber,
    entryDate: formatCalendarDate(e.entryDate),
    voucherType: e.voucherType,
    sourceType: e.sourceType,
    sourceId: e.sourceId,
    sourceNumber: e.sourceNumber,
    narration: e.narration,
    totalAmount: formatMoney(e.totalAmount),
    isReversal: Boolean(e.reversesEntryId),
    reversesEntryId: e.reversesEntryId,
    reversesEntryNumber: e.reversesEntry?.entryNumber || null,
    isReversed: Boolean(e.reversedBy),
    reversedByEntryId: e.reversedBy?.id || null,
    reversedByEntryNumber: e.reversedBy?.entryNumber || null,
    postedBy: e.postedBy || null,
    lines: e.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      accountId: l.accountId,
      accountCode: l.account?.code,
      accountName: l.account?.name,
      partyId: l.partyId,
      partyCode: l.party?.code || null,
      partyName: l.party?.name || null,
      debit: formatMoney(l.debit),
      credit: formatMoney(l.credit),
      narration: l.narration,
    })),
  }));

  return {
    report: {
      period: { from: fromStr, to: toStr },
      includeClosing,
      totals: {
        entryCount: totalCount,
        debit: grandTotalAmount,
        credit: grandTotalAmount,
      },
      items,
    },
    meta: { page, pageSize, total: totalCount },
  };
}

/**
 * Shared SQL-backed Cash / Bank single-account ledger builder with counter-accounts and reconciliation metadata.
 */
async function buildSingleAccountBook({
  account,
  companyBankAccount = null,
  fromDate,
  toDate,
  fromStr,
  toStr,
  includeClosing = false,
  page = 1,
  pageSize = 50,
  includeNegativeDates = false,
  includeReconciliation = false,
}) {
  const { offset } = normalizePaging(page, pageSize);
  const closingSql = closingVisibilitySql(toDate, includeClosing);
  const defaultZeroSide = account.normalSide === 'CREDIT' ? 'CR' : 'DR';

  const openRows = await prisma.$queryRaw`
    SELECT
      COALESCE(SUM(jl."debit"), 0)::text AS open_debit,
      COALESCE(SUM(jl."credit"), 0)::text AS open_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE jl."account_id" = ${account.id}::uuid
      AND je."entry_date" < ${fromDate}::date
      ${closingSql}
  `;
  const openSigned = toDecimal(openRows[0]?.open_debit || '0')
    .minus(toDecimal(openRows[0]?.open_credit || '0'))
    .toDecimalPlaces(2);

  const periodRows = await prisma.$queryRaw`
    SELECT
      COUNT(*)::int AS total_count,
      COALESCE(SUM(jl."debit"), 0)::text AS period_debit,
      COALESCE(SUM(jl."credit"), 0)::text AS period_credit
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE jl."account_id" = ${account.id}::uuid
      AND je."entry_date" >= ${fromDate}::date
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
  `;
  const totalCount = periodRows[0]?.total_count || 0;
  const periodDebit = toDecimal(periodRows[0]?.period_debit || '0');
  const periodCredit = toDecimal(periodRows[0]?.period_credit || '0');
  const closingSigned = openSigned.plus(periodDebit).minus(periodCredit).toDecimalPlaces(2);

  const lineRows = await prisma.$queryRaw`
    WITH ordered AS (
      SELECT
        jl."id" AS line_id,
        jl."entry_id",
        jl."line_no",
        jl."debit",
        jl."credit",
        jl."narration" AS line_narration,
        je."entry_number",
        je."entry_date",
        je."voucher_type",
        je."source_type",
        je."source_id",
        je."source_number",
        je."narration" AS entry_narration,
        (${formatMoney(openSigned)}::numeric(14,2) + SUM(jl."debit" - jl."credit") OVER (
          ORDER BY je."entry_date" ASC, je."entry_number" ASC, jl."line_no" ASC, jl."id" ASC
        )) AS running_signed,
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'accountId', ca."id",
                'accountCode', ca."code",
                'accountName', ca."name",
                'partyId', cp."id",
                'partyCode', cp."code",
                'partyName', cp."name",
                'debit', jl2."debit"::text,
                'credit', jl2."credit"::text
              )
              ORDER BY jl2."line_no" ASC
            )
            FROM "journal_lines" jl2
            JOIN "accounts" ca ON ca."id" = jl2."account_id"
            LEFT JOIN "parties" cp ON cp."id" = jl2."party_id"
            WHERE jl2."entry_id" = jl."entry_id"
              AND jl2."id" <> jl."id"
          ),
          '[]'::json
        ) AS counter_accounts,
        r."reconciliation_status" AS rec_status,
        r."payment_mode" AS rec_mode,
        COALESCE(r."utr", r."rrn", r."transaction_id", r."instrument_number") AS rec_ref,
        pay."reconciliation_status" AS pay_rec_status,
        pay."payment_mode" AS pay_mode,
        COALESCE(pay."utr", pay."rrn", pay."transaction_id", pay."instrument_number") AS pay_ref,
        exp."reconciliation_status" AS exp_rec_status,
        exp."payment_mode" AS exp_mode,
        COALESCE(exp."utr", exp."rrn", exp."transaction_id", exp."instrument_number") AS exp_ref
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      LEFT JOIN "receipts" r ON r."journal_entry_id" = je."id"
      LEFT JOIN "payments" pay ON pay."journal_entry_id" = je."id"
      LEFT JOIN "expenses" exp ON exp."journal_entry_id" = je."id"
      WHERE jl."account_id" = ${account.id}::uuid
        AND je."entry_date" >= ${fromDate}::date
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
    )
    SELECT
      line_id, entry_id, line_no, debit::text, credit::text, line_narration,
      entry_number, entry_date, voucher_type, source_type, source_id, source_number,
      entry_narration, running_signed::text, counter_accounts,
      COALESCE(rec_status, pay_rec_status, exp_rec_status) AS reconciliation_status,
      COALESCE(rec_mode, pay_mode, exp_mode) AS payment_mode,
      COALESCE(rec_ref, pay_ref, exp_ref) AS payment_reference
    FROM ordered
    ORDER BY entry_date ASC, entry_number ASC, line_no ASC, line_id ASC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  let negativeBalanceDates = [];
  if (includeNegativeDates) {
    const negRows = await prisma.$queryRaw`
      WITH daily AS (
        SELECT je."entry_date", SUM(jl."debit" - jl."credit") AS day_net
        FROM "journal_lines" jl
        JOIN "journal_entries" je ON je."id" = jl."entry_id"
        JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
        LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
        WHERE jl."account_id" = ${account.id}::uuid
          AND je."entry_date" >= ${fromDate}::date
          AND je."entry_date" <= ${toDate}::date
          ${closingSql}
        GROUP BY je."entry_date"
      ),
      running_daily AS (
        SELECT
          entry_date,
          (${formatMoney(openSigned)}::numeric(14,2) + SUM(day_net) OVER (ORDER BY entry_date ASC)) AS day_closing
        FROM daily
      )
      SELECT entry_date, day_closing::text
      FROM running_daily
      WHERE day_closing < 0
      ORDER BY entry_date ASC
    `;
    negativeBalanceDates = negRows.map((nr) => ({
      date: formatCalendarDate(nr.entry_date),
      closingBalance: formatSignedBalance(nr.day_closing, defaultZeroSide),
    }));
  }

  let reconciliationSummary = null;
  if (includeReconciliation) {
    const recAgg = await prisma.$queryRaw`
      SELECT
        COUNT(*) FILTER (WHERE COALESCE(r."reconciliation_status", pay."reconciliation_status", exp."reconciliation_status") = 'RECONCILED')::int AS reconciled_count,
        COUNT(*) FILTER (WHERE COALESCE(r."reconciliation_status", pay."reconciliation_status", exp."reconciliation_status") = 'NOT_RECONCILED')::int AS unreconciled_count,
        COALESCE(SUM(jl."debit" - jl."credit") FILTER (
          WHERE COALESCE(r."reconciliation_status", pay."reconciliation_status", exp."reconciliation_status") = 'RECONCILED'
        ), 0)::text AS reconciled_net
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      LEFT JOIN "receipts" r ON r."journal_entry_id" = je."id"
      LEFT JOIN "payments" pay ON pay."journal_entry_id" = je."id"
      LEFT JOIN "expenses" exp ON exp."journal_entry_id" = je."id"
      WHERE jl."account_id" = ${account.id}::uuid
        AND je."entry_date" <= ${toDate}::date
        ${closingSql}
    `;
    const row = recAgg[0] || {};
    reconciliationSummary = {
      reconciledCount: row.reconciled_count || 0,
      unreconciledCount: row.unreconciled_count || 0,
      reconciledNet: formatSignedBalance(row.reconciled_net || '0', defaultZeroSide),
    };
  }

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
    debit: formatMoney(r.debit),
    credit: formatMoney(r.credit),
    runningBalance: formatSignedBalance(r.running_signed, defaultZeroSide),
    counterAccounts: (r.counter_accounts || []).map((c) => ({
      ...c,
      debit: formatMoney(c.debit),
      credit: formatMoney(c.credit),
    })),
    reconciliationStatus: r.reconciliation_status || null,
    paymentMode: r.payment_mode || null,
    paymentReference: r.payment_reference || null,
  }));

  const warnings = [];
  if (includeNegativeDates && (negativeBalanceDates.length > 0 || closingSigned.lt(0) || openSigned.lt(0))) {
    warnings.push({
      code: 'NEGATIVE_CASH_BALANCE',
      message: `Cash in Hand balance went below zero on ${negativeBalanceDates.length} date(s)`,
    });
  }

  return {
    report: {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        normalSide: account.normalSide,
      },
      companyBankAccount: maskBankInfo(companyBankAccount),
      period: { from: fromStr, to: toStr },
      includeClosing,
      openingBalance: formatSignedBalance(openSigned, defaultZeroSide),
      periodTotals: {
        debit: formatMoney(periodDebit),
        credit: formatMoney(periodCredit),
      },
      closingBalance: formatSignedBalance(closingSigned, defaultZeroSide),
      ...(includeNegativeDates ? { negativeBalanceDates } : {}),
      ...(includeReconciliation ? { reconciliationSummary } : {}),
      warnings,
      lines,
    },
    meta: { page, pageSize, total: totalCount },
  };
}

/**
 * Cash Book (account 1001 Cash in Hand).
 */
async function getCashBook(query = {}) {
  const { fromDate, toDate, fromStr, toStr } = resolveOptionalDateRange(query);
  const { page, pageSize } = normalizePaging(query.page, query.pageSize);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);
  const cashAccount = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.CASH_IN_HAND);

  return buildSingleAccountBook({
    account: cashAccount,
    fromDate,
    toDate,
    fromStr,
    toStr,
    includeClosing,
    page,
    pageSize,
    includeNegativeDates: true,
    includeReconciliation: false,
  });
}

/**
 * Bank Book: specific companyBankAccountId / accountId OR consolidated list + entries across all bank accounts.
 */
async function getBankBook(query = {}) {
  const { fromDate, toDate, fromStr, toStr } = resolveOptionalDateRange(query);
  const { page, pageSize, offset } = normalizePaging(query.page, query.pageSize);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);

  if (query.bankAccountId || query.accountId) {
    let account;
    let cba = null;
    if (query.bankAccountId) {
      cba = await prisma.companyBankAccount.findUnique({
        where: { id: query.bankAccountId },
        include: { ledgerAccount: true },
      });
      if (!cba || !cba.ledgerAccount) {
        throw new AppError('NOT_FOUND', 'Company bank account or linked ledger account not found');
      }
      account = cba.ledgerAccount;
    } else {
      account = await prisma.account.findUnique({
        where: { id: query.accountId },
        include: { companyBankAccount: true, group: true },
      });
      if (!account || (!account.companyBankAccountId && account.group?.code !== BANK_GROUP_CODE)) {
        throw new AppError('ACCOUNT_MISMATCH', 'Specified account is not a bank ledger account');
      }
      cba = account.companyBankAccount || null;
    }

    return buildSingleAccountBook({
      account,
      companyBankAccount: cba,
      fromDate,
      toDate,
      fromStr,
      toStr,
      includeClosing,
      page,
      pageSize,
      includeNegativeDates: false,
      includeReconciliation: true,
    });
  }

  // Consolidated view across all bank ledger accounts
  const bankAccounts = await prisma.account.findMany({
    where: {
      OR: [
        { companyBankAccountId: { not: null } },
        { group: { code: BANK_GROUP_CODE } },
      ],
    },
    include: { companyBankAccount: true },
    orderBy: { code: 'asc' },
  });

  if (bankAccounts.length === 0) {
    return {
      report: {
        period: { from: fromStr, to: toStr },
        includeClosing,
        accounts: [],
        totals: { openingDebit: '0.00', openingCredit: '0.00', periodDebit: '0.00', periodCredit: '0.00', closingBalance: { amount: '0.00', side: 'DR', signed: '0.00' } },
        lines: [],
      },
      meta: { page, pageSize, total: 0 },
    };
  }

  const accountIds = bankAccounts.map((a) => a.id);
  const closingSql = closingVisibilitySql(toDate, includeClosing);

  const summaryRows = await prisma.$queryRaw`
    SELECT
      jl."account_id",
      COALESCE(SUM(CASE WHEN je."entry_date" < ${fromDate}::date THEN jl."debit" ELSE 0 END), 0)::text AS open_debit,
      COALESCE(SUM(CASE WHEN je."entry_date" < ${fromDate}::date THEN jl."credit" ELSE 0 END), 0)::text AS open_credit,
      COALESCE(SUM(CASE WHEN je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date THEN jl."debit" ELSE 0 END), 0)::text AS period_debit,
      COALESCE(SUM(CASE WHEN je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date THEN jl."credit" ELSE 0 END), 0)::text AS period_credit,
      COUNT(*) FILTER (WHERE je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date)::int AS entry_count
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE jl."account_id" = ANY(${accountIds}::uuid[])
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
    GROUP BY jl."account_id"
  `;
  const sumMap = new Map(summaryRows.map((r) => [r.account_id, r]));

  let totalOpenSigned = new Decimal(0);
  let totalPeriodDr = new Decimal(0);
  let totalPeriodCr = new Decimal(0);
  let totalCount = 0;

  const accountSummaries = bankAccounts.map((acc) => {
    const s = sumMap.get(acc.id);
    const openSigned = toDecimal(s?.open_debit || '0').minus(toDecimal(s?.open_credit || '0')).toDecimalPlaces(2);
    const pDr = toDecimal(s?.period_debit || '0').toDecimalPlaces(2);
    const pCr = toDecimal(s?.period_credit || '0').toDecimalPlaces(2);
    const closeSigned = openSigned.plus(pDr).minus(pCr).toDecimalPlaces(2);

    totalOpenSigned = totalOpenSigned.plus(openSigned);
    totalPeriodDr = totalPeriodDr.plus(pDr);
    totalPeriodCr = totalPeriodCr.plus(pCr);
    totalCount += s?.entry_count || 0;

    return {
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      companyBankAccount: maskBankInfo(acc.companyBankAccount),
      openingBalance: formatSignedBalance(openSigned, 'DR'),
      periodTotals: { debit: formatMoney(pDr), credit: formatMoney(pCr) },
      closingBalance: formatSignedBalance(closeSigned, 'DR'),
      entryCount: s?.entry_count || 0,
    };
  });

  const lineRows = await prisma.$queryRaw`
    SELECT
      jl."id" AS line_id,
      jl."entry_id",
      jl."account_id",
      a."code" AS account_code,
      a."name" AS account_name,
      jl."debit"::text,
      jl."credit"::text,
      jl."narration" AS line_narration,
      je."entry_number",
      je."entry_date",
      je."voucher_type",
      je."source_type",
      je."source_id",
      je."source_number",
      je."narration" AS entry_narration,
      COALESCE(r."reconciliation_status", pay."reconciliation_status", exp."reconciliation_status") AS reconciliation_status,
      COALESCE(r."payment_mode", pay."payment_mode", exp."payment_mode") AS payment_mode,
      COALESCE(r."utr", r."rrn", r."transaction_id", pay."utr", pay."rrn", pay."transaction_id", exp."utr", exp."rrn", exp."transaction_id") AS payment_reference
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "accounts" a ON a."id" = jl."account_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    LEFT JOIN "receipts" r ON r."journal_entry_id" = je."id"
    LEFT JOIN "payments" pay ON pay."journal_entry_id" = je."id"
    LEFT JOIN "expenses" exp ON exp."journal_entry_id" = je."id"
    WHERE jl."account_id" = ANY(${accountIds}::uuid[])
      AND je."entry_date" >= ${fromDate}::date
      AND je."entry_date" <= ${toDate}::date
      ${closingSql}
    ORDER BY je."entry_date" ASC, je."entry_number" ASC, jl."line_no" ASC, jl."id" ASC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  const totalCloseSigned = totalOpenSigned.plus(totalPeriodDr).minus(totalPeriodCr).toDecimalPlaces(2);

  return {
    report: {
      period: { from: fromStr, to: toStr },
      includeClosing,
      accounts: accountSummaries,
      totals: {
        openingBalance: formatSignedBalance(totalOpenSigned, 'DR'),
        periodDebit: formatMoney(totalPeriodDr),
        periodCredit: formatMoney(totalPeriodCr),
        closingBalance: formatSignedBalance(totalCloseSigned, 'DR'),
      },
      lines: lineRows.map((r) => ({
        lineId: r.line_id,
        entryId: r.entry_id,
        accountId: r.account_id,
        accountCode: r.account_code,
        accountName: r.account_name,
        entryNumber: r.entry_number,
        entryDate: formatCalendarDate(r.entry_date),
        voucherType: r.voucher_type,
        sourceType: r.source_type,
        sourceId: r.source_id,
        sourceNumber: r.source_number,
        narration: r.line_narration || r.entry_narration,
        debit: formatMoney(r.debit),
        credit: formatMoney(r.credit),
        reconciliationStatus: r.reconciliation_status || null,
        paymentMode: r.payment_mode || null,
        paymentReference: r.payment_reference || null,
      })),
    },
    meta: { page, pageSize, total: totalCount },
  };
}

/**
 * General Ledger summary across all accounts for [from, to].
 */
async function getGeneralLedger(query = {}) {
  const { fromDate, toDate, fromStr, toStr } = resolveOptionalDateRange(query);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);
  const hideZero = parseBooleanFlag(query.hideZero, false);
  const closingSql = closingVisibilitySql(toDate, includeClosing);

  const groupSql = query.groupId ? Prisma.sql`AND ag."id" = ${query.groupId}::uuid` : Prisma.empty;
  const natureSql = query.nature ? Prisma.sql`AND ag."nature" = ${String(query.nature).toUpperCase()}` : Prisma.empty;
  const qText = typeof query.q === 'string' && query.q.trim() ? `%${query.q.trim()}%` : null;
  const searchSql = qText
    ? Prisma.sql`AND (a."code" ILIKE ${qText} OR a."name" ILIKE ${qText} OR ag."name" ILIKE ${qText})`
    : Prisma.empty;

  const rows = await prisma.$queryRaw`
    WITH agg AS (
      SELECT
        jl."account_id",
        COALESCE(SUM(CASE WHEN je."entry_date" < ${fromDate}::date THEN jl."debit" ELSE 0 END), 0) AS open_debit,
        COALESCE(SUM(CASE WHEN je."entry_date" < ${fromDate}::date THEN jl."credit" ELSE 0 END), 0) AS open_credit,
        COALESCE(SUM(CASE WHEN je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date THEN jl."debit" ELSE 0 END), 0) AS period_debit,
        COALESCE(SUM(CASE WHEN je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date THEN jl."credit" ELSE 0 END), 0) AS period_credit,
        COUNT(*) FILTER (WHERE je."entry_date" >= ${fromDate}::date AND je."entry_date" <= ${toDate}::date)::int AS tx_count,
        MAX(CASE WHEN je."entry_date" <= ${toDate}::date THEN je."entry_date" END) AS last_entry_date
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
      LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
      WHERE je."entry_date" <= ${toDate}::date
        ${closingSql}
      GROUP BY jl."account_id"
    )
    SELECT
      a."id" AS account_id,
      a."code" AS account_code,
      a."name" AS account_name,
      a."normal_side",
      a."control_type",
      a."is_active",
      ag."id" AS group_id,
      ag."code" AS group_code,
      ag."name" AS group_name,
      ag."nature" AS group_nature,
      COALESCE(agg.open_debit, 0)::text AS open_debit,
      COALESCE(agg.open_credit, 0)::text AS open_credit,
      COALESCE(agg.period_debit, 0)::text AS period_debit,
      COALESCE(agg.period_credit, 0)::text AS period_credit,
      COALESCE(agg.tx_count, 0)::int AS tx_count,
      agg.last_entry_date
    FROM "accounts" a
    JOIN "account_groups" ag ON ag."id" = a."group_id"
    LEFT JOIN agg ON agg."account_id" = a."id"
    WHERE 1=1
      ${groupSql}
      ${natureSql}
      ${searchSql}
    ORDER BY ag."sort_order" ASC, ag."code" ASC, a."code" ASC
  `;

  let grandOpenDr = new Decimal(0);
  let grandOpenCr = new Decimal(0);
  let grandPeriodDr = new Decimal(0);
  let grandPeriodCr = new Decimal(0);
  let grandCloseDr = new Decimal(0);
  let grandCloseCr = new Decimal(0);

  const accounts = [];
  for (const r of rows) {
    const defaultSide = r.normal_side === 'CREDIT' ? 'CR' : 'DR';
    const openSigned = toDecimal(r.open_debit).minus(toDecimal(r.open_credit)).toDecimalPlaces(2);
    const pDr = toDecimal(r.period_debit).toDecimalPlaces(2);
    const pCr = toDecimal(r.period_credit).toDecimalPlaces(2);
    const closeSigned = openSigned.plus(pDr).minus(pCr).toDecimalPlaces(2);

    if (hideZero && openSigned.isZero() && pDr.isZero() && pCr.isZero() && closeSigned.isZero()) {
      continue;
    }

    if (openSigned.gt(0)) grandOpenDr = grandOpenDr.plus(openSigned);
    else grandOpenCr = grandOpenCr.plus(openSigned.abs());
    grandPeriodDr = grandPeriodDr.plus(pDr);
    grandPeriodCr = grandPeriodCr.plus(pCr);
    if (closeSigned.gt(0)) grandCloseDr = grandCloseDr.plus(closeSigned);
    else grandCloseCr = grandCloseCr.plus(closeSigned.abs());

    accounts.push({
      accountId: r.account_id,
      code: r.account_code,
      name: r.account_name,
      normalSide: r.normal_side,
      controlType: r.control_type,
      isActive: r.is_active,
      group: {
        id: r.group_id,
        code: r.group_code,
        name: r.group_name,
        nature: r.group_nature,
      },
      openingBalance: formatSignedBalance(openSigned, defaultSide),
      periodDebit: formatMoney(pDr),
      periodCredit: formatMoney(pCr),
      closingBalance: formatSignedBalance(closeSigned, defaultSide),
      transactionCount: r.tx_count,
      lastActivityDate: r.last_entry_date ? formatCalendarDate(r.last_entry_date) : null,
    });
  }

  return {
    period: { from: fromStr, to: toStr },
    includeClosing,
    hideZero,
    accounts,
    totals: {
      openingDebit: formatMoney(grandOpenDr),
      openingCredit: formatMoney(grandOpenCr),
      periodDebit: formatMoney(grandPeriodDr),
      periodCredit: formatMoney(grandPeriodCr),
      closingDebit: formatMoney(grandCloseDr),
      closingCredit: formatMoney(grandCloseCr),
    },
  };
}

/**
 * Single Account Statement (running balance + counter-accounts + open items summary for control accounts).
 */
async function getAccountStatement(accountId, query = {}) {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    include: {
      group: { select: { id: true, code: true, name: true, nature: true } },
      companyBankAccount: true,
    },
  });
  if (!account) {
    throw new AppError('NOT_FOUND', 'Account not found');
  }

  const { fromDate, toDate, fromStr, toStr } = resolveOptionalDateRange(query);
  const { page, pageSize } = normalizePaging(query.page, query.pageSize);
  const includeClosing = parseBooleanFlag(query.includeClosing, false);

  const bookResult = await buildSingleAccountBook({
    account,
    companyBankAccount: account.companyBankAccount || null,
    fromDate,
    toDate,
    fromStr,
    toStr,
    includeClosing,
    page,
    pageSize,
    includeNegativeDates: account.code === SYSTEM_ACCOUNT_CODES.CASH_IN_HAND,
    includeReconciliation: Boolean(account.companyBankAccountId || account.group?.code === BANK_GROUP_CODE),
  });

  let openItems = null;
  if (account.controlType === 'DEBTORS') {
    const invs = await prisma.$queryRaw`
      SELECT
        si."id", si."invoice_number", si."invoice_date", si."due_date",
        p."code" AS party_code, p."name" AS party_name,
        si."grand_total"::text, si."balance_amount"::text,
        (${toDate}::date - si."due_date")::int AS days_past_due
      FROM "sales_invoices" si
      JOIN "parties" p ON p."id" = si."customer_id"
      WHERE si."status" = 'APPROVED'
        AND si."balance_amount" > 0
        AND si."invoice_date" <= ${toDate}::date
      ORDER BY si."due_date" ASC
      LIMIT 100
    `;
    openItems = invs.map((i) => ({
      documentType: 'SALES_INVOICE',
      documentId: i.id,
      documentNumber: i.invoice_number,
      documentDate: formatCalendarDate(i.invoice_date),
      dueDate: formatCalendarDate(i.due_date),
      partyCode: i.party_code,
      partyName: i.party_name,
      totalAmount: formatMoney(i.grand_total),
      balanceAmount: formatMoney(i.balance_amount),
      daysPastDue: i.days_past_due,
    }));
  } else if (account.controlType === 'CREDITORS') {
    const bills = await prisma.$queryRaw`
      SELECT
        pu."id", pu."voucher_number", pu."purchase_date",
        p."code" AS party_code, p."name" AS party_name,
        pu."net_payable"::text, (pu."net_payable" - pu."paid_amount")::text AS balance_amount,
        (${toDate}::date - pu."purchase_date")::int AS age_days
      FROM "purchases" pu
      JOIN "parties" p ON p."id" = pu."vendor_id"
      WHERE pu."status" = 'APPROVED'
        AND (pu."net_payable" - pu."paid_amount") > 0
        AND pu."purchase_date" <= ${toDate}::date
      ORDER BY pu."purchase_date" ASC
      LIMIT 100
    `;
    openItems = bills.map((b) => ({
      documentType: 'PURCHASE',
      documentId: b.id,
      documentNumber: b.voucher_number,
      documentDate: formatCalendarDate(b.purchase_date),
      partyCode: b.party_code,
      partyName: b.party_name,
      totalAmount: formatMoney(b.net_payable),
      balanceAmount: formatMoney(b.balance_amount),
      ageDays: b.age_days,
    }));
  }

  return {
    report: {
      ...bookResult.report,
      account: {
        ...bookResult.report.account,
        controlType: account.controlType,
        group: account.group,
      },
      ...(openItems !== null ? { openItems } : {}),
    },
    meta: bookResult.meta,
  };
}

module.exports = {
  getDayBook,
  getCashBook,
  getBankBook,
  getGeneralLedger,
  getAccountStatement,
};
