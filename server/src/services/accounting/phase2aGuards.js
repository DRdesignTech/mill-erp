const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate } = require('../../utils/dates');

const ZERO = new Decimal(0);

async function loadFinanceGuardSettings(tx) {
  const row = await tx.appSetting.findUnique({ where: { key: 'finance' } });
  return {
    ...DEFAULT_SETTINGS.finance,
    ...(row?.value || {}),
  };
}

/**
 * Pure date-by-date balance evaluator (unit-testable without DB!).
 * Checks whether adding `candidateDelta` on `candidateDate` makes the running
 * closing balance drop below `minAllowedBalance` on ANY date >= candidateDate.
 */
function evaluateRunningBalanceFloor({ dailyDeltas, candidateDate, candidateDelta, minAllowedBalance = ZERO }) {
  const map = new Map();
  let priorOpening = ZERO;

  for (const row of dailyDeltas || []) {
    const dt = String(row.entryDate).slice(0, 10);
    const net = toDecimal(row.netDelta || 0).toDecimalPlaces(2);
    if (dt < candidateDate) {
      priorOpening = priorOpening.plus(net);
    } else {
      map.set(dt, (map.get(dt) || ZERO).plus(net));
    }
  }

  // Apply candidate entry on candidateDate
  map.set(candidateDate, (map.get(candidateDate) || ZERO).plus(toDecimal(candidateDelta || 0).toDecimalPlaces(2)));

  const dates = [...map.keys()].sort();
  let running = priorOpening;
  const floor = toDecimal(minAllowedBalance || 0).toDecimalPlaces(2);

  for (const dt of dates) {
    running = running.plus(map.get(dt)).toDecimalPlaces(2);
    if (running.lt(floor)) {
      return {
        ok: false,
        breachDate: dt,
        projectedBalance: formatMoney(running),
        minAllowedBalance: formatMoney(floor),
      };
    }
  }

  return { ok: true, breachDate: null, projectedBalance: formatMoney(running), minAllowedBalance: formatMoney(floor) };
}

/**
 * Blocks any journal entry (including back-dated entries & reversals) that makes
 * Cash in Hand (1001) negative on ANY date, or makes a BANK account drop below
 * its configured overdraft limit on ANY date.
 */
async function assertCashAndBankNotNegativeOnAnyDate(tx, { entryDate, resolvedLines, settings }) {
  const cfg = settings || (await loadFinanceGuardSettings(tx));
  const blockCash = cfg.blockNegativeCash !== false;
  const blockBank = cfg.blockNegativeBank !== false;
  if (!blockCash && !blockBank) return;

  const odLimits = cfg.bankOverdraftLimits && typeof cfg.bankOverdraftLimits === 'object' ? cfg.bankOverdraftLimits : {};
  const entryDateStr = typeof entryDate === 'string' ? entryDate.slice(0, 10) : formatCalendarDate(entryDate);

  // Group net delta by accountId for affected lines
  const netByAcc = new Map();
  for (const l of resolvedLines || []) {
    const net = toDecimal(l.debit || 0).minus(toDecimal(l.credit || 0)).toDecimalPlaces(2);
    if (net.isZero()) continue;
    netByAcc.set(l.accountId, (netByAcc.get(l.accountId) || ZERO).plus(net));
  }
  if (netByAcc.size === 0) return;

  // Lock affected accounts in deterministic UUID order to prevent concurrent race conditions
  const accIds = [...netByAcc.keys()].sort();
  for (const id of accIds) {
    await tx.$executeRaw`SELECT "id" FROM "accounts" WHERE "id" = ${id}::uuid FOR UPDATE`;
  }
  const accounts = await tx.account.findMany({
    where: { id: { in: accIds } },
    select: { id: true, code: true, name: true, group: { select: { code: true } } },
  });

  for (const acc of accounts) {
    const isCash = acc.code === '1001';
    const isBank = acc.group?.code === 'BANK';
    if (!isCash && !isBank) continue;
    if (isCash && !blockCash) continue;
    if (isBank && !blockBank) continue;

    const candidateDelta = netByAcc.get(acc.id);
    // Only check if this entry reduces the cash/bank account balance
    if (!candidateDelta.lt(0)) continue;

    const rows = await tx.$queryRaw`
      SELECT
        je."entry_date"::text AS entry_date,
        COALESCE(SUM(jl."debit" - jl."credit"), 0)::text AS net_delta
      FROM "journal_lines" jl
      JOIN "journal_entries" je ON je."id" = jl."entry_id"
      WHERE jl."account_id" = ${acc.id}::uuid
      GROUP BY je."entry_date"
      ORDER BY je."entry_date" ASC
    `;

    const odLimit = isBank ? toDecimal(odLimits[acc.code] || 0).abs() : ZERO;
    const minAllowed = odLimit.neg();

    const result = evaluateRunningBalanceFloor({
      dailyDeltas: rows.map((r) => ({ entryDate: r.entry_date, netDelta: r.net_delta })),
      candidateDate: entryDateStr,
      candidateDelta,
      minAllowedBalance: minAllowed,
    });

    if (!result.ok) {
      if (isCash) {
        throw new AppError(
          'NEGATIVE_CASH_BLOCKED',
          `Blocked: Cash in Hand (${acc.code}) would become negative (Rs. ${result.projectedBalance}) on ${result.breachDate}.`,
          null,
          null,
          result
        );
      }
      throw new AppError(
        'NEGATIVE_BANK_BLOCKED',
        `Blocked: Bank account ${acc.code} (${acc.name}) would drop to Rs. ${result.projectedBalance} on ${result.breachDate}, below allowed overdraft limit (Rs. ${formatMoney(odLimit)}).`,
        null,
        null,
        result
      );
    }
  }
}

