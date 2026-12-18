const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parseCalendarDate, formatCalendarDate } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const { createReceipt } = require('../finance/receiptService');
const { createPayment } = require('../finance/paymentService');
const { createExpense } = require('../finance/expenseService');
const { createManualVoucher } = require('../accounting/journalService');
const { getBankSettings, recalculateStatementCounts } = require('./bankImportService');

const MATCH_STATEMENT_JOB = 'MATCH_STATEMENT';
const TX_OPTS = { maxWait: 10000, timeout: 60000 };

function dateDiffDays(dateA, dateB) {
  const a = typeof dateA === 'string' ? parseCalendarDate(dateA) : dateA;
  const b = typeof dateB === 'string' ? parseCalendarDate(dateB) : dateB;
  if (!a || !b) return 9999;
  return Math.abs(Math.floor((a.getTime() - b.getTime()) / 86400000));
}

function normalizePartyMatchText(s) {
  return String(s || '')
    .toUpperCase()
    .replace(/\b(PVT|LTD|PRIVATE|LIMITED|M\/S|AGRO|TRADERS|INDUSTRIES|MILL|TRAD)\b/g, ' ')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function descriptionMatchesPartyName(descUpper, partyName) {
  if (!descUpper || !partyName) return false;
  const norm = normalizePartyMatchText(partyName);
  if (norm.length < 3) return false;
  if (descUpper.includes(norm)) return true;
  const tokens = norm.split(' ').filter((t) => t.length >= 4);
  if (tokens.length === 0) return false;
  const matched = tokens.filter((t) => descUpper.includes(t));
  return matched.length >= Math.min(2, tokens.length);
}

/**
 * Loads all unreconciled approved book items (Receipts, Payments, Expenses, and unlinked Bank JournalLines)
 * for a given `companyBankAccountId`.
 */
async function loadUnreconciledBookItems(txOrPrisma, companyBankAccountId) {
  const cba = await txOrPrisma.companyBankAccount.findUnique({
    where: { id: companyBankAccountId },
    include: { ledgerAccount: true },
  });
  if (!cba) throw new AppError('NOT_FOUND', 'Company bank account not found');

  const [receipts, payments, expenses] = await Promise.all([
    txOrPrisma.receipt.findMany({
      where: {
        companyBankAccountId,
        status: 'APPROVED',
        reconciliationStatus: 'NOT_RECONCILED',
      },
      include: { customer: { select: { id: true, code: true, name: true } } },
    }),
    txOrPrisma.payment.findMany({
      where: {
        companyBankAccountId,
        status: 'APPROVED',
        reconciliationStatus: 'NOT_RECONCILED',
      },
      include: { party: { select: { id: true, code: true, name: true } } },
    }),
    txOrPrisma.expense.findMany({
      where: {
        companyBankAccountId,
        status: 'APPROVED',
        reconciliationStatus: 'NOT_RECONCILED',
      },
      include: { category: { select: { id: true, name: true } } },
    }),
  ]);

  // Also load manual journal / contra entries hitting this bank ledger account not owned by receipts/payments/expenses
  let manualLines = [];
  if (cba.ledgerAccount) {
    const rawJeLines = await txOrPrisma.$queryRaw`
      SELECT
        jl."id" AS line_id,
        je."id" AS entry_id,
        je."entry_number",
        je."entry_date",
        je."voucher_type",
        je."narration",
        jl."debit"::text,
        jl."credit"::text
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      LEFT JOIN "receipts" r ON r."journal_entry_id" = je."id"
      LEFT JOIN "payments" pay ON pay."journal_entry_id" = je."id"
      LEFT JOIN "expenses" exp ON exp."journal_entry_id" = je."id"
      LEFT JOIN "bank_match_lines" bml ON bml."book_entity_type" = 'JOURNAL_ENTRY' AND bml."book_entity_id" = je."id" AND bml."is_approved" = true
      WHERE jl."account_id" = ${cba.ledgerAccount.id}::uuid
        AND r."id" IS NULL
        AND pay."id" IS NULL
        AND exp."id" IS NULL
        AND bml."id" IS NULL
        AND je."voucher_type" IN ('CONTRA', 'MANUAL_JOURNAL')
    `;
    manualLines = rawJeLines;
  }

  const items = [];

  for (const r of receipts) {
    const refs = [r.utrNorm, r.rrnNorm, r.transactionIdNorm, r.instrumentNumberNorm]
      .filter(Boolean)
      .map((x) => x.toUpperCase());
    items.push({
      bookEntityType: 'RECEIPT',
      bookEntityId: r.id,
      voucherNumber: r.receiptNumber,
      date: formatCalendarDate(r.receiptDate),
      direction: 'CR', // money IN -> matches bank credit
      amount: toDecimal(r.receivedAmount),
      partyId: r.customerId,
      partyName: r.customer?.name || null,
      counterpartyUpi: r.counterpartyUpi ? r.counterpartyUpi.toLowerCase() : null,
      paymentMode: r.paymentMode,
      refs,
    });
  }

  for (const p of payments) {
    const refs = [p.utrNorm, p.rrnNorm, p.transactionIdNorm, p.instrumentNumberNorm]
      .filter(Boolean)
      .map((x) => x.toUpperCase());
    items.push({
      bookEntityType: 'PAYMENT',
      bookEntityId: p.id,
      voucherNumber: p.paymentNumber,
      date: formatCalendarDate(p.paymentDate),
      direction: 'DR', // money OUT -> matches bank debit
      amount: toDecimal(p.amount),
      partyId: p.partyId,
      partyName: p.party?.name || null,
      counterpartyUpi: p.counterpartyUpi ? p.counterpartyUpi.toLowerCase() : null,
      paymentMode: p.paymentMode,
      refs,
    });
  }

  for (const e of expenses) {
    const refs = [e.utrNorm, e.rrnNorm, e.transactionIdNorm, e.instrumentNumberNorm]
      .filter(Boolean)
      .map((x) => x.toUpperCase());
    items.push({
      bookEntityType: 'EXPENSE',
      bookEntityId: e.id,
      voucherNumber: e.expenseNumber,
      date: formatCalendarDate(e.expenseDate),
      direction: 'DR',
      amount: toDecimal(e.totalAmount),
      partyId: null,
      partyName: e.payeeName || e.category?.name || null,
      counterpartyUpi: e.counterpartyUpi ? e.counterpartyUpi.toLowerCase() : null,
      paymentMode: e.paymentMode,
      refs,
    });
  }

  for (const m of manualLines) {
    const dr = toDecimal(m.debit);
    const cr = toDecimal(m.credit);
    if (dr.isZero() && cr.isZero()) continue;
    items.push({
      bookEntityType: 'JOURNAL_ENTRY',
      bookEntityId: m.entry_id,
      voucherNumber: m.entry_number,
      date: formatCalendarDate(m.entry_date),
      direction: dr.gt(0) ? 'CR' : 'DR', // debit on bank asset ledger = bank credit
      amount: dr.gt(0) ? dr : cr,
      partyId: null,
      partyName: m.narration || m.voucher_type,
      counterpartyUpi: null,
      paymentMode: m.voucher_type,
      refs: [],
    });
  }

  return items;
}

/**
 * Bounded subset-sum search to match 1 bank row against 2..5 book items (same direction & date window).
 */
function findSubsetSumForRow(row, candidateBooks, maxCombo = 5) {
  const target = toDecimal(row.amount);
  const eligible = candidateBooks
    .filter((b) => b.amount.lt(target) && b.amount.gt(0))
    .slice(0, 20);
  if (eligible.length < 2) return null;

  const targetCents = Math.round(target.times(100).toNumber());
  const bookCents = eligible.map((b) => Math.round(b.amount.times(100).toNumber()));
  let foundIndices = null;

  function dfs(idx, count, sum, chosen) {
    if (foundIndices) return;
    if (sum === targetCents && count >= 2) {
      foundIndices = [...chosen];
      return;
    }
    if (sum > targetCents || count >= maxCombo || idx >= eligible.length) return;

    chosen.push(idx);
    dfs(idx + 1, count + 1, sum + bookCents[idx], chosen);
    chosen.pop();

    dfs(idx + 1, count, sum, chosen);
  }

  dfs(0, 0, 0, []);
  return foundIndices ? foundIndices.map((i) => eligible[i]) : null;
}

async function applyApprovalEffectsInTx(tx, matchId, actorUserId) {
  const match = await tx.bankMatch.findUnique({
    where: { id: matchId },
    include: { lines: true },
  });
  if (!match) throw new AppError('NOT_FOUND', 'Bank match not found');

  await tx.bankMatchLine.updateMany({
    where: { matchId },
    data: { isApproved: true },
  });

  const bankLines = match.lines.filter((l) => l.side === 'BANK' && l.bankRowId);
  const bookLines = match.lines.filter((l) => l.side === 'BOOK' && l.bookEntityId);
  const firstBankRowId = bankLines[0]?.bankRowId || null;

  for (const bl of bankLines) {
    await tx.bankStatementRow.update({
      where: { id: bl.bankRowId },
      data: { matchStatus: 'MATCHED' },
    });
  }

  const now = new Date();
  for (const bk of bookLines) {
    if (bk.bookEntityType === 'RECEIPT') {
      await tx.receipt.update({
        where: { id: bk.bookEntityId },
        data: {
          reconciliationStatus: 'RECONCILED',
          reconciledAt: now,
          reconciledById: actorUserId,
          bankStatementRowId: firstBankRowId,
        },
      });
    } else if (bk.bookEntityType === 'PAYMENT') {
      await tx.payment.update({
        where: { id: bk.bookEntityId },
        data: {
          reconciliationStatus: 'RECONCILED',
          reconciledAt: now,
          reconciledById: actorUserId,
          bankStatementRowId: firstBankRowId,
        },
      });
    } else if (bk.bookEntityType === 'EXPENSE') {
      await tx.expense.update({
        where: { id: bk.bookEntityId },
        data: {
          reconciliationStatus: 'RECONCILED',
          reconciledAt: now,
          reconciledById: actorUserId,
          bankStatementRowId: firstBankRowId,
        },
      });
    }
  }
}

/**
 * Runs deterministic matching rules 1-4 + party/charge/interest hints on a statement.
 */
async function runMatchingForStatement(statementId, { actorUserId = null, ip = null, requestId = null } = {}) {
  const stmt = await prisma.bankStatement.findUnique({ where: { id: statementId } });
  if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');
  if (stmt.status === 'DISCARDED' || stmt.status === 'FAILED' || stmt.status === 'NEEDS_MAPPING') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot run matching on statement in status ${stmt.status}`);
  }

  const bankCfg = await getBankSettings();
  const windowDays = Number(bankCfg.dateWindowDays ?? 3);
  const autoApprove = Boolean(bankCfg.autoApproveHighConfidence) && !Boolean(bankCfg.segregationOfDuties);

  const [rows, bookItems, parties, aliases] = await Promise.all([
    prisma.bankStatementRow.findMany({
      where: { statementId, matchStatus: { in: ['UNMATCHED', 'SUGGESTED'] } },
      orderBy: { rowNumber: 'asc' },
    }),
    loadUnreconciledBookItems(prisma, stmt.companyBankAccountId),
    prisma.party.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true, type: true } }),
    prisma.bankPartyAlias.findMany({ select: { aliasNorm: true, partyId: true } }),
  ]);

  const usedBookKeys = new Set();
  const usedRowIds = new Set();
  const createdMatches = [];

  const availableBooks = () => bookItems.filter((b) => !usedBookKeys.has(`${b.bookEntityType}:${b.bookEntityId}`));
  const chargeKeywords = (bankCfg.chargeKeywords || []).map((k) => String(k).toUpperCase());
  const interestKeywords = (bankCfg.interestKeywords || []).map((k) => String(k).toUpperCase());

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`BANK_MATCH:${statementId}`}))`;

    // Clear previous unapproved SUGGESTED matches before re-running
    await tx.bankMatch.deleteMany({ where: { statementId, status: 'SUGGESTED' } });
    await tx.bankStatementRow.updateMany({
      where: { statementId, matchStatus: 'SUGGESTED' },
      data: { matchStatus: 'UNMATCHED' },
    });

    const stageMatch = async ({ rowIds, books, matchType, confidence, reason }) => {
      const canAutoApprove = autoApprove && Number(confidence) >= 100 && !books.some((b) => b.used);
      const status = canAutoApprove ? 'APPROVED' : 'SUGGESTED';

      const match = await tx.bankMatch.create({
        data: {
          statementId,
          companyBankAccountId: stmt.companyBankAccountId,
          matchType,
          confidence: formatMoney(confidence),
          status,
          reason,
          matchedById: actorUserId,
          approvedById: canAutoApprove ? actorUserId : null,
          approvedAt: canAutoApprove ? new Date() : null,
          lines: {
            create: [
              ...rowIds.map((rid) => {
                const r = rows.find((x) => x.id === rid);
                return { side: 'BANK', bankRowId: rid, amount: formatMoney(r.amount), isApproved: canAutoApprove };
              }),
              ...books.map((b) => ({
                side: 'BOOK',
                bookEntityType: b.bookEntityType,
                bookEntityId: b.bookEntityId,
                amount: formatMoney(b.amount),
                isApproved: canAutoApprove,
              })),
            ],
          },
        },
        include: { lines: true },
      });

      if (canAutoApprove) {
        await applyApprovalEffectsInTx(tx, match.id, actorUserId);
      } else {
        await tx.bankStatementRow.updateMany({
          where: { id: { in: rowIds } },
          data: { matchStatus: 'SUGGESTED' },
        });
      }

      await tx.bankMatchEvent.create({
        data: {
          matchId: match.id,
          statementId,
          eventType: canAutoApprove ? 'AUTO_APPROVED' : 'MATCH_SUGGESTED',
          actorId: actorUserId,
          details: { matchType, confidence, reason },
        },
      });

      rowIds.forEach((id) => usedRowIds.add(id));
      books.forEach((b) => usedBookKeys.add(`${b.bookEntityType}:${b.bookEntityId}`));
      createdMatches.push(match);
    };

    // Pass 1: Rule 1 — Exact Reference + Exact Amount + Same Direction (100% confidence)
    for (const row of rows) {
      if (usedRowIds.has(row.id) || row.isDuplicateRow) continue;
      const rowRefs = Array.isArray(row.extractedRefs?.allRefs) ? row.extractedRefs.allRefs : [];
      if (rowRefs.length === 0) continue;

      const rowRefSet = new Set(rowRefs.map((x) => String(x).toUpperCase()));
      const rowAmt = toDecimal(row.amount);

      const candidates = availableBooks().filter((b) => {
        if (b.direction !== row.direction) return false;
        if (!b.amount.equals(rowAmt)) return false;
        return b.refs.some((br) => rowRefSet.has(br));
      });

      if (candidates.length === 1) {
        const hit = candidates[0];
        await stageMatch({
          rowIds: [row.id],
          books: [hit],
          matchType: 'AUTO_EXACT',
          confidence: 100,
          reason: `Exact reference & amount match (${hit.voucherNumber})`,
        });
      }
    }

    // Pass 2: Rule 2 — Exact Amount + Date Window + Party / Alias match (90% confidence)
    for (const row of rows) {
      if (usedRowIds.has(row.id) || row.isDuplicateRow) continue;
      const rowAmt = toDecimal(row.amount);
      const rowDate = formatCalendarDate(row.txnDate);
      const descUpper = String(row.description || '').toUpperCase();
      const rowUpis = new Set((row.extractedRefs?.upiIds || []).map((u) => u.toLowerCase()));

      const candidates = availableBooks().filter((b) => {
        if (b.direction !== row.direction || !b.amount.equals(rowAmt)) return false;
        if (dateDiffDays(rowDate, b.date) > windowDays) return false;
        if (b.counterpartyUpi && rowUpis.has(b.counterpartyUpi)) return true;
        if (b.partyName && descriptionMatchesPartyName(descUpper, b.partyName)) return true;
        if (b.partyId && aliases.some((al) => al.partyId === b.partyId && descUpper.includes(al.aliasNorm))) return true;
        return false;
      });

      if (candidates.length === 1) {
        await stageMatch({
          rowIds: [row.id],
          books: [candidates[0]],
          matchType: 'AUTO_RULE',
          confidence: 90,
          reason: `Amount + date (+/-${windowDays}d) + party match (${candidates[0].voucherNumber})`,
        });
      }
    }

    // Pass 3: Rule 3 — Unique Amount + Date Window fallback (80% confidence)
    for (const row of rows) {
      if (usedRowIds.has(row.id) || row.isDuplicateRow) continue;
      const rowAmt = toDecimal(row.amount);
      const rowDate = formatCalendarDate(row.txnDate);

      const candidates = availableBooks().filter(
        (b) => b.direction === row.direction && b.amount.equals(rowAmt) && dateDiffDays(rowDate, b.date) <= windowDays
      );
      if (candidates.length === 1) {
        await stageMatch({
          rowIds: [row.id],
          books: [candidates[0]],
          matchType: 'AUTO_RULE',
          confidence: 80,
          reason: `Unique amount match within +/-${windowDays} day(s) (${candidates[0].voucherNumber})`,
        });
      }
    }

    // Pass 4: Rule 4 — Bulk Combination Match (1 bank row -> sum of 2..5 book items)
    for (const row of rows) {
      if (usedRowIds.has(row.id) || row.isDuplicateRow) continue;
      const rowDate = formatCalendarDate(row.txnDate);
      const nearBooks = availableBooks().filter(
        (b) => b.direction === row.direction && dateDiffDays(rowDate, b.date) <= Math.max(windowDays, 7)
      );
      const subset = findSubsetSumForRow(row, nearBooks, 5);
      if (subset && subset.length >= 2) {
        await stageMatch({
          rowIds: [row.id],
          books: subset,
          matchType: 'BULK',
          confidence: 75,
          reason: `Combined match of ${subset.length} book entries totaling ${formatMoney(row.amount)}`,
        });
      }
    }

    // Pass 5: Unmatched Row Suggestions (Party alias / name / Bank Charges / Interest hints)
    for (const row of rows) {
      if (usedRowIds.has(row.id)) continue;
      const descUpper = String(row.description || '').toUpperCase();
      let suggestedPartyId = null;
      let suggestionNote = null;

      const aliasHit = aliases.find((a) => descUpper.includes(a.aliasNorm));
      if (aliasHit) {
        suggestedPartyId = aliasHit.partyId;
        suggestionNote = `Matched bank alias "${aliasHit.aliasNorm}"`;
      } else {
        const partyHit = parties.find((p) => descriptionMatchesPartyName(descUpper, p.name));
        if (partyHit) {
          suggestedPartyId = partyHit.id;
          suggestionNote = `Suggested party: ${partyHit.name} (${partyHit.type})`;
        }
      }

      if (!suggestedPartyId) {
        if (row.direction === 'DR' && chargeKeywords.some((kw) => descUpper.includes(kw))) {
          suggestionNote = 'BANK_CHARGE_SUGGESTION: Suggested voucher = EXPENSE (6007 Bank Charges)';
        } else if (row.direction === 'CR' && interestKeywords.some((kw) => descUpper.includes(kw))) {
          suggestionNote = 'INTEREST_SUGGESTION: Suggested voucher = RECEIPT/JOURNAL (4300 Interest Received)';
        }
      }

      if (suggestedPartyId || suggestionNote) {
        await tx.bankStatementRow.update({
          where: { id: row.id },
          data: { suggestedPartyId, suggestionNote },
        });
      }
    }

    await recalculateStatementCounts(tx, statementId);
    await tx.bankStatement.update({
      where: { id: statementId },
      data: { status: stmt.status === 'COMMITTED' ? 'COMMITTED' : 'MATCHING_IN_PROGRESS' },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_STATEMENT_MATCHED',
      entityType: 'bank_statement',
      entityId: statementId,
      after: { matchCount: createdMatches.length },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.BANK_MATCH_SUGGESTIONS_READY,
      entityType: 'BANK_STATEMENT',
      entityId: statementId,
      payload: { statementId, suggestedOrApprovedCount: createdMatches.length },
    });
  }, TX_OPTS);

  return {
    statementId,
    matchesCreated: createdMatches.length,
    approvedCount: createdMatches.filter((m) => m.status === 'APPROVED').length,
    suggestedCount: createdMatches.filter((m) => m.status === 'SUGGESTED').length,
  };
}

