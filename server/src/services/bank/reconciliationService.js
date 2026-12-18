const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { closingVisibilitySql } = require('../accounting/closingVisibility');
const { maskBankAccount } = require('./bankImportService');
const { loadUnreconciledBookItems } = require('./matchingService');

function bucketAgeDays(ageDays) {
  if (ageDays <= 3) return '0-3';
  if (ageDays <= 7) return '4-7';
  if (ageDays <= 30) return '8-30';
  return '30+';
}

function summarizeAgeing(items, asOnDate) {
  const buckets = { '0-3': { count: 0, amount: new Decimal(0) }, '4-7': { count: 0, amount: new Decimal(0) }, '8-30': { count: 0, amount: new Decimal(0) }, '30+': { count: 0, amount: new Decimal(0) } };
  for (const it of items) {
    const d = typeof it.date === 'string' ? parseCalendarDate(it.date) : it.txnDate;
    const age = d ? Math.max(0, Math.floor((asOnDate.getTime() - d.getTime()) / 86400000)) : 0;
    const key = bucketAgeDays(age);
    buckets[key].count += 1;
    buckets[key].amount = buckets[key].amount.plus(it.amount);
  }
  return Object.fromEntries(
    Object.entries(buckets).map(([k, v]) => [k, { count: v.count, amount: formatMoney(v.amount) }])
  );
}

/**
 * Full Bank Reconciliation Statement (BRS) for one company bank account as of `asOn`.
 */
