const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate, parseCalendarDate } = require('../../utils/dates');
const { parseMoneyStrict, formatMoney, toDecimal, formatSignedBalance, Decimal } = require('../../utils/money');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { logActivity } = require('../activity.service');
const { resolveAccountById, resolveAccountByCode } = require('./accountResolver');
const { resolveOpenFinancialYearAndCheckLock } = require('./financialYearService');
const { postEntry } = require('./postingService');

async function resolveOpeningDateAndYear(tx, requestedDate) {
  let targetDateStr = requestedDate ? String(requestedDate).trim() : null;
  if (!targetDateStr) {
    const firstOpenFy = await tx.financialYear.findFirst({
      where: { isClosed: false },
      orderBy: [{ startDate: 'asc' }],
    });
    if (!firstOpenFy) {
      throw new AppError('NO_FINANCIAL_YEAR', 'No open financial year exists to determine openingDate');
    }
    targetDateStr = formatCalendarDate(firstOpenFy.startDate);
  } else {
    const parsed = parseCalendarDate(targetDateStr);
    if (!parsed) {
      throw new AppError('VALIDATION_ERROR', 'openingDate must be a valid YYYY-MM-DD date', [
        { field: 'openingDate', message: 'Expected YYYY-MM-DD' },
      ]);
    }
    targetDateStr = formatCalendarDate(parsed);
  }

  const { fy } = await resolveOpenFinancialYearAndCheckLock(tx, targetDateStr);
  return { openingDate: targetDateStr, financialYear: fy };
}