/**
 * Pure helper to compare candidate purchase against existing purchases for duplicates.
 */
function findMatchingDuplicatePurchases({ candidates, targetAmount, targetCharges }) {
  const amtD = toDecimal(targetAmount || 0).toDecimalPlaces(2);
  const chgD = toDecimal(targetCharges || 0).toDecimalPlaces(2);

  return (candidates || []).filter((p) => {
    const pAmt = toDecimal(p.netPayable || 0).toDecimalPlaces(2);
    const pChg = (p.charges || []).reduce(
      (s, c) => s.plus(c.direction === 'DEDUCT' ? toDecimal(c.amount).neg() : toDecimal(c.amount)),
      ZERO
    ).toDecimalPlaces(2);
    return pAmt.equals(amtD) && pChg.equals(chgD);
  });
}

/**
 * Phase 2A Guard #2: Duplicate purchase warning (same amount & charges within N days, ANY vendor).
 * Requires a typed reason (>= 5 chars) to proceed.
 */
async function checkDuplicatePurchaseGuard(tx, { purchaseDate, netPayable, totalCharges, excludePurchaseId = null, duplicateReason = '', settings }) {
  const cfg = settings || (await loadFinanceGuardSettings(tx));
  const windowDays = Math.max(0, Number(cfg.duplicatePurchaseWindowDays ?? 3));
  const dateStr = typeof purchaseDate === 'string' ? purchaseDate.slice(0, 10) : formatCalendarDate(purchaseDate);
  const baseDate = parseCalendarDate(dateStr);
  if (!baseDate) return { warnings: [] };

  const fromDt = new Date(baseDate.getTime() - windowDays * 86400000);
  const toDt = new Date(baseDate.getTime() + windowDays * 86400000);

  const candidates = await tx.purchase.findMany({
    where: {
      status: { not: 'CANCELLED' },
      purchaseDate: { gte: fromDt, lte: toDt },
      ...(excludePurchaseId ? { id: { not: excludePurchaseId } } : {}),
    },
    select: {
      id: true,
      voucherNumber: true,
      purchaseDate: true,
      netPayable: true,
      vendor: { select: { name: true } },
      charges: { select: { amount: true, direction: true } },
    },
  });

  const matches = findMatchingDuplicatePurchases({
    candidates,
    targetAmount: netPayable,
    targetCharges: totalCharges,
  });

  if (matches.length === 0) return { warnings: [] };

  const summaryList = matches
    .map((m) => `${m.voucherNumber || m.id} (${m.vendor?.name || 'Vendor'}, ${formatCalendarDate(m.purchaseDate)})`)
    .join(', ');

  const reason = String(duplicateReason || '').trim();
  if (reason.length < 5) {
    throw new AppError(
      'DUPLICATE_PURCHASE_REASON_REQUIRED',
      `Possible duplicate purchase: same amount (Rs. ${formatMoney(netPayable)}) and charges (Rs. ${formatMoney(totalCharges)}) found within ${windowDays} day(s): ${summaryList}. Enter a reason (min 5 characters) to save.`,
      [{ field: 'duplicateReason', message: 'Typed reason required to save a suspected duplicate purchase' }],
      null,
      { matches: matches.map((m) => ({ id: m.id, voucherNumber: m.voucherNumber, vendorName: m.vendor?.name, date: formatCalendarDate(m.purchaseDate) })) }
    );
  }

  return {
    warnings: [
      {
        code: 'DUPLICATE_PURCHASE_ACKNOWLEDGED',
        message: `Saved with reason "${reason}" despite matching bill(s): ${summaryList}`,
      },
    ],
  };
}

/**
 * Phase 2A Guard #3: Warn when freight + loading recovered exceeds configured % of goods value.
 */
function checkFreightLoadingRatio({ goodsSubtotal, freightAndLoadingAmount, maxPercent = 20 }) {
  const goods = toDecimal(goodsSubtotal || 0).toDecimalPlaces(2);
  const fl = toDecimal(freightAndLoadingAmount || 0).toDecimalPlaces(2);
  const limitPct = toDecimal(maxPercent ?? 20);
  if (goods.lte(0) || fl.lte(0)) return null;

  const pct = fl.times(100).dividedBy(goods).toDecimalPlaces(2);
  if (pct.gt(limitPct)) {
    return {
      code: 'FREIGHT_LOADING_HIGH',
      severity: 'warning',
      message: `Freight + loading recovered (Rs. ${formatMoney(fl)}) is ${pct.toFixed(2)}% of goods value (Rs. ${formatMoney(goods)}), above the ${limitPct.toFixed(0)}% threshold.`,
      percent: pct.toFixed(2),
      limitPercent: limitPct.toFixed(2),
    };
  }
  return null;
}