async function getBankReconciliationReport({ bankAccountId, asOn = null } = {}) {
  const targetStr = asOn ? String(asOn).trim() : getTodayIstDateString();
  const targetDate = parseCalendarDate(targetStr);
  if (!targetDate) {
    throw new AppError('VALIDATION_ERROR', 'asOn must be a valid YYYY-MM-DD date', [
      { field: 'asOn', message: 'Valid YYYY-MM-DD required' },
    ]);
  }
  const asOnStr = formatCalendarDate(targetDate);

  const cba = await prisma.companyBankAccount.findUnique({
    where: { id: bankAccountId },
    include: { ledgerAccount: true },
  });
  if (!cba || !cba.ledgerAccount) {
    throw new AppError('NOT_FOUND', 'Company bank account or linked ledger account not found');
  }

  // 1. Ledger Book Balance as of `asOn`
  const closingSql = closingVisibilitySql(targetDate, false);
  const balRows = await prisma.$queryRaw`
    SELECT COALESCE(SUM(jl."debit" - jl."credit"), 0)::text AS net_bal
    FROM "journal_lines" jl
    JOIN "journal_entries" je ON je."id" = jl."entry_id"
    JOIN "financial_years" fy_je ON fy_je."id" = je."financial_year_id"
    LEFT JOIN "journal_entries" je_rev ON je_rev."id" = je."reverses_entry_id"
    WHERE jl."account_id" = ${cba.ledgerAccount.id}::uuid
      AND je."entry_date" <= ${targetDate}::date
      ${closingSql}
  `;
  const bookBalance = toDecimal(balRows[0]?.net_bal || '0').toDecimalPlaces(2);

  // 2. Latest Statement Balance as of `asOn`
  const latestStatement = await prisma.bankStatement.findFirst({
    where: {
      companyBankAccountId: bankAccountId,
      status: { notIn: ['DISCARDED', 'FAILED', 'NEEDS_MAPPING'] },
      periodFrom: { lte: targetDate },
    },
    orderBy: [{ periodTo: 'desc' }, { createdAt: 'desc' }],
  });

  let statementBalance = null;
  if (latestStatement) {
    const lastChronRow = await prisma.bankStatementRow.findFirst({
      where: {
        statementId: latestStatement.id,
        txnDate: { lte: targetDate },
        runningBalance: { not: null },
      },
      orderBy: [{ txnDate: 'desc' }, { rowNumber: 'desc' }],
    });
    if (lastChronRow && lastChronRow.runningBalance !== null) {
      statementBalance = toDecimal(lastChronRow.runningBalance).toDecimalPlaces(2);
    } else if (latestStatement.closingBalance !== null && latestStatement.periodTo && formatCalendarDate(latestStatement.periodTo) <= asOnStr) {
      statementBalance = toDecimal(latestStatement.closingBalance).toDecimalPlaces(2);
    }
  }

  // 3. Unpresented Book Items <= asOnStr
  const allUnreconciledBooks = (await loadUnreconciledBookItems(prisma, bankAccountId))
    .filter((b) => b.date <= asOnStr);

  // Also include items reconciled AGAINST a bank row dated AFTER asOnStr (timing difference on asOn date)
  const postPeriodMatches = await prisma.$queryRaw`
    SELECT DISTINCT bml."book_entity_type", bml."book_entity_id", bml."amount"::text
    FROM "bank_match_lines" bml
    JOIN "bank_matches" bm ON bm."id" = bml."match_id"
    WHERE bm."company_bank_account_id" = ${bankAccountId}::uuid
      AND bm."status" = 'APPROVED'
      AND bml."side" = 'BOOK'
      AND bml."is_approved" = true
      AND EXISTS (
        SELECT 1 FROM "bank_match_lines" bl2
        JOIN "bank_statement_rows" bsr ON bsr."id" = bl2."bank_row_id"
        WHERE bl2."match_id" = bm."id" AND bl2."side" = 'BANK' AND bsr."txn_date" > ${targetDate}::date
      )
  `;

  if (postPeriodMatches.length > 0) {
    const rIds = postPeriodMatches.filter((m) => m.book_entity_type === 'RECEIPT').map((m) => m.book_entity_id);
    const pIds = postPeriodMatches.filter((m) => m.book_entity_type === 'PAYMENT').map((m) => m.book_entity_id);
    const eIds = postPeriodMatches.filter((m) => m.book_entity_type === 'EXPENSE').map((m) => m.book_entity_id);
    const [pRcts, pPays, pExps] = await Promise.all([
      rIds.length ? prisma.receipt.findMany({ where: { id: { in: rIds }, receiptDate: { lte: targetDate } } }) : [],
      pIds.length ? prisma.payment.findMany({ where: { id: { in: pIds }, paymentDate: { lte: targetDate } } }) : [],
      eIds.length ? prisma.expense.findMany({ where: { id: { in: eIds }, expenseDate: { lte: targetDate } } }) : [],
    ]);
    for (const r of pRcts) {
      allUnreconciledBooks.push({ bookEntityType: 'RECEIPT', bookEntityId: r.id, voucherNumber: r.receiptNumber, date: formatCalendarDate(r.receiptDate), direction: 'CR', amount: toDecimal(r.receivedAmount) });
    }
    for (const p of pPays) {
      allUnreconciledBooks.push({ bookEntityType: 'PAYMENT', bookEntityId: p.id, voucherNumber: p.paymentNumber, date: formatCalendarDate(p.paymentDate), direction: 'DR', amount: toDecimal(p.amount) });
    }
    for (const e of pExps) {
      allUnreconciledBooks.push({ bookEntityType: 'EXPENSE', bookEntityId: e.id, voucherNumber: e.expenseNumber, date: formatCalendarDate(e.expenseDate), direction: 'DR', amount: toDecimal(e.totalAmount) });
    }
  }

  const unpresentedDeposits = allUnreconciledBooks.filter((b) => b.direction === 'CR');
  const unpresentedPayments = allUnreconciledBooks.filter((b) => b.direction === 'DR');

  // 4. Bank Statement Rows NOT YET matched in books <= asOn
  const unmatchedBankRows = await prisma.bankStatementRow.findMany({
    where: {
      txnDate: { lte: targetDate },
      matchStatus: { in: ['UNMATCHED', 'SUGGESTED', 'VOUCHER_CREATED'] },
      isDuplicateRow: false,
      statement: {
        companyBankAccountId: bankAccountId,
        status: { notIn: ['DISCARDED', 'FAILED', 'NEEDS_MAPPING'] },
      },
    },
    orderBy: [{ txnDate: 'asc' }, { rowNumber: 'asc' }],
  });

  const bankCreditsNotInBooks = unmatchedBankRows.filter((r) => r.direction === 'CR');
  const bankDebitsNotInBooks = unmatchedBankRows.filter((r) => r.direction === 'DR');

  const sumDec = (arr, field = 'amount') =>
    arr.reduce((s, x) => s.plus(toDecimal(x[field])), new Decimal(0)).toDecimalPlaces(2);

  const depositsTotal = sumDec(unpresentedDeposits);
  const paymentsTotal = sumDec(unpresentedPayments);
  const bankCreditsTotal = sumDec(bankCreditsNotInBooks);
  const bankDebitsTotal = sumDec(bankDebitsNotInBooks);

  const derivedBankBalance = bookBalance
    .minus(depositsTotal)
    .plus(paymentsTotal)
    .plus(bankCreditsTotal)
    .minus(bankDebitsTotal)
    .toDecimalPlaces(2);

  const difference = statementBalance !== null
    ? statementBalance.minus(derivedBankBalance).toDecimalPlaces(2)
    : null;

  return {
    asOnDate: asOnStr,
    companyBankAccount: maskBankAccount(cba),
    ledgerAccount: {
      id: cba.ledgerAccount.id,
      code: cba.ledgerAccount.code,
      name: cba.ledgerAccount.name,
    },
    latestStatement: latestStatement
      ? {
          id: latestStatement.id,
          statementNumber: latestStatement.statementNumber,
          periodFrom: latestStatement.periodFrom ? formatCalendarDate(latestStatement.periodFrom) : null,
          periodTo: latestStatement.periodTo ? formatCalendarDate(latestStatement.periodTo) : null,
          openingBalance: latestStatement.openingBalance !== null ? formatMoney(latestStatement.openingBalance) : null,
          closingBalance: latestStatement.closingBalance !== null ? formatMoney(latestStatement.closingBalance) : null,
          status: latestStatement.status,
        }
      : null,
    summary: {
      bookBalance: formatMoney(bookBalance),
      lessUnpresentedDeposits: formatMoney(depositsTotal),
      addUnpresentedPayments: formatMoney(paymentsTotal),
      addBankCreditsNotInBooks: formatMoney(bankCreditsTotal),
      lessBankDebitsNotInBooks: formatMoney(bankDebitsTotal),
      derivedBankBalance: formatMoney(derivedBankBalance),
      statementBalance: statementBalance !== null ? formatMoney(statementBalance) : null,
      difference: difference !== null ? formatMoney(difference) : null,
      isReconciled: difference !== null ? difference.isZero() : false,
      openingDifferenceNote:
        difference !== null && !difference.isZero()
          ? 'Unreconciled difference between derived bank balance and statement balance (check opening balance / missing statements)'
          : null,
    },
    ageing: {
      unmatchedBankRows: summarizeAgeing(unmatchedBankRows, targetDate),
      unreconciledBookItems: summarizeAgeing(allUnreconciledBooks, targetDate),
    },
    buckets: {
      unpresentedDeposits: unpresentedDeposits.map((b) => ({
        bookEntityType: b.bookEntityType,
        bookEntityId: b.bookEntityId,
        voucherNumber: b.voucherNumber,
        date: b.date,
        partyName: b.partyName || null,
        amount: formatMoney(b.amount),
      })),
      unpresentedPayments: unpresentedPayments.map((b) => ({
        bookEntityType: b.bookEntityType,
        bookEntityId: b.bookEntityId,
        voucherNumber: b.voucherNumber,
        date: b.date,
        partyName: b.partyName || null,
        amount: formatMoney(b.amount),
      })),
      bankCreditsNotInBooks: bankCreditsNotInBooks.map((r) => ({
        rowId: r.id,
        rowNumber: r.rowNumber,
        txnDate: formatCalendarDate(r.txnDate),
        description: r.description,
        amount: formatMoney(r.amount),
        matchStatus: r.matchStatus,
      })),
      bankDebitsNotInBooks: bankDebitsNotInBooks.map((r) => ({
        rowId: r.id,
        rowNumber: r.rowNumber,
        txnDate: formatCalendarDate(r.txnDate),
        description: r.description,
        amount: formatMoney(r.amount),
        matchStatus: r.matchStatus,
      })),
    },
  };
}

