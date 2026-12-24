const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, getFinancialYearLabel } = require('../../utils/dates');
const { parseMoneyStrict, formatMoney, sumMoney } = require('../../utils/money');
const { logActivity } = require('../activity.service');
const { resolveAccountByCode, resolveAccountById } = require('./accountResolver');
const { resolveOpenFinancialYearAndCheckLock } = require('./financialYearService');
const { assertCashAndBankNotNegativeOnAnyDate } = require('./phase2aGuards');

function normalizeLineFingerprint(line) {
  return `${line.accountId}|${line.partyId || ''}|${formatMoney(line.debit)}|${formatMoney(line.credit)}`;
}

function serializeJournalEntry(entry) {
  if (!entry) return null;
  const lines = (entry.lines || []).map((l) => ({
    id: l.id,
    entryId: l.entryId,
    lineNo: l.lineNo,
    accountId: l.accountId,
    accountCode: l.account?.code,
    accountName: l.account?.name,
    controlType: l.account?.controlType,
    partyId: l.partyId,
    partyCode: l.party?.code || null,
    partyName: l.party?.name || null,
    debit: formatMoney(l.debit),
    credit: formatMoney(l.credit),
    narration: l.narration,
  }));

  return {
    id: entry.id,
    entryNumber: entry.entryNumber,
    entryDate: formatCalendarDate(entry.entryDate),
    financialYearId: entry.financialYearId,
    financialYear: entry.financialYear?.label || null,
    voucherType: entry.voucherType,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    sourceNumber: entry.sourceNumber,
    narration: entry.narration,
    postingKey: entry.postingKey,
    reversesEntryId: entry.reversesEntryId,
    reversedByEntryId: entry.reversedBy?.id || null,
    reversedByEntryNumber: entry.reversedBy?.entryNumber || null,
    isReversed: Boolean(entry.reversedBy),
    postedById: entry.postedById,
    postedBy: entry.postedBy || null,
    postedAt: entry.postedAt,
    totalAmount: formatMoney(entry.totalAmount),
    lines,
  };
}

const ENTRY_INCLUDE = {
  financialYear: { select: { id: true, label: true } },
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
};

/**
 * Single entry point for posting all journal entries inside a caller transaction.
 */