async function listStatementMatches(statementId, query = {}) {
  const where = { statementId };
  if (query.status) where.status = query.status;

  const matches = await prisma.bankMatch.findMany({
    where,
    include: {
      lines: {
        include: {
          bankRow: {
            select: { id: true, rowNumber: true, txnDate: true, description: true, direction: true, amount: true },
          },
        },
      },
    },
    orderBy: [{ confidence: 'desc' }, { createdAt: 'asc' }],
  });

  return matches.map((m) => ({
    ...m,
    confidence: formatMoney(m.confidence),
    lines: (m.lines || []).map((l) => ({
      ...l,
      amount: formatMoney(l.amount),
      bankRow: l.bankRow
        ? {
            ...l.bankRow,
            txnDate: formatCalendarDate(l.bankRow.txnDate),
            amount: formatMoney(l.bankRow.amount),
          }
        : null,
    })),
  }));
}

async function approveMatch(matchId, { actorUserId, ip = null, requestId = null }) {
  const bankCfg = await getBankSettings();
  const requireSegregation = Boolean(bankCfg.segregationOfDuties);

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`BANK_MATCH_ACT:${matchId}`}))`;

    const match = await tx.bankMatch.findUnique({
      where: { id: matchId },
      include: { lines: true },
    });
    if (!match) throw new AppError('NOT_FOUND', 'Bank match not found');
    if (match.status === 'APPROVED') {
      throw new AppError('ALREADY_MATCHED', 'Bank match is already approved');
    }
    if (match.status !== 'SUGGESTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve match in status ${match.status}`);
    }
    if (requireSegregation && match.matchedById && match.matchedById === actorUserId) {
      throw new AppError('MAKER_CHECKER_VIOLATION', 'Segregation of duties enabled: creator cannot approve this match');
    }

    // Lock involved bank rows & check none are already approved
    const bankRowIds = match.lines.filter((l) => l.side === 'BANK' && l.bankRowId).map((l) => l.bankRowId);
    const bookItems = match.lines.filter((l) => l.side === 'BOOK' && l.bookEntityId);

    const dupBank = bankRowIds.length > 0
      ? await tx.bankMatchLine.findFirst({
          where: { bankRowId: { in: bankRowIds }, isApproved: true, matchId: { not: matchId } },
        })
      : null;
    if (dupBank) {
      throw new AppError('ALREADY_MATCHED', 'One or more bank statement rows are already matched');
    }

    for (const bk of bookItems) {
      const dupBook = await tx.bankMatchLine.findFirst({
        where: { bookEntityType: bk.bookEntityType, bookEntityId: bk.bookEntityId, isApproved: true, matchId: { not: matchId } },
      });
      if (dupBook) {
        throw new AppError('ALREADY_MATCHED', `${bk.bookEntityType} (${bk.bookEntityId}) is already reconciled in another match`);
      }
    }

    await applyApprovalEffectsInTx(tx, matchId, actorUserId);

    const updated = await tx.bankMatch.update({
      where: { id: matchId },
      data: {
        status: 'APPROVED',
        approvedById: actorUserId,
        approvedAt: new Date(),
      },
      include: { lines: true },
    });

    await recalculateStatementCounts(tx, match.statementId);
    await tx.bankMatchEvent.create({
      data: { matchId, statementId: match.statementId, eventType: 'MATCH_APPROVED', actorId: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_MATCH_APPROVED',
      entityType: 'bank_match',
      entityId: matchId,
      after: { status: 'APPROVED', bankRowCount: bankRowIds.length, bookItemCount: bookItems.length },
      ip,
      requestId,
    });
    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.BANK_MATCH_APPROVED,
      entityType: 'BANK_MATCH',
      entityId: matchId,
      payload: { matchId, statementId: match.statementId },
    });

    return updated;
  }, TX_OPTS);
}