async function getBankReconciliationSummary({ asOn = null } = {}) {
  const accounts = await prisma.companyBankAccount.findMany({
    where: { isActive: true },
    include: { ledgerAccount: true },
    orderBy: { label: 'asc' },
  });

  const summaries = [];
  for (const acc of accounts) {
    if (!acc.ledgerAccount) continue;
    const brs = await getBankReconciliationReport({ bankAccountId: acc.id, asOn });
    summaries.push({
      companyBankAccount: brs.companyBankAccount,
      bookBalance: brs.summary.bookBalance,
      statementBalance: brs.summary.statementBalance,
      difference: brs.summary.difference,
      isReconciled: brs.summary.isReconciled,
      unpresentedDepositsCount: brs.buckets.unpresentedDeposits.length,
      unpresentedPaymentsCount: brs.buckets.unpresentedPayments.length,
      bankUnmatchedCount: brs.buckets.bankCreditsNotInBooks.length + brs.buckets.bankDebitsNotInBooks.length,
    });
  }

  return {
    asOnDate: asOn || getTodayIstDateString(),
    accounts: summaries,
  };
}

async function listUnreconciledBookItemsQuery({ bankAccountId, direction = null, page = 1, pageSize = 50 }) {
  let items = await loadUnreconciledBookItems(prisma, bankAccountId);
  if (direction) {
    const dir = String(direction).toUpperCase();
    items = items.filter((b) => b.direction === dir);
  }
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const ps = Math.min(200, Math.max(1, Number.parseInt(pageSize, 10) || 50));
  const paged = items.slice((p - 1) * ps, p * ps).map((b) => ({
    ...b,
    amount: formatMoney(b.amount),
  }));
  return { items: paged, meta: { page: p, pageSize: ps, total: items.length } };
}

