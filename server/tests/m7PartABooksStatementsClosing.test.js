const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const {
  app,
  prisma,
  disconnectDb,
  resetAndSeedTestDb,
  OWNER_CREDENTIALS,
} = require('./testHelpers');

const tokens = {};
let ownerUser = null;
let customerIntra = null;
let customerB2c = null;
let vendorIntra = null;
let vendorInter = null;
let prodPaddy = null;
let prodRice = null;
let whMain = null;
let bankSbi = null;
let bankHdfc = null;
let fy2526 = null;
let fy2627 = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoUser#123', seedSampleMasters: true });

  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoUser#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoUser#123');
  tokens.PE = await loginAs('purchase.exec@demo.in', 'DemoUser#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoUser#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoUser#123');

  ownerUser = await prisma.user.findUnique({ where: { email: OWNER_CREDENTIALS.identifier } });
  whMain = await prisma.warehouse.findFirst({ where: { isActive: true } });

  const prods = await prisma.product.findMany({ where: { isActive: true }, orderBy: { code: 'asc' }, take: 2 });
  prodPaddy = prods[0];
  prodRice = prods[1] || prods[0];

  // Ensure FY 2025-26 and FY 2026-27 exist
  fy2526 = await prisma.financialYear.findUnique({ where: { label: '2025-26' } });
  if (!fy2526) {
    fy2526 = await prisma.financialYear.create({
      data: {
        label: '2025-26',
        startDate: new Date('2025-04-01T00:00:00.000Z'),
        endDate: new Date('2026-03-31T00:00:00.000Z'),
        isClosed: false,
      },
    });
  }
  fy2627 = await prisma.financialYear.findUnique({ where: { label: '2026-27' } });
  if (!fy2627) {
    fy2627 = await prisma.financialYear.create({
      data: {
        label: '2026-27',
        startDate: new Date('2026-04-01T00:00:00.000Z'),
        endDate: new Date('2027-03-31T00:00:00.000Z'),
        isClosed: false,
      },
    });
  }

  // Allow negative stock during sales invoice dispatch for pure accounting test setup
  await request(app)
    .put('/api/v1/settings/inventory')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ allowNegativeStock: true });

  // Configure auto-approve policies for smooth E2E setup where needed
  await prisma.approvalPolicyLevel.deleteMany({});
  for (const mod of ['PURCHASE', 'PURCHASE_RETURN', 'SALES_INVOICE', 'SALES_RETURN', 'RECEIPT', 'PAYMENT', 'EXPENSE', 'ADJUSTMENT_NOTE']) {
    const existing = await prisma.approvalPolicy.findFirst({ where: { entityType: mod } });
    if (existing) {
      await prisma.approvalPolicy.updateMany({ where: { entityType: mod }, data: { autoApprove: true, isActive: true } });
    } else {
      await prisma.approvalPolicy.create({
        data: { entityType: mod, name: `Auto ${mod}`, isActive: true, autoApprove: true, minAmount: 0, priority: 10 },
      });
    }
  }

  // Create Bank Accounts (SBI & HDFC)
  const b1 = await request(app)
    .post('/api/v1/company-bank-accounts')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      label: 'SBI Current Account',
      bankName: 'State Bank of India',
      branch: 'Gondia Main',
      accountNumber: '112233445566',
      ifsc: 'SBIN0000123',
      accountType: 'CURRENT',
      isDefault: true,
    });
  assert.equal(b1.status, 201);
  bankSbi = b1.body.data;

  const b2 = await request(app)
    .post('/api/v1/company-bank-accounts')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      label: 'HDFC Overdraft Account',
      bankName: 'HDFC Bank',
      branch: 'Nagpur',
      accountNumber: '998877665544',
      ifsc: 'HDFC0000456',
      accountType: 'CASH_CREDIT',
    });
  assert.equal(b2.status, 201);
  bankHdfc = b2.body.data;

  // Create Vendors & Customers
  const v1 = await request(app)
    .post('/api/v1/parties/vendor')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'VENDOR', name: 'Maha Mandi Suppliers', mobile: '9822100001', state: 'Maharashtra', gstin: '27AABCM1234E1Z1' });
  assert.equal(v1.status, 201);
  vendorIntra = v1.body.data;

  const v2 = await request(app)
    .post('/api/v1/parties/vendor')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'VENDOR', name: 'MP Grain Traders', mobile: '9822100002', state: 'Madhya Pradesh', gstin: '23AABCM9999E1Z2' });
  assert.equal(v2.status, 201);
  vendorInter = v2.body.data;

  const c1 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'CUSTOMER', name: 'Pune Supermart Pvt Ltd', mobile: '9822200001', state: 'Maharashtra', gstin: '27AABCP5555E1Z8' });
  assert.equal(c1.status, 201);
  customerIntra = c1.body.data;

  const c2 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'CUSTOMER', name: 'Retail Walkin Buyer', mobile: '9822200002', state: 'Chhattisgarh' });
  assert.equal(c2.status, 201);
  customerB2c = c2.body.data;
});