async function rejectMatch(matchId, { reason = null } = {}, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const match = await tx.bankMatch.findUnique({ where: { id: matchId }, include: { lines: true } });
    if (!match) throw new AppError('NOT_FOUND', 'Bank match not found');
    if (match.status !== 'SUGGESTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot reject match in status ${match.status}`);
    }

    const updated = await tx.bankMatch.update({
      where: { id: matchId },
      data: { status: 'REJECTED', rejectedById: actorUserId, rejectedAt: new Date(), unmatchReason: reason || null },
    });

    const bankRowIds = match.lines.filter((l) => l.side === 'BANK' && l.bankRowId).map((l) => l.bankRowId);
    if (bankRowIds.length > 0) {
      await tx.bankStatementRow.updateMany({
        where: { id: { in: bankRowIds }, matchStatus: 'SUGGESTED' },
        data: { matchStatus: 'UNMATCHED' },
      });
    }

    await recalculateStatementCounts(tx, match.statementId);
    await tx.bankMatchEvent.create({
      data: { matchId, statementId: match.statementId, eventType: 'MATCH_REJECTED', actorId: actorUserId, details: { reason } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_MATCH_REJECTED',
      entityType: 'bank_match',
      entityId: matchId,
      after: { status: 'REJECTED', reason },
      ip,
      requestId,
    });
    return updated;
  }, TX_OPTS);
}