async function listUnmatchedBankRowsQuery({ bankAccountId, statementId = null, direction = null, page = 1, pageSize = 50 }) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const ps = Math.min(200, Math.max(1, Number.parseInt(pageSize, 10) || 50));
  const where = {
    matchStatus: { in: ['UNMATCHED', 'SUGGESTED', 'VOUCHER_CREATED'] },
    isDuplicateRow: false,
    ...(statementId ? { statementId } : {}),
    statement: {
      ...(bankAccountId ? { companyBankAccountId: bankAccountId } : {}),
      status: { notIn: ['DISCARDED', 'FAILED', 'NEEDS_MAPPING'] },
    },
    ...(direction ? { direction: String(direction).toUpperCase() } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.bankStatementRow.findMany({
      where,
      skip: (p - 1) * ps,
      take: ps,
      orderBy: [{ txnDate: 'asc' }, { rowNumber: 'asc' }],
      include: { suggestedParty: { select: { id: true, code: true, name: true, type: true } } },
    }),
    prisma.bankStatementRow.count({ where }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      statementId: r.statementId,
      rowNumber: r.rowNumber,
      txnDate: formatCalendarDate(r.txnDate),
      description: r.description,
      rawReference: r.rawReference,
      debit: formatMoney(r.debit),
      credit: formatMoney(r.credit),
      amount: formatMoney(r.amount),
      direction: r.direction,
      matchStatus: r.matchStatus,
      extractedRefs: r.extractedRefs,
      suggestedParty: r.suggestedParty || null,
      suggestionNote: r.suggestionNote || null,
    })),
    meta: { page: p, pageSize: ps, total },
  };
}

module.exports = {
  getBankReconciliationReport,
  getBankReconciliationSummary,
  listUnreconciledBookItemsQuery,
  listUnmatchedBankRowsQuery,
};