async function postEntry(tx, payload, context = {}) {
  if (!tx) {
    return prisma.$transaction((innerTx) => postEntry(innerTx, payload, context), {
      maxWait: 10000,
      timeout: 30000,
    });
  }

  const {
    postingKey,
    entryDate,
    voucherType,
    sourceType = null,
    sourceId = null,
    sourceNumber = null,
    sourceSeriesCode = null,
    narration,
    lines,
    postedBy = null,
    reversesEntryId = null,
  } = payload || {};

  const {
    isSystemCaller = true,
    allowControlManual = false,
    ip = null,
    requestId = null,
    fyStartMonth: preloadedFyStartMonth = null,
    preloadedParties = null,
    preloadedPeriod = null,
  } = context;

  const trimmedKey = typeof postingKey === 'string' ? postingKey.trim() : '';
  if (!trimmedKey) {
    throw new AppError('VALIDATION_ERROR', 'postingKey is required', [
      { field: 'postingKey', message: 'postingKey is required' },
    ]);
  }
  const trimmedNarration = typeof narration === 'string' ? narration.trim() : '';
  if (!trimmedNarration) {
    throw new AppError('VALIDATION_ERROR', 'narration is required', [
      { field: 'narration', message: 'narration is required' },
    ]);
  }
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new AppError('UNBALANCED_ENTRY', 'Journal entry must have at least 2 lines');
  }

  // Serialize concurrent requests using the same postingKey cleanly inside transaction
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${trimmedKey}))`;

  // 1. Validate & resolve financial year and lock date (and normalize date string)
  const { fy, parsedDate, dateStr } = preloadedPeriod
    ? preloadedPeriod
    : await resolveOpenFinancialYearAndCheckLock(tx, entryDate, {
        allowLockedDateForClosing:
          Boolean(isSystemCaller) &&
          (voucherType === 'CLOSING' || Boolean(reversesEntryId)) &&
          Boolean(context.allowLockedDateForClosing),
      });

  // 2. Resolve and validate all lines
  const resolvedLines = [];
  const partyCache = preloadedParties || new Map();

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] || {};
    let account;
    if (raw.accountId) {
      account = await resolveAccountById(tx, raw.accountId);
    } else if (raw.accountCode) {
      account = await resolveAccountByCode(tx, raw.accountCode);
    } else {
      throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: accountId or accountCode is required`, [
        { field: `lines.${i}.accountId`, message: 'accountId or accountCode is required' },
      ]);
    }

    if (!account.isActive) {
      throw new AppError('ACCOUNT_NOT_POSTABLE', `Account ${account.code} (${account.name}) is inactive`);
    }

    if (!isSystemCaller) {
      if (account.controlType !== 'NONE') {
        if (!allowControlManual) {
          throw new AppError(
            'FORBIDDEN',
            `Missing required permission accounting.journal.control to manually post to control account ${account.code} (${account.name})`
          );
        }
      } else if (!account.allowManualPosting) {
        throw new AppError(
          'ACCOUNT_NOT_POSTABLE',
          `Account ${account.code} (${account.name}) does not allow manual posting`
        );
      }
    }

    const debit = parseMoneyStrict(raw.debit ?? '0', { allowZero: true, maxPlaces: 2 });
    const credit = parseMoneyStrict(raw.credit ?? '0', { allowZero: true, maxPlaces: 2 });
    if (debit === null || credit === null) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Line ${i + 1}: amounts must be non-negative decimals with at most 2 decimal places`,
        [{ field: `lines.${i}`, message: 'Invalid decimal amount (max 2 decimal places)' }]
      );
    }

    const hasDebit = !debit.isZero();
    const hasCredit = !credit.isZero();
    if (hasDebit === hasCredit) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Line ${i + 1}: exactly one of debit or credit must be greater than zero`,
        [{ field: `lines.${i}`, message: 'Exactly one of debit or credit must be > 0' }]
      );
    }

    const partyId = raw.partyId || null;
    if (account.controlType === 'DEBTORS' || account.controlType === 'CREDITORS') {
      if (!partyId) {
        throw new AppError(
          'PARTY_REQUIRED',
          `Line ${i + 1}: partyId is required for control account ${account.code} (${account.name})`,
          [{ field: `lines.${i}.partyId`, message: 'partyId is required for control accounts' }]
        );
      }
      let party = partyCache.get(partyId);
      if (!party) {
        party = await tx.party.findUnique({
          where: { id: partyId },
          select: { id: true, code: true, name: true, type: true, isActive: true },
        });
        if (!party) {
          throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: party not found`, [
            { field: `lines.${i}.partyId`, message: 'Party does not exist' },
          ]);
        }
        partyCache.set(partyId, party);
      }
      if (!party.isActive) {
        throw new AppError('VALIDATION_ERROR', `Party ${party.code} (${party.name}) is inactive`, [
          { field: `lines.${i}.partyId`, message: 'Party is inactive' },
        ]);
      }
      if (account.controlType === 'DEBTORS' && party.type !== 'CUSTOMER') {
        throw new AppError('VALIDATION_ERROR', `Control account ${account.code} requires a CUSTOMER party`, [
          { field: `lines.${i}.partyId`, message: 'Sundry Debtors requires a CUSTOMER party' },
        ]);
      }
      if (account.controlType === 'CREDITORS' && party.type !== 'VENDOR' && party.type !== 'TRANSPORTER') {
        throw new AppError('VALIDATION_ERROR', `Control account ${account.code} requires a VENDOR or TRANSPORTER party`, [
          { field: `lines.${i}.partyId`, message: 'Sundry Creditors requires a VENDOR or TRANSPORTER party' },
        ]);
      }
    } else if (partyId) {
      throw new AppError(
        'PARTY_NOT_ALLOWED',
        `Line ${i + 1}: partyId is not allowed on non-control account ${account.code} (${account.name})`,
        [{ field: `lines.${i}.partyId`, message: 'partyId is only allowed on control accounts' }]
      );
    }

    resolvedLines.push({
      lineNo: i + 1,
      accountId: account.id,
      partyId,
      debit,
      credit,
      narration: raw.narration ? String(raw.narration).trim() : null,
    });
  }

  const totalDebit = sumMoney(resolvedLines.map((l) => l.debit));
  const totalCredit = sumMoney(resolvedLines.map((l) => l.credit));

  if (!totalDebit.gt(0) || !totalDebit.equals(totalCredit)) {
    throw new AppError(
      'UNBALANCED_ENTRY',
      `Entry is unbalanced: total debit (${formatMoney(totalDebit)}) does not equal total credit (${formatMoney(totalCredit)})`
    );
  }

  // 3. Idempotency check AFTER resolving lines so we can detect payload conflicts accurately
  const existing = await tx.journalEntry.findUnique({
    where: { postingKey: trimmedKey },
    include: ENTRY_INCLUDE,
  });

  if (existing) {
    const existingLines = existing.lines.map(normalizeLineFingerprint);
    const incomingLines = resolvedLines.map(normalizeLineFingerprint);
    const matchesHeader =
      existing.voucherType === voucherType &&
      formatCalendarDate(existing.entryDate) === dateStr &&
      existingLines.length === incomingLines.length &&
      existingLines.every((fp, idx) => fp === incomingLines[idx]);

    if (!matchesHeader) {
      throw new AppError(
        'POSTING_KEY_CONFLICT',
        `postingKey "${trimmedKey}" already exists with different entry details or lines`
      );
    }

    return serializeJournalEntry(existing);
  }

  // Phase 2A Cash & Bank Guard: block any entry (incl. back-dated & reversals) making Cash negative
  // or Bank below configured overdraft limit on ANY date.
  if (voucherType !== 'OPENING_BALANCE' && !context.skipCashGuard) {
    await assertCashAndBankNotNegativeOnAnyDate(tx, {
      entryDate: dateStr,
      resolvedLines,
    });
  }

  // 4. Allocate sequential numbers inside caller tx
  let fyStartMonth = preloadedFyStartMonth;
  if (!fyStartMonth) {
    const opSetting = await tx.appSetting.findUnique({ where: { key: 'operations' } });
    fyStartMonth = opSetting?.value?.financialYearStartMonth || 4;
  }
  const entryNumber = await nextVoucherNumber(tx, 'JRN', parsedDate, fyStartMonth);
  let finalSourceNumber = sourceNumber;
  if (!finalSourceNumber && sourceSeriesCode) {
    finalSourceNumber = await nextVoucherNumber(tx, sourceSeriesCode, parsedDate, fyStartMonth);
  }

  // 5. Insert entry and lines (DB constraint trigger validates balance on commit)
  const created = await tx.journalEntry.create({
    data: {
      entryNumber,
      entryDate: parsedDate,
      financialYearId: fy.id,
      voucherType,
      sourceType,
      sourceId: sourceId ? String(sourceId) : null,
      sourceNumber: finalSourceNumber,
      narration: trimmedNarration,
      postingKey: trimmedKey,
      reversesEntryId,
      postedById: postedBy || null,
      totalAmount: formatMoney(totalDebit),
      lines: {
        create: resolvedLines.map((l) => ({
          lineNo: l.lineNo,
          accountId: l.accountId,
          partyId: l.partyId,
          debit: formatMoney(l.debit),
          credit: formatMoney(l.credit),
          narration: l.narration,
        })),
      },
    },
    include: ENTRY_INCLUDE,
  });

  await logActivity(tx, {
    userId: postedBy || null,
    action: reversesEntryId ? 'JOURNAL_ENTRY_REVERSED' : 'JOURNAL_ENTRY_POSTED',
    entityType: 'journal_entry',
    entityId: created.id,
    after: {
      entryNumber: created.entryNumber,
      voucherType: created.voucherType,
      entryDate: dateStr,
      sourceNumber: created.sourceNumber,
      reversesEntryId: created.reversesEntryId,
      totalAmount: formatMoney(created.totalAmount),
      lineCount: resolvedLines.length,
    },
    ip,
    requestId,
  });

  return serializeJournalEntry(created);
}

/**
 * Reverses a posted journal entry by creating a counter-entry with debit and credit swapped.
 */
async function reverseEntry(tx, { entryId, reversalDate, reason, postedBy = null }, context = {}) {
  if (!tx) {
    return prisma.$transaction(
      (innerTx) => reverseEntry(innerTx, { entryId, reversalDate, reason, postedBy }, context),
      { maxWait: 10000, timeout: 30000 }
    );
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!trimmedReason) {
    throw new AppError('VALIDATION_ERROR', 'Reversal reason is required', [
      { field: 'reason', message: 'Reversal reason is required' },
    ]);
  }

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`REVERSAL:${entryId}`}))`;

  const original = await tx.journalEntry.findUnique({
    where: { id: entryId },
    include: ENTRY_INCLUDE,
  });

  if (!original) {
    throw new AppError('NOT_FOUND', 'Journal entry not found');
  }
  if (original.reversesEntryId) {
    throw new AppError('ALREADY_REVERSED', 'Cannot reverse a reversal entry');
  }
  if (original.reversedBy) {
    throw new AppError(
      'ALREADY_REVERSED',
      `Journal entry ${original.entryNumber} is already reversed by ${original.reversedBy.entryNumber}`
    );
  }

  // Ensure reversed entry lines are swapped 1-for-1
  const swappedLines = original.lines.map((l) => ({
    accountId: l.accountId,
    partyId: l.partyId,
    debit: formatMoney(l.credit),
    credit: formatMoney(l.debit),
    narration: l.narration ? `Reversal: ${l.narration}` : null,
  }));

  return postEntry(
    tx,
    {
      postingKey: `REVERSAL:${original.id}`,
      entryDate: reversalDate,
      voucherType: 'REVERSAL',
      sourceType: original.sourceType,
      sourceId: original.sourceId,
      sourceNumber: original.sourceNumber,
      narration: `Reversal of ${original.entryNumber}: ${trimmedReason}`,
      reversesEntryId: original.id,
      postedBy,
      lines: swappedLines,
    },
    {
      ...context,
      isSystemCaller: true,
    }
  );
}

module.exports = {
  postEntry,
  reverseEntry,
  serializeJournalEntry,
  ENTRY_INCLUDE,
};
