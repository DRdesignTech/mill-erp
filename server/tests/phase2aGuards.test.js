const test = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateRunningBalanceFloor,
  assertCashAndBankNotNegativeOnAnyDate,
  findMatchingDuplicatePurchases,
  checkDuplicatePurchaseGuard,
  checkFreightLoadingRatio,
  checkLegalCashLimit,
} = require('../src/services/accounting/phase2aGuards');
const { prisma } = require('../src/lib/prisma');

test.after(async () => {
  await prisma.$disconnect();
});

test('Cash guard: blocks same-day, back-dated, and reversal entries making cash negative', () => {
  const dailyDeltas = [
    { entryDate: '2026-12-01', netDelta: '50000.00' },
    { entryDate: '2026-12-05', netDelta: '-40000.00' }, // closing = 10,000
    { entryDate: '2026-12-10', netDelta: '20000.00' },  // closing = 30,000
  ];

  // Same-day payment exceeds closing balance -> BLOCK
  const r1 = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-10', candidateDelta: '-35000.00', minAllowedBalance: '0.00' });
  assert.equal(r1.ok, false);
  assert.equal(r1.breachDate, '2026-12-10');
  assert.equal(r1.projectedBalance, '-5000.00');

  // Back-dated payment on Dec 02 looks OK on Dec 02 (35k), but makes Dec 05 negative (-5k) -> BLOCK
  const r2 = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-02', candidateDelta: '-15000.00', minAllowedBalance: '0.00' });
  assert.equal(r2.ok, false);
  assert.equal(r2.breachDate, '2026-12-05');
  assert.equal(r2.projectedBalance, '-5000.00');

  // Reversing a receipt on Dec 01 (delta -45k) makes Dec 05 negative -> BLOCK
  const r3 = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-01', candidateDelta: '-45000.00', minAllowedBalance: '0.00' });
  assert.equal(r3.ok, false);
  assert.equal(r3.breachDate, '2026-12-05');

  // Within balance -> ALLOW
  const r4 = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-02', candidateDelta: '-5000.00', minAllowedBalance: '0.00' });
  assert.equal(r4.ok, true);
});

test('Bank guard: blocks negative bank unless overdraft limit is configured', () => {
  const dailyDeltas = [{ entryDate: '2026-12-01', netDelta: '10000.00' }];

  // No OD limit (floor 0) -> BLOCK -15,000
  const noOd = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-02', candidateDelta: '-15000.00', minAllowedBalance: '0.00' });
  assert.equal(noOd.ok, false);

  // OD limit 10,000 (floor -10,000) -> ALLOW -15,000 (closing -5,000)
  const withOd = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-02', candidateDelta: '-15000.00', minAllowedBalance: '-10000.00' });
  assert.equal(withOd.ok, true);
  assert.equal(withOd.projectedBalance, '-5000.00');

  // OD limit 10,000 -> BLOCK -25,000 (closing -15,000)
  const overOd = evaluateRunningBalanceFloor({ dailyDeltas, candidateDate: '2026-12-02', candidateDelta: '-25000.00', minAllowedBalance: '-10000.00' });
  assert.equal(overOd.ok, false);
});