/**
 * Manual / Bulk Match: links 1..N bank statement rows to 1..N unreconciled book items on same account.
 * Verifies exact amount equality (else 422 MATCH_AMOUNT_MISMATCH) and non-overlap.
 */
async function createManualMatch(
  { statementId, bankRowIds, bookItems, reason = null },
  { actorUserId, ip = null, requestId = null }
) {
  const bankCfg = await getBankSettings();
  const requireSegregation = Boolean(bankCfg.segregationOfDuties);

  return prisma.$transaction(async (tx) => {
    const stmt = await tx.bankStatement.findUnique({ where: { id: statementId } });
    if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');

    const rows = await tx.bankStatementRow.findMany({
      where: { id: { in: bankRowIds }, statementId },
    });
    if (rows.length !== bankRowIds.length) {
      throw new AppError('VALIDATION_ERROR', 'All bankRowIds must belong to the specified statement');
    }

    // Check bank rows aren't already matched
    const dupBank = await tx.bankMatchLine.findFirst({
      where: { bankRowId: { in: bankRowIds }, isApproved: true },
    });
    if (dupBank || rows.some((r) => r.matchStatus === 'MATCHED')) {
      throw new AppError('ALREADY_MATCHED', 'One or more selected bank rows are already matched');
    }

    // Resolve and verify book items
    const allBookCandidates = await loadUnreconciledBookItems(tx, stmt.companyBankAccountId);
    const bookMap = new Map(allBookCandidates.map((b) => [`${b.bookEntityType}:${b.bookEntityId}`, b]));

    const resolvedBooks = [];
    for (const bi of bookItems) {
      const key = `${bi.bookEntityType}:${bi.bookEntityId}`;
      const existingApproved = await tx.bankMatchLine.findFirst({
        where: { bookEntityType: bi.bookEntityType, bookEntityId: bi.bookEntityId, isApproved: true },
      });
      if (existingApproved) {
        throw new AppError('ALREADY_MATCHED', `${key} is already matched`);
      }
      const found = bookMap.get(key);
      if (!found) {
        throw new AppError('VALIDATION_ERROR', `Book item ${key} is not available or does not belong to this bank account`);
      }
      resolvedBooks.push(found);
    }

    // Verify net signed sums match to 0.00 (CR positive, DR negative)
    const bankNet = rows.reduce((s, r) => s.plus(r.credit).minus(r.debit), new Decimal(0)).toDecimalPlaces(2);
    const bookNet = resolvedBooks.reduce(
      (s, b) => (b.direction === 'CR' ? s.plus(b.amount) : s.minus(b.amount)),
      new Decimal(0)
    ).toDecimalPlaces(2);

    if (!bankNet.equals(bookNet)) {
      throw new AppError(
        'MATCH_AMOUNT_MISMATCH',
        `Bank rows net amount (${formatMoney(bankNet)}) does not equal book items net amount (${formatMoney(bookNet)})`
      );
    }

    const immediateApprove = !requireSegregation;
    const match = await tx.bankMatch.create({
      data: {
        statementId,
        companyBankAccountId: stmt.companyBankAccountId,
        matchType: rows.length > 1 || resolvedBooks.length > 1 ? 'BULK' : 'MANUAL',
        confidence: '100.00',
        status: immediateApprove ? 'APPROVED' : 'SUGGESTED',
        reason: reason || 'Manual accountant match',
        matchedById: actorUserId,
        approvedById: immediateApprove ? actorUserId : null,
        approvedAt: immediateApprove ? new Date() : null,
        lines: {
          create: [
            ...rows.map((r) => ({ side: 'BANK', bankRowId: r.id, amount: formatMoney(r.amount), isApproved: immediateApprove })),
            ...resolvedBooks.map((b) => ({
              side: 'BOOK',
              bookEntityType: b.bookEntityType,
              bookEntityId: b.bookEntityId,
              amount: formatMoney(b.amount),
              isApproved: immediateApprove,
            })),
          ],
        },
      },
      include: { lines: true },
    });

    if (immediateApprove) {
      await applyApprovalEffectsInTx(tx, match.id, actorUserId);
    } else {
      await tx.bankStatementRow.updateMany({ where: { id: { in: bankRowIds } }, data: { matchStatus: 'SUGGESTED' } });
    }

    await recalculateStatementCounts(tx, statementId);
    await tx.bankMatchEvent.create({
      data: {
        matchId: match.id,
        statementId,
        eventType: immediateApprove ? 'MANUAL_MATCH_APPROVED' : 'MANUAL_MATCH_SUGGESTED',
        actorId: actorUserId,
        details: { bankRowCount: rows.length, bookCount: resolvedBooks.length, reason },
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_MATCH_CREATED',
      entityType: 'bank_match',
      entityId: match.id,
      after: { status: match.status, bankRowIds, bookItems },
      ip,
      requestId,
    });

    return match;
  }, TX_OPTS);
}

/**
 * Unmatches an approved bank match, resetting bank rows and reverting M6 reconciliationStatus back to NOT_RECONCILED.
 */
async function unmatch(matchId, { reason }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Unmatch reason (min 3 chars) is required', [
      { field: 'reason', message: 'Unmatch reason required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`BANK_MATCH_ACT:${matchId}`}))`;

    const match = await tx.bankMatch.findUnique({ where: { id: matchId }, include: { lines: true } });
    if (!match) throw new AppError('NOT_FOUND', 'Bank match not found');
    if (match.status !== 'APPROVED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot unmatch match in status ${match.status}`);
    }

    await tx.bankMatchLine.updateMany({
      where: { matchId },
      data: { isApproved: false },
    });

    const bankRowIds = match.lines.filter((l) => l.side === 'BANK' && l.bankRowId).map((l) => l.bankRowId);
    if (bankRowIds.length > 0) {
      await tx.bankStatementRow.updateMany({
        where: { id: { in: bankRowIds }, matchStatus: 'MATCHED' },
        data: { matchStatus: 'UNMATCHED' },
      });
    }

    const bookLines = match.lines.filter((l) => l.side === 'BOOK' && l.bookEntityId);
    for (const bk of bookLines) {
      const clearData = { reconciliationStatus: 'NOT_RECONCILED', reconciledAt: null, reconciledById: null, bankStatementRowId: null };
      if (bk.bookEntityType === 'RECEIPT') {
        await tx.receipt.update({ where: { id: bk.bookEntityId }, data: clearData });
      } else if (bk.bookEntityType === 'PAYMENT') {
        await tx.payment.update({ where: { id: bk.bookEntityId }, data: clearData });
      } else if (bk.bookEntityType === 'EXPENSE') {
        await tx.expense.update({ where: { id: bk.bookEntityId }, data: clearData });
      }
    }

    const updated = await tx.bankMatch.update({
      where: { id: matchId },
      data: { status: 'UNMATCHED', unmatchedById: actorUserId, unmatchedAt: new Date(), unmatchReason: trimmedReason },
    });

    await recalculateStatementCounts(tx, match.statementId);
    await tx.bankMatchEvent.create({
      data: { matchId, statementId: match.statementId, eventType: 'MATCH_UNMATCHED', actorId: actorUserId, details: { reason: trimmedReason } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_MATCH_UNMATCHED',
      entityType: 'bank_match',
      entityId: matchId,
      after: { status: 'UNMATCHED', reason: trimmedReason },
      ip,
      requestId,
    });
    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.BANK_MATCH_UNMATCHED,
      entityType: 'BANK_MATCH',
      entityId: matchId,
      payload: { matchId, statementId: match.statementId, reason: trimmedReason },
    });

    return updated;
  }, TX_OPTS);
}