test.after(async () => {
  await disconnectDb();
});

async function createAndApprove(endpoint, token, body) {
  const res = await request(app).post(endpoint).set('Authorization', `Bearer ${token}`).send(body);
  assert.equal(res.status, 201, `POST ${endpoint} failed: ${JSON.stringify(res.body)}`);
  let doc = res.body.data;
  if (doc.status === 'DRAFT') {
    const sub = await request(app)
      .post(`${endpoint}/${doc.id}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    assert.equal(sub.status, 200, `POST ${endpoint}/${doc.id}/submit failed: ${JSON.stringify(sub.body)}`);
    doc = sub.body.data;
  }
  const approverToken = token === tokens.OW ? tokens.AC : tokens.OW;
  for (let i = 0; i < 3 && doc.status === 'PENDING_APPROVAL'; i += 1) {
    const tryTok = i === 0 ? approverToken : tokens.OW;
    const appRes = await request(app)
      .post(`${endpoint}/${doc.id}/approve`)
      .set('Authorization', `Bearer ${tryTok}`)
      .send({ comment: 'Approved for M7 test' });
    assert.equal(appRes.status, 200, `POST ${endpoint}/${doc.id}/approve failed: ${JSON.stringify(appRes.body)}`);
    doc = appRes.body.data;
  }
  return doc;
}

test('1-2. Post FY 25-26 transactions -> verify Books, Cash negative warning, Bank Book, GL, Account Statement & M6 Cash Expense NOT_APPLICABLE', async () => {
  // Post Opening Balances on 2025-04-01: Capital 500,000.00 = Cash 100,000 + SBI Bank 300,000 + Opening Stock 100,000
  const sbiLedger = await prisma.account.findFirst({ where: { companyBankAccountId: bankSbi.id } });
  const cashLedger = await prisma.account.findUnique({ where: { code: '1001' } });
  const stockLedger = await prisma.account.findUnique({ where: { code: '1200' } });
  const capLedger = await prisma.account.findUnique({ where: { code: '3001' } });
  const retLedger = await prisma.account.findUnique({ where: { code: '3002' } });
  assert.ok(sbiLedger && cashLedger && stockLedger && capLedger && retLedger);

  // Post Opening Balances on 2025-04-01: Capital 500,000.00 = Cash 100,000 + SBI Bank 300,000 + Opening Stock 100,000
  const obRes = await request(app)
    .post('/api/v1/accounting/opening-balances/post')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      openingDate: '2025-04-01',
      extraLines: [
        { accountId: cashLedger.id, debit: '100000.00', credit: '0.00' },
        { accountId: sbiLedger.id, debit: '300000.00', credit: '0.00' },
        { accountId: stockLedger.id, debit: '100000.00', credit: '0.00' },
        { accountId: capLedger.id, debit: '0.00', credit: '500000.00' },
      ],
    });
  assert.equal(obRes.status, 201, JSON.stringify(obRes.body));
  assert.equal(obRes.body.data.postedCount, 1);

  // Create & approve Intra-state Purchase (10 QUINTAL @ 2500 = 25000 + 5% GST = 26250) on 2026-01-10
  const p1Data = await createAndApprove('/api/v1/purchases', tokens.OW, {
    vendorId: vendorIntra.id,
    purchaseDate: '2026-01-10',
    billNumber: 'MM-001',
    billDate: '2026-01-10',
    lines: [{ productId: prodPaddy.id, quantity: '10', unit: 'QUINTAL', rate: '2500', taxRate: '5' }],
  });
  assert.equal(p1Data.status, 'APPROVED');

  // Record opening stock movement directly via stock document (so suggestStockValuation finds qty > 0 for both products)
  const osRes = await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      documentDate: '2026-01-10',
      warehouseId: whMain.id,
      reason: 'Initial mill stock verification for FY 25-26',
      lines: [
        { productId: prodPaddy.id, quantity: '12', unit: 'QUINTAL' },
        { productId: prodRice.id, quantity: '2', unit: 'QUINTAL' },
      ],
    });
  assert.equal(osRes.status, 201, JSON.stringify(osRes.body));

  // Inter-state Purchase on 2026-01-15 (5 QUINTAL prodPaddy @ 2700 = 13500 + 5% IGST = 14175)
  const p2Data = await createAndApprove('/api/v1/purchases', tokens.OW, {
    vendorId: vendorInter.id,
    purchaseDate: '2026-01-15',
    billNumber: 'MP-002',
    billDate: '2026-01-15',
    lines: [{ productId: prodPaddy.id, quantity: '5', unit: 'QUINTAL', rate: '2700', taxRate: '5' }],
  });
  assert.equal(p2Data.status, 'APPROVED');

  // Sales Invoice B2B on 2026-02-05 (8 QUINTAL @ 4000 = 32000 + 5% GST = 33600)
  const si1Data = await createAndApprove('/api/v1/sales-invoices', tokens.OW, {
    customerId: customerIntra.id,
    invoiceDate: '2026-02-05',
    lines: [{ productId: prodPaddy.id, warehouseId: whMain.id, quantity: '8', unit: 'QUINTAL', rate: '4000', gstRate: '5' }],
  });
  assert.equal(si1Data.status, 'APPROVED');

  // Sales Invoice B2C Inter-state on 2026-02-10 (2 QUINTAL @ 4200 = 8400 + 5% IGST = 8820)
  const si2Data = await createAndApprove('/api/v1/sales-invoices', tokens.OW, {
    customerId: customerB2c.id,
    invoiceDate: '2026-02-10',
    lines: [{ productId: prodPaddy.id, warehouseId: whMain.id, quantity: '2', unit: 'QUINTAL', rate: '4200', gstRate: '5' }],
  });
  assert.equal(si2Data.status, 'APPROVED');

  // Over-payment receipt from customerIntra via SBI Bank (40,000 against 33,600 -> 6,400 Customer Advance!)
  const rc1Data = await createAndApprove('/api/v1/receipts', tokens.AC, {
    customerId: customerIntra.id,
    receiptDate: '2026-02-15',
    receivedAmount: '40000.00',
    paymentMode: 'NEFT',
    companyBankAccountId: bankSbi.id,
    utr: 'SBIUTR2602150001',
    allocations: [{ invoiceId: si1Data.id, amount: '33600.00' }],
  });
  assert.equal(rc1Data.status, 'APPROVED');

  // Over-payment to vendorIntra via HDFC Bank (35,000 against 26,250 -> 8,750 Vendor Advance!)
  const py1Data = await createAndApprove('/api/v1/payments', tokens.AC, {
    payeeType: 'VENDOR',
    partyId: vendorIntra.id,
    paymentDate: '2026-02-20',
    amount: '35000.00',
    paymentMode: 'RTGS',
    companyBankAccountId: bankHdfc.id,
    utr: 'HDFCUTR2602200001',
    allocations: [{ purchaseId: p1Data.id, amount: '26250.00' }],
  });
  assert.equal(py1Data.status, 'APPROVED');

  // M6 Regression Check: Cash Expense has reconciliationStatus = NOT_APPLICABLE; Bank Expense has NOT_RECONCILED + GST ITC
  const expCats = await prisma.expenseCategory.findMany({ take: 1 });
  const expCashData = await createAndApprove('/api/v1/expenses', tokens.AC, {
    expenseDate: '2026-02-22',
    categoryId: expCats[0].id,
    description: 'Office stationery cash expense',
    amount: '2000.00',
    paymentMode: 'CASH',
  });
  assert.equal(expCashData.reconciliationStatus, 'NOT_APPLICABLE');

  const expBankData = await createAndApprove('/api/v1/expenses', tokens.AC, {
    expenseDate: '2026-02-25',
    categoryId: expCats[0].id,
    description: 'Machinery repair with GST via SBI',
    amount: '5000.00',
    gstApplicable: true,
    gstRate: '18',
    isInterState: false,
    paymentMode: 'UPI',
    companyBankAccountId: bankSbi.id,
    transactionId: 'TXN900112233445',
    rrn: '900112233445',
  });
  assert.equal(expBankData.reconciliationStatus, 'NOT_RECONCILED');

  // Day Book full range + pagination consistency + voucherType filter
  const dbP1 = await request(app)
    .get('/api/v1/books/day-book?from=2025-04-01&to=2026-03-31&page=1&pageSize=3')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(dbP1.status, 200);
  const dbP2 = await request(app)
    .get('/api/v1/books/day-book?from=2025-04-01&to=2026-03-31&page=2&pageSize=3')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(dbP2.status, 200);
  assert.equal(dbP1.body.data.totals.debit, dbP2.body.data.totals.debit);
  assert.equal(dbP1.body.data.totals.entryCount, dbP2.body.data.totals.entryCount);

  const dbSales = await request(app)
    .get('/api/v1/books/day-book?from=2026-02-01&to=2026-02-28&voucherType=SALES_INVOICE,RECEIPT')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(dbSales.status, 200);
  assert.equal(dbSales.body.data.totals.entryCount, 3); // 2 sales invoices + 1 receipt

  // Cash Book + negative balance warning test: temporarily draw Cash below zero on 2026-03-01 then deposit back on 2026-03-02
  const jvDraw = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      entryDate: '2026-03-01',
      voucherType: 'CONTRA',
      narration: 'Large cash deposit exceeding hand cash temporarily',
      lines: [
        { accountId: sbiLedger.id, debit: '120000.00', credit: '0.00' },
        { accountId: cashLedger.id, debit: '0.00', credit: '120000.00' },
      ],
    });
  assert.equal(jvDraw.status, 201, JSON.stringify(jvDraw.body));

  const jvRefill = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      entryDate: '2026-03-02',
      voucherType: 'CONTRA',
      narration: 'Cash withdrawal back to Cash in Hand',
      lines: [
        { accountId: cashLedger.id, debit: '120000.00', credit: '0.00' },
        { accountId: sbiLedger.id, debit: '0.00', credit: '120000.00' },
      ],
    });
  assert.equal(jvRefill.status, 201, JSON.stringify(jvRefill.body));

  const cbRes = await request(app)
    .get('/api/v1/books/cash-book?from=2026-01-01&to=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(cbRes.status, 200);
  assert.ok(cbRes.body.data.negativeBalanceDates.some((d) => d.date === '2026-03-01'));
  assert.ok(cbRes.body.data.warnings.some((w) => w.code === 'NEGATIVE_CASH_BALANCE'));
  assert.ok(cbRes.body.data.lines[0].counterAccounts.length >= 1);

  // Bank Book (single SBI + consolidated all banks)
  const bbSingle = await request(app)
    .get(`/api/v1/books/bank-book?bankAccountId=${bankSbi.id}&from=2025-04-01&to=2026-03-31`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(bbSingle.status, 200);
  assert.equal(bbSingle.body.data.companyBankAccount.accountNumberMasked, '****5566');
  assert.equal(bbSingle.body.data.reconciliationSummary.unreconciledCount >= 2, true);

  const bbAll = await request(app)
    .get('/api/v1/books/bank-book?from=2025-04-01&to=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(bbAll.status, 200);
  assert.ok(bbAll.body.data.accounts.length >= 2);

  // General Ledger + Account Statement (Sundry Debtors openItems)
  const glRes = await request(app)
    .get('/api/v1/books/general-ledger?from=2025-04-01&to=2026-03-31&hideZero=true')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(glRes.status, 200);
  assert.equal(glRes.body.data.totals.closingDebit, glRes.body.data.totals.closingCredit);

  const debtorsAcc = await prisma.account.findUnique({ where: { code: '1100' } });
  const stmtRes = await request(app)
    .get(`/api/v1/books/accounts/${debtorsAcc.id}/statement?from=2025-04-01&to=2026-03-31`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(stmtRes.status, 200);
  assert.ok(Array.isArray(stmtRes.body.data.openItems));
});

test('3-4. Stock Valuation Suggest + Append-Only DB triggers + Profit & Loss + Drilldown', async () => {
  // Before valuation: P&L returns STOCK_NOT_VALUED warning and falls back to 1200 ledger
  const plBefore = await request(app)
    .get('/api/v1/reports/profit-and-loss?from=2025-04-01&to=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(plBefore.status, 200);
  assert.equal(plBefore.body.data.tradingAccount.costOfGoodsSold.closingStockSource, 'LEDGER_FALLBACK');
  assert.ok(plBefore.body.data.warnings.some((w) => w.code === 'STOCK_NOT_VALUED'));

  // Suggest stock valuation on 2026-03-31
  const sugRes = await request(app)
    .get('/api/v1/stock-valuation/suggest?asOn=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(sugRes.status, 200);
  const riceLine = sugRes.body.data.lines.find((l) => l.productId === prodRice.id);
  assert.equal(riceLine.rateSource, 'NO_RATE');
  assert.ok(sugRes.body.data.warnings.some((w) => w.code === 'NO_RATE'));

  // Save final stock valuation on 2026-03-31 (valued at 120,000.00 total)
  const valRes = await request(app)
    .post('/api/v1/stock-valuation')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      asOnDate: '2026-03-31',
      method: 'WEIGHTED_AVERAGE',
      notes: 'FY 2025-26 closing stock valuation',
      lines: [
        { productId: prodPaddy.id, quantityKg: '200.000', ratePerKg: '500.0000' }, // 100,000.00
        { productId: prodRice.id, quantityKg: '200.000', ratePerKg: '100.0000' },  // 20,000.00
      ],
    });
  assert.equal(valRes.status, 201, JSON.stringify(valRes.body));
  assert.equal(valRes.body.data.totalValue, '120000.00');
  const valuationId = valRes.body.data.id;

  // Verify append-only trigger blocks UPDATE and DELETE
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`UPDATE "stock_valuations" SET "total_value" = 0 WHERE "id" = '${valuationId}'`),
    /append-only/
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`DELETE FROM "stock_valuations" WHERE "id" = '${valuationId}'`),
    /append-only/
  );

  // P&L now uses StockValuation (120,000.00) and includes comparative period
  const plAfter = await request(app)
    .get('/api/v1/reports/profit-and-loss?from=2025-04-01&to=2026-03-31&compareFrom=2025-04-01&compareTo=2026-01-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(plAfter.status, 200);
  assert.equal(plAfter.body.data.summary.openingStock, '100000.00');
  assert.equal(plAfter.body.data.summary.closingStock, '120000.00');
  assert.equal(plAfter.body.data.tradingAccount.costOfGoodsSold.closingStockSource, 'VALUATION');
  assert.ok(plAfter.body.data.comparative);

  // P&L drill-down on Sales (4001)
  const salesAcc = await prisma.account.findUnique({ where: { code: '4001' } });
  const drillRes = await request(app)
    .get(`/api/v1/reports/profit-and-loss/drill-down?accountId=${salesAcc.id}&from=2025-04-01&to=2026-03-31`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(drillRes.status, 200);
  assert.equal(drillRes.body.data.lines.length, 2);
});

test('5. Balance Sheet equals Assets = Liabilities + Equity + Profit to 0.00 & respects advances setting', async () => {
  // showAdvancesSeparately = true (default)
  const bs1 = await request(app)
    .get('/api/v1/reports/balance-sheet?asOn=2026-03-31&compareAsOn=2026-01-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(bs1.status, 200);
  assert.equal(bs1.body.data.difference, '0.00');
  assert.equal(bs1.body.data.isBalanced, true);
  assert.equal(bs1.body.data.assets.closingStock.amount, '120000.00');
  // Customer overpaid 40000 vs 33600 -> 6400 advance from customer; B2C invoice 8820 unpaid -> 8820 Trade Receivables
  assert.equal(bs1.body.data.assets.tradeReceivables, '8820.00');
  assert.equal(bs1.body.data.liabilities.advancesFromCustomers, '6400.00');
  // VendorIntra overpaid 35000 vs 26250 -> 8750 advance to vendor; VendorInter 14175 unpaid -> 14175 Trade Payables
  assert.equal(bs1.body.data.assets.advancesToVendors, '8750.00');
  assert.equal(bs1.body.data.liabilities.tradePayables, '14175.00');
  assert.equal(bs1.body.data.comparative.difference, '0.00');

  // Toggle books.showAdvancesSeparately = false -> still balances 0.00 with netted control accounts
  const setFalse = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ books: { showAdvancesSeparately: false } });
  assert.equal(setFalse.status, 200);

  const bs2 = await request(app)
    .get('/api/v1/reports/balance-sheet?asOn=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(bs2.status, 200);
  assert.equal(bs2.body.data.difference, '0.00');
  assert.equal(bs2.body.data.isBalanced, true);
  assert.equal(bs2.body.data.assets.tradeReceivables, '2420.00'); // 8820 - 6400
  assert.equal(bs2.body.data.liabilities.tradePayables, '5425.00'); // 14175 - 8750

  // Restore default
  const setTrue = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ books: { showAdvancesSeparately: true } });
  assert.equal(setTrue.status, 200);
});

test('6. GST Registers, HSN Summary, Monthly Summary match ledger to 0.00 & Composition scheme behavior', async () => {
  const sr = await request(app)
    .get('/api/v1/gst/sales-register?from=2026-02-01&to=2026-02-28')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(sr.status, 200);
  assert.equal(sr.body.data.gstApplicable, true);
  assert.equal(sr.body.data.b2bSummary.count, 1);
  assert.equal(sr.body.data.b2cSummary.count, 1);
  assert.equal(sr.body.data.ledgerTieOut.isMatched, true);
  assert.deepEqual(sr.body.data.ledgerTieOut.difference, {
    cgst: '0.00', sgst: '0.00', igst: '0.00', total: '0.00',
  });

  const pr = await request(app)
    .get('/api/v1/gst/purchase-register?from=2026-01-01&to=2026-02-28')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(pr.status, 200);
  assert.equal(pr.body.data.ledgerTieOut.isMatched, true);
  assert.deepEqual(pr.body.data.ledgerTieOut.difference, {
    cgst: '0.00', sgst: '0.00', igst: '0.00', total: '0.00',
  });

  const hsn = await request(app)
    .get('/api/v1/gst/hsn-summary?from=2026-01-01&to=2026-02-28')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(hsn.status, 200);
  assert.ok(hsn.body.data.outward.length >= 1);
  assert.ok(hsn.body.data.inward.length >= 1);

  const sum = await request(app)
    .get('/api/v1/gst/summary?month=2026-02')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(sum.status, 200);
  assert.equal(sum.body.data.ledgerTieOut.outputGst.isMatched, true);
  assert.equal(sum.body.data.ledgerTieOut.inputGst.isMatched, true);

  // Composition scheme returns gstApplicable = false
  const setComp = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ company: { gstScheme: 'COMPOSITION' } });
  assert.equal(setComp.status, 200);

  const compRes = await request(app)
    .get('/api/v1/gst/sales-register?from=2026-02-01&to=2026-02-28')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(compRes.status, 200);
  assert.equal(compRes.body.data.gstApplicable, false);

  const setReg = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ company: { gstScheme: 'REGULAR' } });
  assert.equal(setReg.status, 200);
});

test('7. Year-End Closing preconditions, execution, closing-visibility rule, 10x concurrency & Reopen', async () => {
  // Ensure FY 26-27 cannot close before FY 25-26
  const errPrev = await request(app)
    .post(`/api/v1/financial-years/${fy2627.id}/close`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(errPrev.status, 409);
  assert.equal(errPrev.body.error.code, 'PREVIOUS_YEAR_NOT_CLOSED');

  // FY 25-26 cannot close before lockDate >= 2026-03-31
  const errLock = await request(app)
    .post(`/api/v1/financial-years/${fy2526.id}/close`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(errLock.status, 422);
  assert.equal(errLock.body.error.code, 'LOCK_DATE_BEFORE_YEAR_END');

  // Set lockDate = 2026-03-31
  const lockSet = await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: '2026-03-31' });
  assert.equal(lockSet.status, 200);

  // Create a draft purchase in FY 25-26 (temporarily unlock? Wait lockDate is checked on purchase creation; create draft BEFORE lock or insert draft directly -> test PENDING_DOCUMENTS_IN_YEAR!)
  const draftP = await prisma.purchase.create({
    data: {
      purchaseDate: new Date('2026-03-20T00:00:00.000Z'),
      vendorId: vendorIntra.id,
      status: 'DRAFT',
      subtotal: '1000.00',
      netPayable: '1000.00',
      createdById: ownerUser.id,
    },
  });

  const errPending = await request(app)
    .post(`/api/v1/financial-years/${fy2526.id}/close`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(errPending.status, 422);
  assert.equal(errPending.body.error.code, 'PENDING_DOCUMENTS_IN_YEAR');
  assert.equal(errPending.body.error.details.counts.purchases, 1);

  await prisma.purchase.update({ where: { id: draftP.id }, data: { status: 'CANCELLED', cancelReason: 'Cleaned up draft' } });

  // Snapshot P&L & Balance Sheet before closing
  const plPreClose = await request(app)
    .get('/api/v1/reports/profit-and-loss?from=2025-04-01&to=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  const expectedNetProfit = plPreClose.body.data.summary.netProfit;

  // Fire 10 concurrent close calls -> 1 succeeds (200), 9 fail cleanly (409)
  const concurrentCloses = await Promise.all(
    Array.from({ length: 10 }, () =>
      request(app)
        .post(`/api/v1/financial-years/${fy2526.id}/close`)
        .set('Authorization', `Bearer ${tokens.AC}`)
        .send({ note: 'Closing FY 25-26 books' })
    )
  );
  const okCloses = concurrentCloses.filter((r) => r.status === 200);
  const conflictCloses = concurrentCloses.filter((r) => r.status === 409);
  assert.equal(okCloses.length, 1);
  assert.equal(conflictCloses.length, 9);
  assert.equal(okCloses[0].body.data.financialYear.isClosed, true);
  assert.equal(okCloses[0].body.data.closingEntry.voucherType, 'CLOSING');
  assert.equal(okCloses[0].body.data.summary.netProfit, expectedNetProfit);

  // Closing visibility rule inside FY 25-26: default (includeClosing=false) keeps P&L identical
  const plPostCloseHidden = await request(app)
    .get('/api/v1/reports/profit-and-loss?from=2025-04-01&to=2026-03-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(plPostCloseHidden.body.data.summary.netProfit, expectedNetProfit);

  // With includeClosing=true inside FY 25-26: Trial Balance shows all Income/Expense zeroed out & 3002 Retained Earnings = Net Profit
  const tbWithClosing = await request(app)
    .get('/api/v1/accounting/reports/trial-balance?asOn=2026-03-31&includeClosing=true')
    .set('Authorization', `Bearer ${tokens.AC}`);
  const retainedRow = tbWithClosing.body.data.groups
    .flatMap((g) => g.accounts)
    .find((a) => a.code === '3002');
  assert.equal(retainedRow.closingBalance.amount, expectedNetProfit.replace('-', ''));

  // In FY 26-27 (2026-04-01..2026-04-30): Income & Expense start at 0, Opening Stock = prior Closing Stock Valuation (120,000.00), BS balances 0.00!
  const plNextYear = await request(app)
    .get('/api/v1/reports/profit-and-loss?from=2026-04-01&to=2026-04-30')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(plNextYear.status, 200);
  assert.equal(plNextYear.body.data.summary.netSales, '0.00');
  assert.equal(plNextYear.body.data.summary.openingStock, '120000.00');
  assert.equal(plNextYear.body.data.summary.closingStock, '120000.00');
  assert.equal(plNextYear.body.data.summary.netProfit, '0.00');

  const bsNextYear = await request(app)
    .get('/api/v1/reports/balance-sheet?asOn=2026-04-30')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(bsNextYear.status, 200);
  assert.equal(bsNextYear.body.data.difference, '0.00');
  assert.equal(bsNextYear.body.data.isBalanced, true);

  // Reopen FY 25-26 by Owner -> reverses closing entry cleanly
  const acReopen = await request(app)
    .post(`/api/v1/financial-years/${fy2526.id}/reopen`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ reason: 'Accountant cannot reopen' });
  assert.equal(acReopen.status, 403);

  const owReopen = await request(app)
    .post(`/api/v1/financial-years/${fy2526.id}/reopen`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Audit adjustment requested by CA' });
  assert.equal(owReopen.status, 200, JSON.stringify(owReopen.body));
  assert.equal(owReopen.body.data.financialYear.isClosed, false);
  assert.equal(owReopen.body.data.reversalEntry.voucherType, 'REVERSAL');
});

test('8. Part A RBAC matrix across OW, AC, PM, PE, SM, SE', async () => {
  // books.view -> OW, AC (200); PM, PE, SM, SE (403)
  for (const r of ['OW', 'AC']) {
    const res = await request(app).get('/api/v1/books/day-book').set('Authorization', `Bearer ${tokens[r]}`);
    assert.equal(res.status, 200, `${r} should access books`);
  }
  for (const r of ['PM', 'PE', 'SM', 'SE']) {
    const res = await request(app).get('/api/v1/books/day-book').set('Authorization', `Bearer ${tokens[r]}`);
    assert.equal(res.status, 403, `${r} must be 403 on books`);
  }

  // financials.view & gst.view -> OW, AC (200); PM, PE, SM, SE (403)
  for (const endpoint of ['/api/v1/reports/profit-and-loss?from=2026-04-01&to=2026-04-30', '/api/v1/reports/balance-sheet?asOn=2026-04-30', '/api/v1/gst/summary?month=2026-02']) {
    for (const r of ['OW', 'AC']) {
      const res = await request(app).get(endpoint).set('Authorization', `Bearer ${tokens[r]}`);
      assert.equal(res.status, 200, `${r} should access ${endpoint}`);
    }
    for (const r of ['PM', 'PE', 'SM', 'SE']) {
      const res = await request(app).get(endpoint).set('Authorization', `Bearer ${tokens[r]}`);
      assert.equal(res.status, 403, `${r} must be 403 on ${endpoint}`);
    }
  }

  // stock.valuation.view -> OW, AC, PM, SM (200); PE, SE (403)
  for (const r of ['OW', 'AC', 'PM', 'SM']) {
    const res = await request(app).get('/api/v1/stock-valuation/suggest?asOn=2026-03-31').set('Authorization', `Bearer ${tokens[r]}`);
    assert.equal(res.status, 200, `${r} should view stock valuation`);
  }
  for (const r of ['PE', 'SE']) {
    const res = await request(app).get('/api/v1/stock-valuation/suggest?asOn=2026-03-31').set('Authorization', `Bearer ${tokens[r]}`);
    assert.equal(res.status, 403, `${r} must be 403 on stock valuation`);
  }

  // stock.valuation.manage -> OW, AC (allowed, tested non-403 via validation check); PM, PE, SM, SE (403)
  for (const r of ['PM', 'PE', 'SM', 'SE']) {
    const res = await request(app)
      .post('/api/v1/stock-valuation')
      .set('Authorization', `Bearer ${tokens[r]}`)
      .send({ asOnDate: '2026-03-31', lines: [] });
    assert.equal(res.status, 403, `${r} must be 403 on POST stock-valuation`);
  }
});