/**
 * Phase 2A Guard #4 (pure check): Warn on cash payments/receipts above legal limits.
 * When `priorSameDayAmount` is supplied, totals all payments/receipts for that party on that day.
 */
function checkLegalCashLimit({ mode, amount, priorSameDayAmount = '0.00', direction = 'OUT', partyType = null, settings = {} }) {
  if (String(mode || '').toUpperCase() !== 'CASH') return null;
  const amt = toDecimal(amount || 0).toDecimalPlaces(2);
  const prior = toDecimal(priorSameDayAmount || 0).toDecimalPlaces(2);
  const cumulative = prior.plus(amt).toDecimalPlaces(2);
  const isTransporter = String(partyType || '').toUpperCase() === 'TRANSPORTER';

  const payLimit = toDecimal(
    isTransporter
      ? settings.cashPaymentDailyLimitTransporter ?? DEFAULT_SETTINGS.finance.cashPaymentDailyLimitTransporter ?? 35000
      : settings.cashPaymentDailyLimit ?? DEFAULT_SETTINGS.finance.cashPaymentDailyLimit
  );
  const recLimit = toDecimal(settings.cashReceiptTxnLimit ?? DEFAULT_SETTINGS.finance.cashReceiptTxnLimit);

  if (direction === 'OUT' && cumulative.gt(payLimit)) {
    const scopeNote = prior.gt(0) ? ` (today's party total: Rs. ${formatMoney(cumulative)})` : '';
    const refNote = isTransporter ? 'verify transporter Sec 40A(3) limit with CA' : 'verify Sec 40A(3) with CA';
    return {
      code: 'CASH_PAYMENT_LIMIT_EXCEEDED',
      severity: 'warning',
      message: `Cash payment Rs. ${formatMoney(amt)}${scopeNote} exceeds configured daily limit of Rs. ${formatMoney(payLimit)} (${refNote}).`,
      limit: formatMoney(payLimit),
      cumulative: formatMoney(cumulative),
      priorSameDay: formatMoney(prior),
    };
  }
  if (direction === 'IN' && cumulative.gte(recLimit)) {
    const scopeNote = prior.gt(0) ? ` (today's party total: Rs. ${formatMoney(cumulative)})` : '';
    return {
      code: 'CASH_RECEIPT_LIMIT_EXCEEDED',
      severity: 'warning',
      message: `Cash receipt Rs. ${formatMoney(amt)}${scopeNote} meets/exceeds configured daily limit of Rs. ${formatMoney(recLimit)} (verify Sec 269ST with CA).`,
      limit: formatMoney(recLimit),
      cumulative: formatMoney(cumulative),
      priorSameDay: formatMoney(prior),
    };
  }
  return null;
}

/**
 * DB-backed per-party, per-day cash limit check.
 * Sums all non-cancelled/non-rejected CASH vouchers for the same party & date.
 */
async function checkDailyCashLimitInTx(tx, { mode, amount, direction = 'OUT', partyId, partyType = null, voucherDate, excludeId = null, settings = {} }) {
  if (String(mode || '').toUpperCase() !== 'CASH' || !partyId || !voucherDate) return null;
  const dateObj = typeof voucherDate === 'string' ? parseCalendarDate(voucherDate.slice(0, 10)) : voucherDate;
  if (!dateObj) return null;

  let prior = ZERO;
  if (direction === 'OUT') {
    const agg = await tx.payment.aggregate({
      where: {
        partyId,
        paymentDate: dateObj,
        paymentMode: 'CASH',
        status: { notIn: ['CANCELLED', 'REJECTED'] },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      _sum: { amount: true },
    });
    prior = toDecimal(agg._sum.amount || 0);
  } else {
    const agg = await tx.receipt.aggregate({
      where: {
        customerId: partyId,
        receiptDate: dateObj,
        paymentMode: 'CASH',
        status: { notIn: ['CANCELLED', 'REJECTED'] },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      _sum: { receivedAmount: true },
    });
    prior = toDecimal(agg._sum.receivedAmount || 0);
  }

  return checkLegalCashLimit({
    mode,
    amount,
    priorSameDayAmount: formatMoney(prior),
    direction,
    partyType,
    settings,
  });
}

module.exports = {
  loadFinanceGuardSettings,
  evaluateRunningBalanceFloor,
  assertCashAndBankNotNegativeOnAnyDate,
  findMatchingDuplicatePurchases,
  checkDuplicatePurchaseGuard,
  checkFreightLoadingRatio,
  checkLegalCashLimit,
  checkDailyCashLimitInTx,
};