async function buildOpeningBalancePlan(tx, { openingDate, extraLines = [] } = {}) {
  const settings = await tx.accountingSetting.findUnique({ where: { singletonKey: 'DEFAULT' } });
  if (!settings || !settings.openingBalanceAccountId) {
    throw new AppError('INTERNAL', 'Opening Balance Equity account (3999) is not configured in accounting_settings');
  }

  const openingEquityAcc = await resolveAccountById(tx, settings.openingBalanceAccountId);
  const debtorsAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS);
  const creditorsAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS);

  const { openingDate: resolvedDate, financialYear } = await resolveOpeningDateAndYear(tx, openingDate);

  const entriesPlanned = [];
  const problems = [];
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  // Track net balance of 3999 Opening Balance Equity (DR positive, CR negative)
  let equitySignedDr = new Decimal(0);

  // 1. Party opening balances
  const parties = await tx.party.findMany({
    where: { isActive: true, openingBalance: { gt: 0 } },
    orderBy: [{ type: 'asc' }, { code: 'asc' }],
  });

  for (const p of parties) {
    const amt = toDecimal(p.openingBalance);
    if (!amt.gt(0)) continue;

    const side = p.openingBalanceSide;
    if (side !== 'DR' && side !== 'CR') {
      problems.push({ source: 'party', id: p.id, code: p.code, message: `Missing openingBalanceSide for ${p.code} ${p.name}` });
      continue;
    }

    const controlAcc = p.type === 'CUSTOMER' ? debtorsAcc : creditorsAcc;
    const partyDr = side === 'DR' ? amt : new Decimal(0);
    const partyCr = side === 'CR' ? amt : new Decimal(0);
    const eqDr = side === 'CR' ? amt : new Decimal(0);
    const eqCr = side === 'DR' ? amt : new Decimal(0);

    totalDebit = totalDebit.plus(amt);
    totalCredit = totalCredit.plus(amt);
    equitySignedDr = equitySignedDr.plus(eqDr).minus(eqCr);

    entriesPlanned.push({
      postingKey: `OPENING:PARTY:${p.id}`,
      entryDate: resolvedDate,
      voucherType: 'OPENING_BALANCE',
      sourceType: 'PARTY_OPENING',
      sourceId: p.id,
      sourceNumber: p.code,
      narration: `Opening balance for ${p.type.toLowerCase()} ${p.code} (${p.name})`,
      lines: [
        {
          accountId: controlAcc.id,
          accountCode: controlAcc.code,
          accountName: controlAcc.name,
          partyId: p.id,
          partyCode: p.code,
          partyName: p.name,
          debit: formatMoney(partyDr),
          credit: formatMoney(partyCr),
        },
        {
          accountId: openingEquityAcc.id,
          accountCode: openingEquityAcc.code,
          accountName: openingEquityAcc.name,
          partyId: null,
          debit: formatMoney(eqDr),
          credit: formatMoney(eqCr),
        },
      ],
    });
  }

  // 2. Company Bank opening balances
  const banks = await tx.companyBankAccount.findMany({
    where: { isActive: true, openingBalance: { gt: 0 } },
    include: { ledgerAccount: true },
    orderBy: [{ createdAt: 'asc' }],
  });

  for (const b of banks) {
    const amt = toDecimal(b.openingBalance);
    if (!amt.gt(0)) continue;
    if (!b.ledgerAccount) {
      problems.push({ source: 'company_bank_account', id: b.id, message: `Bank "${b.label}" has no linked ledger account` });
      continue;
    }
    const side = b.openingBalanceSide;
    if (side !== 'DR' && side !== 'CR') {
      problems.push({ source: 'company_bank_account', id: b.id, message: `Missing openingBalanceSide for bank "${b.label}"` });
      continue;
    }

    const bankDr = side === 'DR' ? amt : new Decimal(0);
    const bankCr = side === 'CR' ? amt : new Decimal(0);
    const eqDr = side === 'CR' ? amt : new Decimal(0);
    const eqCr = side === 'DR' ? amt : new Decimal(0);

    totalDebit = totalDebit.plus(amt);
    totalCredit = totalCredit.plus(amt);
    equitySignedDr = equitySignedDr.plus(eqDr).minus(eqCr);

    entriesPlanned.push({
      postingKey: `OPENING:BANK:${b.id}`,
      entryDate: resolvedDate,
      voucherType: 'OPENING_BALANCE',
      sourceType: 'BANK_OPENING',
      sourceId: b.id,
      sourceNumber: `XXXX${b.accountLast4}`,
      narration: `Opening balance for bank ${b.label} (XXXX${b.accountLast4})`,
      lines: [
        {
          accountId: b.ledgerAccount.id,
          accountCode: b.ledgerAccount.code,
          accountName: b.ledgerAccount.name,
          partyId: null,
          debit: formatMoney(bankDr),
          credit: formatMoney(bankCr),
        },
        {
          accountId: openingEquityAcc.id,
          accountCode: openingEquityAcc.code,
          accountName: openingEquityAcc.name,
          partyId: null,
          debit: formatMoney(eqDr),
          credit: formatMoney(eqCr),
        },
      ],
    });
  }

  // 3. Extra ledger opening lines (cash, stock, capital, fixed assets, etc.)
  if (Array.isArray(extraLines) && extraLines.length > 0) {
    let extraDrSum = new Decimal(0);
    let extraCrSum = new Decimal(0);
    const extraResolved = [];

    for (let i = 0; i < extraLines.length; i++) {
      const raw = extraLines[i] || {};
      const acc = raw.accountId
        ? await resolveAccountById(tx, raw.accountId)
        : raw.accountCode
          ? await resolveAccountByCode(tx, raw.accountCode)
          : null;
      if (!acc) {
        problems.push({ source: 'extraLines', index: i, message: `Line ${i + 1}: accountId or accountCode required` });
        continue;
      }
      if (!acc.isActive) {
        problems.push({ source: 'extraLines', index: i, message: `Line ${i + 1}: account ${acc.code} is inactive` });
        continue;
      }
      if (acc.id === openingEquityAcc.id) {
        problems.push({ source: 'extraLines', index: i, message: `Line ${i + 1}: cannot target 3999 directly in extraLines` });
        continue;
      }

      const d = parseMoneyStrict(raw.debit ?? '0', { allowZero: true, maxPlaces: 2 });
      const c = parseMoneyStrict(raw.credit ?? '0', { allowZero: true, maxPlaces: 2 });
      if (d === null || c === null || (!d.isZero() === !c.isZero())) {
        problems.push({ source: 'extraLines', index: i, message: `Line ${i + 1}: invalid debit/credit amount` });
        continue;
      }
      if ((acc.controlType === 'DEBTORS' || acc.controlType === 'CREDITORS') && !raw.partyId) {
        problems.push({ source: 'extraLines', index: i, message: `Line ${i + 1}: partyId required on control account ${acc.code}` });
        continue;
      }
      if (acc.controlType === 'NONE' && raw.partyId) {
        problems.push({ source: 'extraLines', index: i, message: `Line ${i + 1}: partyId not allowed on account ${acc.code}` });
        continue;
      }

      extraDrSum = extraDrSum.plus(d);
      extraCrSum = extraCrSum.plus(c);
      extraResolved.push({
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        partyId: raw.partyId || null,
        debit: formatMoney(d),
        credit: formatMoney(c),
        narration: raw.narration || `Opening balance — ${acc.name}`,
      });
    }

    if (extraResolved.length > 0 && problems.length === 0) {
      const netExtra = extraDrSum.minus(extraCrSum).toDecimalPlaces(2);
      const entryLines = [...extraResolved];

      if (!netExtra.isZero()) {
        // Offset against Opening Balance Equity (3999)
        const offsetDr = netExtra.lt(0) ? netExtra.abs() : new Decimal(0);
        const offsetCr = netExtra.gt(0) ? netExtra : new Decimal(0);
        equitySignedDr = equitySignedDr.plus(offsetDr).minus(offsetCr);

        entryLines.push({
          accountId: openingEquityAcc.id,
          accountCode: openingEquityAcc.code,
          accountName: openingEquityAcc.name,
          partyId: null,
          debit: formatMoney(offsetDr),
          credit: formatMoney(offsetCr),
          narration: 'Opening balance equity offset',
        });

        const entryTotal = extraDrSum.plus(offsetDr).toDecimalPlaces(2);
        totalDebit = totalDebit.plus(entryTotal);
        totalCredit = totalCredit.plus(entryTotal);
      } else {
        totalDebit = totalDebit.plus(extraDrSum);
        totalCredit = totalCredit.plus(extraCrSum);
      }

      entriesPlanned.push({
        postingKey: 'OPENING:EXTRA_LINES',
        entryDate: resolvedDate,
        voucherType: 'OPENING_BALANCE',
        sourceType: 'LEDGER_OPENING',
        sourceId: 'EXTRA_LINES',
        sourceNumber: 'OPN-LEDGER',
        narration: 'Opening balances for general ledger accounts',
        lines: entryLines,
      });
    }
  }

  return {
    openingDate: resolvedDate,
    financialYear: financialYear.label,
    alreadyPosted: Boolean(settings.openingBalancesPostedAt),
    openingBalancesPostedAt: settings.openingBalancesPostedAt,
    problems,
    entriesPlanned,
    totals: {
      totalDebit: formatMoney(totalDebit),
      totalCredit: formatMoney(totalCredit),
    },
    openingBalanceEquityResidual: formatSignedBalance(equitySignedDr, 'CR'),
  };
}