test('Duplicate purchase guard: detects same amount & charges across different vendors within 3 days', async () => {
  const matches = findMatchingDuplicatePurchases({
    candidates: [
      { id: '1', netPayable: '5033295.00', charges: [{ amount: '68915.00', direction: 'ADD' }] },
      { id: '2', netPayable: '5033295.00', charges: [{ amount: '10000.00', direction: 'ADD' }] },
    ],
    targetAmount: '5033295.00',
    targetCharges: '68915.00',
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, '1');

  // Live DB read-only check: PUR/26-27/0017 & 0019 (50,33,295.00, charges 68,915.00) must require a reason
  await assert.rejects(
    () =>
      checkDuplicatePurchaseGuard(prisma, {
        purchaseDate: '2026-12-22',
        netPayable: '5033295.00',
        totalCharges: '68915.00',
        duplicateReason: '',
        settings: { duplicatePurchaseWindowDays: 3 },
      }),
    (err) => err.code === 'DUPLICATE_PURCHASE_REASON_REQUIRED'
  );

  // Providing a typed reason allows it with a warning
  const allowed = await checkDuplicatePurchaseGuard(prisma, {
    purchaseDate: '2026-12-22',
    netPayable: '5033295.00',
    totalCharges: '68915.00',
    duplicateReason: 'Second separate truckload received from mandi',
    settings: { duplicatePurchaseWindowDays: 3 },
  });
  assert.equal(allowed.warnings.length, 1);
});

test('Freight + loading warning flags INV/26-27/0007 style high recovery (>20%)', () => {
  const warn = checkFreightLoadingRatio({
    goodsSubtotal: '76500.00',
    freightAndLoadingAmount: '187500.00',
    maxPercent: 20,
  });
  assert.ok(warn);
  assert.equal(warn.code, 'FREIGHT_LOADING_HIGH');
  assert.equal(warn.percent, '245.10');

  const ok = checkFreightLoadingRatio({
    goodsSubtotal: '100000.00',
    freightAndLoadingAmount: '15000.00',
    maxPercent: 20,
  });
  assert.equal(ok, null);
});

test('Legal cash limits warn above configurable thresholds and ignore bank modes', () => {
  const payWarn = checkLegalCashLimit({
    mode: 'CASH',
    amount: '15000.00',
    direction: 'OUT',
    settings: { cashPaymentDailyLimit: 10000, cashReceiptTxnLimit: 200000 },
  });
  assert.ok(payWarn);
  assert.equal(payWarn.code, 'CASH_PAYMENT_LIMIT_EXCEEDED');

  const recWarn = checkLegalCashLimit({
    mode: 'CASH',
    amount: '250000.00',
    direction: 'IN',
    settings: { cashPaymentDailyLimit: 10000, cashReceiptTxnLimit: 200000 },
  });
  assert.ok(recWarn);
  assert.equal(recWarn.code, 'CASH_RECEIPT_LIMIT_EXCEEDED');

  const bankOk = checkLegalCashLimit({
    mode: 'RTGS',
    amount: '5000000.00',
    direction: 'OUT',
    settings: { cashPaymentDailyLimit: 10000, cashReceiptTxnLimit: 200000 },
  });
  assert.equal(bankOk, null);

  // Per-party, per-day cumulative total: 6,000 prior + 6,000 new = 12,000 > 10,000 -> WARN
  const cumPayWarn = checkLegalCashLimit({
    mode: 'CASH',
    amount: '6000.00',
    priorSameDayAmount: '6000.00',
    direction: 'OUT',
    settings: { cashPaymentDailyLimit: 10000 },
  });
  assert.ok(cumPayWarn);
  assert.equal(cumPayWarn.cumulative, '12000.00');

  // Transporter daily limit (35,000 default, CA to confirm)
  assert.equal(
    checkLegalCashLimit({
      mode: 'CASH',
      amount: '25000.00',
      direction: 'OUT',
      partyType: 'TRANSPORTER',
      settings: { cashPaymentDailyLimit: 10000, cashPaymentDailyLimitTransporter: 35000 },
    }),
    null
  );
  const trnWarn = checkLegalCashLimit({
    mode: 'CASH',
    amount: '40000.00',
    direction: 'OUT',
    partyType: 'TRANSPORTER',
    settings: { cashPaymentDailyLimit: 10000, cashPaymentDailyLimitTransporter: 35000 },
  });
  assert.ok(trnWarn);
  assert.equal(trnWarn.code, 'CASH_PAYMENT_LIMIT_EXCEEDED');

  // Per-party, per-day cumulative receipts: 1,20,000 + 1,20,000 = 2,40,000 >= 2,00,000 -> WARN
  const cumRecWarn = checkLegalCashLimit({
    mode: 'CASH',
    amount: '120000.00',
    priorSameDayAmount: '120000.00',
    direction: 'IN',
    settings: { cashReceiptTxnLimit: 200000 },
  });
  assert.ok(cumRecWarn);
  assert.equal(cumRecWarn.cumulative, '240000.00');
});

test('Already-negative balance: inflows allowed, further outflows blocked + FOR UPDATE lock acquired', async () => {
  const lockedIds = [];
  const fakeTx = {
    $executeRaw: async (strings, ...values) => {
      const sql = strings.join('?');
      if (sql.includes('FOR UPDATE')) lockedIds.push(values[0]);
      return 1;
    },
    account: {
      findMany: async () => [{ id: 'acc-cash', code: '1001', name: 'Cash in Hand', group: { code: 'CASH' } }],
    },
    $queryRaw: async () => [{ entry_date: '2026-12-20', net_delta: '-50000.00' }],
    appSetting: { findUnique: async () => null },
  };

  // Inflow (+10,000) to already-negative (-50,000 -> -40,000) MUST BE ALLOWED
  await assert.doesNotReject(() =>
    assertCashAndBankNotNegativeOnAnyDate(fakeTx, {
      entryDate: '2026-12-24',
      resolvedLines: [{ accountId: 'acc-cash', debit: '10000.00', credit: '0.00' }],
      settings: { blockNegativeCash: true, blockNegativeBank: true },
    })
  );

  // Outflow (-5,000) from already-negative (-50,000 -> -55,000) MUST BE BLOCKED and lock row first
  await assert.rejects(
    () =>
      assertCashAndBankNotNegativeOnAnyDate(fakeTx, {
        entryDate: '2026-12-24',
        resolvedLines: [{ accountId: 'acc-cash', debit: '0.00', credit: '5000.00' }],
        settings: { blockNegativeCash: true, blockNegativeBank: true },
      }),
    (err) => err.code === 'NEGATIVE_CASH_BLOCKED'
  );
  assert.deepEqual(lockedIds, ['acc-cash', 'acc-cash'], 'Must lock account row FOR UPDATE to prevent race conditions');
});

test('Cancelled purchases are excluded from duplicate check', async () => {
  const capturedWhere = [];
  const fakeTx = {
    purchase: {
      findMany: async (args) => {
        capturedWhere.push(args.where);
        return [];
      },
    },
  };
  const res = await checkDuplicatePurchaseGuard(fakeTx, {
    purchaseDate: '2026-12-22',
    netPayable: '5033295.00',
    totalCharges: '68915.00',
    settings: { duplicatePurchaseWindowDays: 3 },
  });
  assert.deepEqual(res.warnings, []);
  assert.deepEqual(capturedWhere[0].status, { not: 'CANCELLED' });
});