/**
 * Creates a real DRAFT Receipt, Payment, Expense, Contra, or Journal Entry prefilled from an unmatched bank row.
 */
async function createVoucherFromBankRow(rowId, body = {}, { actorUserId, ip = null, requestId = null }) {
  const row = await prisma.bankStatementRow.findUnique({
    where: { id: rowId },
    include: { statement: { include: { companyBankAccount: { include: { ledgerAccount: true } } } } },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Bank statement row not found');
  if (row.matchStatus === 'MATCHED') {
    throw new AppError('ALREADY_MATCHED', 'Bank row is already matched');
  }

  const voucherType = String(body.voucherType || '').toUpperCase();
  const cbaId = row.statement.companyBankAccountId;
  const txnDateStr = formatCalendarDate(row.txnDate);
  const refs = row.extractedRefs || {};
  const primaryUtr = refs.utrs?.[0] || null;
  const primaryRrn = refs.rrns?.[0] || null;
  const primaryChq = refs.chequeNumbers?.[0] || null;
  const paymentMode = body.paymentMode || refs.detectedMode || 'BANK_TRANSFER';
  const amountStr = formatMoney(row.amount);
  const ctx = { actorUserId, ip, requestId };

  let created;
  if (voucherType === 'RECEIPT') {
    if (row.direction !== 'CR') {
      throw new AppError('VALIDATION_ERROR', 'RECEIPT can only be created from a credit (CR) bank row');
    }
    const partyId = body.partyId || row.suggestedPartyId;
    if (!partyId) {
      throw new AppError('VALIDATION_ERROR', 'customerId (partyId) is required to create a RECEIPT draft');
    }
    created = await createReceipt(
      {
        customerId: partyId,
        receiptDate: txnDateStr,
        receivedAmount: amountStr,
        paymentMode,
        companyBankAccountId: cbaId,
        utr: primaryUtr,
        rrn: primaryRrn,
        instrumentNumber: primaryChq,
        transactionDate: txnDateStr,
        remarks: body.remarks || `Created from bank statement row #${row.rowNumber}: ${row.description}`,
        acknowledgeWarnings: true,
        confirmDuplicate: true,
      },
      ctx
    );
  } else if (voucherType === 'PAYMENT') {
    if (row.direction !== 'DR') {
      throw new AppError('VALIDATION_ERROR', 'PAYMENT can only be created from a debit (DR) bank row');
    }
    const partyId = body.partyId || row.suggestedPartyId;
    if (!partyId) {
      throw new AppError('VALIDATION_ERROR', 'partyId is required to create a PAYMENT draft');
    }
    created = await createPayment(
      {
        payeeType: body.payeeType || 'VENDOR',
        partyId,
        paymentDate: txnDateStr,
        amount: amountStr,
        paymentMode,
        companyBankAccountId: cbaId,
        utr: primaryUtr,
        rrn: primaryRrn,
        instrumentNumber: primaryChq,
        transactionDate: txnDateStr,
        remarks: body.remarks || `Created from bank statement row #${row.rowNumber}: ${row.description}`,
        acknowledgeWarnings: true,
        confirmDuplicate: true,
      },
      ctx
    );
  } else if (voucherType === 'EXPENSE') {
    if (row.direction !== 'DR') {
      throw new AppError('VALIDATION_ERROR', 'EXPENSE can only be created from a debit (DR) bank row');
    }
    let categoryId = body.categoryId;
    if (!categoryId) {
      const bankChgAcc = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.BANK_CHARGES);
      const cat = await prisma.expenseCategory.findFirst({ where: { accountId: bankChgAcc.id, isActive: true } })
        || await prisma.expenseCategory.findFirst({ where: { isActive: true }, orderBy: { code: 'asc' } });
      categoryId = cat?.id;
    }
    if (!categoryId) throw new AppError('VALIDATION_ERROR', 'categoryId is required to create an EXPENSE');
    created = await createExpense(
      {
        expenseDate: txnDateStr,
        categoryId,
        payeeName: body.payeeName || row.statement.companyBankAccount?.bankName || 'Bank',
        description: body.description || row.description,
        amount: amountStr,
        gstApplicable: false,
        paymentMode,
        companyBankAccountId: cbaId,
        utr: primaryUtr,
        rrn: primaryRrn,
        transactionDate: txnDateStr,
        remarks: body.remarks || `From bank statement row #${row.rowNumber}`,
        acknowledgeWarnings: true,
        confirmDuplicate: true,
      },
      ctx
    );
  } else if (voucherType === 'CONTRA' || voucherType === 'MANUAL_JOURNAL') {
    const bankAcc = row.statement.companyBankAccount?.ledgerAccount;
    if (!bankAcc) throw new AppError('INTERNAL', 'Bank ledger account not linked');
    let counterAccId = body.counterAccountId;
    if (!counterAccId) {
      const fallbackCode = voucherType === 'CONTRA'
        ? SYSTEM_ACCOUNT_CODES.CASH_IN_HAND
        : (row.direction === 'CR' ? SYSTEM_ACCOUNT_CODES.INTEREST_RECEIVED : SYSTEM_ACCOUNT_CODES.BANK_CHARGES);
      const acc = await resolveAccountByCode(null, fallbackCode);
      counterAccId = acc.id;
    }
    const lines = row.direction === 'CR'
      ? [
          { accountId: bankAcc.id, debit: amountStr, credit: '0.00' },
          { accountId: counterAccId, debit: '0.00', credit: amountStr },
        ]
      : [
          { accountId: counterAccId, debit: amountStr, credit: '0.00' },
          { accountId: bankAcc.id, debit: '0.00', credit: amountStr },
        ];
    created = await createManualVoucher(
      {
        voucherType,
        entryDate: txnDateStr,
        narration: body.remarks || `${row.description} (Statement row #${row.rowNumber})`,
        lines,
      },
      { ...ctx, canControlManual: false }
    );
  } else {
    throw new AppError('VALIDATION_ERROR', 'voucherType must be RECEIPT, PAYMENT, EXPENSE, CONTRA, or MANUAL_JOURNAL');
  }

  await prisma.$transaction(async (tx) => {
    await tx.bankStatementRow.update({
      where: { id: rowId },
      data: { matchStatus: 'VOUCHER_CREATED' },
    });
    await tx.bankMatchEvent.create({
      data: {
        rowId,
        statementId: row.statementId,
        eventType: 'VOUCHER_CREATED_FROM_ROW',
        actorId: actorUserId,
        details: { voucherType, createdId: created?.id || null },
      },
    });
  });

  return { voucherType, rowId, created };
}

module.exports = {
  MATCH_STATEMENT_JOB,
  loadUnreconciledBookItems,
  findSubsetSumForRow,
  runMatchingForStatement,
  listStatementMatches,
  approveMatch,
  rejectMatch,
  createManualMatch,
  unmatch,
  createVoucherFromBankRow,
};