async function previewOpeningBalances(body = {}) {
  return prisma.$transaction((tx) => buildOpeningBalancePlan(tx, body), {
    isolationLevel: 'RepeatableRead',
    maxWait: 15000,
    timeout: 60000,
  });
}

async function postOpeningBalances(body = {}, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(928173)`;

    const settings = await tx.accountingSetting.findUnique({ where: { singletonKey: 'DEFAULT' } });
    if (!settings) {
      throw new AppError('INTERNAL', 'Accounting settings not initialized; run seed');
    }
    if (settings.openingBalancesPostedAt) {
      throw new AppError('ALREADY_POSTED', 'Opening balances have already been posted');
    }

    const plan = await buildOpeningBalancePlan(tx, body);
    if (plan.problems.length > 0) {
      throw new AppError('VALIDATION_ERROR', 'Opening balance preview found issues; fix before posting', null, null, {
        problems: plan.problems,
      });
    }

    const [opSetting, partyRows, preloadedPeriod] = await Promise.all([
      tx.appSetting.findUnique({ where: { key: 'operations' } }),
      tx.party.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, type: true, isActive: true },
      }),
      resolveOpenFinancialYearAndCheckLock(tx, plan.openingDate),
    ]);
    const fyStartMonth = opSetting?.value?.financialYearStartMonth || 4;
    const preloadedParties = new Map(partyRows.map((p) => [p.id, p]));

    const postedEntries = [];
    for (const item of plan.entriesPlanned) {
      const entry = await postEntry(
        tx,
        {
          postingKey: item.postingKey,
          entryDate: item.entryDate,
          voucherType: item.voucherType,
          sourceType: item.sourceType,
          sourceId: item.sourceId,
          sourceNumber: item.sourceNumber,
          narration: item.narration,
          lines: item.lines.map((l) => ({
            accountId: l.accountId,
            partyId: l.partyId || null,
            debit: l.debit,
            credit: l.credit,
            narration: l.narration || null,
          })),
          postedBy: actorUserId,
        },
        { isSystemCaller: true, ip, requestId, fyStartMonth, preloadedParties, preloadedPeriod }
      );
      postedEntries.push(entry);
    }

    const postedAt = new Date();
    await tx.accountingSetting.update({
      where: { id: settings.id },
      data: {
        openingBalancesPostedAt: postedAt,
        updatedById: actorUserId,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'OPENING_BALANCES_POSTED',
      entityType: 'accounting_settings',
      entityId: settings.id,
      after: {
        openingDate: plan.openingDate,
        postedCount: postedEntries.length,
        totals: plan.totals,
        openingBalanceEquityResidual: plan.openingBalanceEquityResidual,
      },
      ip,
      requestId,
    });

    return {
      openingDate: plan.openingDate,
      financialYear: plan.financialYear,
      openingBalancesPostedAt: postedAt,
      postedCount: postedEntries.length,
      totals: plan.totals,
      openingBalanceEquityResidual: plan.openingBalanceEquityResidual,
      entries: postedEntries,
    };
  }, { maxWait: 15000, timeout: 60000 });
}

module.exports = {
  previewOpeningBalances,
  postOpeningBalances,
};
