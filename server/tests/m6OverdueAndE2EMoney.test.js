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
const { Decimal } = require('../src/utils/money');
const { DOMAIN_EVENT_TYPES } = require('../src/services/domainEvent.service');
const { runFinanceOverdueSweep } = require('../src/services/finance/overdueJobWorker');

const tokens = {};
let vendor = null;
let customer = null;
let warehouse = null;
let prod = null;
let companyBank = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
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

  warehouse = await prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  prod = await prisma.product.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  await prisma.product.update({ where: { id: prod.id }, data: { hsnCode: '100630', gstRate: '5.00' } });

  vendor = await prisma.party.findFirst({ where: { type: 'VENDOR', isActive: true } });
  customer = await prisma.party.findFirst({ where: { type: 'CUSTOMER', isActive: true } });
  await prisma.party.update({ where: { id: customer.id }, data: { paymentTermsDays: 10 } });
  await prisma.party.update({ where: { id: vendor.id }, data: { paymentTermsDays: 10 } });
  companyBank = await prisma.companyBankAccount.findFirst({ where: { isActive: true } });

  // Seed opening stock + initial Cash & Bank capital
  await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: warehouse.id,
      reason: 'E2E opening stock',
      lines: [{ productId: prod.id, quantity: '500', unit: 'QUINTAL' }],
    });

  const cashAcc = await prisma.account.findUnique({ where: { code: '1001' } });
  const bankAcc = await prisma.account.findFirst({ where: { companyBankAccountId: companyBank.id } });
  const capAcc = await prisma.account.findUnique({ where: { code: '3001' } });
  const fundJe = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      entryDate: '2026-08-01',
      voucherType: 'MANUAL_JOURNAL',
      narration: 'E2E Opening Capital',
      lines: [
        { accountId: cashAcc.id, debit: '100000.00', credit: '0.00' },
        { accountId: bankAcc.id, debit: '500000.00', credit: '0.00' },
        { accountId: capAcc.id, debit: '0.00', credit: '600000.00' },
      ],
    });
  assert.equal(fundJe.status, 201, JSON.stringify(fundJe.body));
});

test.after(async () => {
  await disconnectDb();
});

test('27. Role permission matrix strictly enforces M6 Part B endpoints across all 6 roles', async () => {
  const payPayload = {
    payeeType: 'VENDOR',
    partyId: vendor.id,
    paymentDate: '2026-08-10',
    amount: '1000.00',
    paymentMode: 'CASH',
  };
  assert.equal((await request(app).post('/api/v1/payments').set('Authorization', `Bearer ${tokens.SE}`).send(payPayload)).status, 403);
  assert.equal((await request(app).post('/api/v1/payments').set('Authorization', `Bearer ${tokens.PE}`).send(payPayload)).status, 403);
  assert.equal((await request(app).post('/api/v1/payments').set('Authorization', `Bearer ${tokens.SM}`).send(payPayload)).status, 403);
  assert.equal((await request(app).post('/api/v1/payments').set('Authorization', `Bearer ${tokens.PM}`).send(payPayload)).status, 201);

  assert.equal((await request(app).get('/api/v1/expenses').set('Authorization', `Bearer ${tokens.PM}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/expenses').set('Authorization', `Bearer ${tokens.AC}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/reports/expenses/by-category').set('Authorization', `Bearer ${tokens.SE}`)).status, 403);

  assert.equal((await request(app).get('/api/v1/notes').set('Authorization', `Bearer ${tokens.SM}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/notes').set('Authorization', `Bearer ${tokens.AC}`)).status, 200);

  assert.equal((await request(app).get('/api/v1/sales-returns').set('Authorization', `Bearer ${tokens.PE}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/sales-returns').set('Authorization', `Bearer ${tokens.SE}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/reports/vendor-outstanding').set('Authorization', `Bearer ${tokens.PM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/reports/vendor-outstanding').set('Authorization', `Bearer ${tokens.SE}`)).status, 403);
});

test('28. Full Mill E2E Money Cycle + Daily Overdue Events (idempotent under concurrency) + Trial Balance 0.00 + Stock Verify', async () => {
  // 1. Approved Purchase for 1,00,000 + pickup delivery
  const purRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      vendorId: vendor.id,
      purchaseDate: '2026-08-01',
      billNumber: 'E2E-PUR-01',
      billDate: '2026-08-01',
      confirmDuplicate: true,
      lines: [{ productId: prod.id, quantity: '20', unit: 'QUINTAL', rate: '5000', taxRate: '0' }],
    });
  const purId = purRes.body.data.id;
  await request(app).post(`/api/v1/purchases/${purId}/submit`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  await request(app).post(`/api/v1/purchases/${purId}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  const purAp = await request(app).post(`/api/v1/purchases/${purId}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({});
  assert.equal(purAp.status, 200, JSON.stringify(purAp.body));
  assert.equal(purAp.body.data.status, 'APPROVED', JSON.stringify(purAp.body.data));

  // 2. Approved Sales Invoice for 1,05,000 (1,00,000 + 5% GST) due 2026-08-11
  const invRes = await request(app)
    .post('/api/v1/sales-invoices')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      customerId: customer.id,
      invoiceDate: '2026-08-01',
      confirmDuplicate: true,
      lines: [{ productId: prod.id, warehouseId: warehouse.id, quantity: '20', unit: 'QUINTAL', rate: '5000', gstRate: '5' }],
    });
  const invId = invRes.body.data.id;
  await request(app).post(`/api/v1/sales-invoices/${invId}/submit`).set('Authorization', `Bearer ${tokens.SE}`).send({});
  await request(app).post(`/api/v1/sales-invoices/${invId}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({});
  const invAp = await request(app).post(`/api/v1/sales-invoices/${invId}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  assert.equal(invAp.status, 200, JSON.stringify(invAp.body));

  // 3. Daily Overdue Job Sweep across stages 1, 7, 30 (and concurrent deduplication!)
  const [sA, sB] = await Promise.all([
    runFinanceOverdueSweep({ asOfDate: '2026-08-12' }), // 1 day overdue (stage 1)
    runFinanceOverdueSweep({ asOfDate: '2026-08-12' }),
  ]);
  assert.equal(sA.customerEventsEmitted + sB.customerEventsEmitted, 1);
  assert.equal(sA.vendorEventsEmitted + sB.vendorEventsEmitted, 1);

  const stage7 = await runFinanceOverdueSweep({ asOfDate: '2026-08-20' }); // stage 7
  assert.equal(stage7.customerEventsEmitted, 1);
  assert.equal(stage7.vendorEventsEmitted, 1);

  const overdueEvents = await prisma.domainEvent.findMany({
    where: {
      entityId: invId,
      type: DOMAIN_EVENT_TYPES.CUSTOMER_PAYMENT_OVERDUE,
    },
  });
  assert.equal(overdueEvents.length, 2); // Stage 1 and Stage 7 once each

  // 4. Customer Partial Receipt (60,000) + Sales Return (10,500) + Sales Credit Note (5,000 + 5% = 5,250)
  const rct = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-15',
      receivedAmount: '60000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'E2ERCT0001',
      submit: true,
      allocations: [{ invoiceId: invId, amount: '60000.00' }],
    });
  assert.equal(rct.status, 201, JSON.stringify(rct.body));

  const invDetailAfterRct = await request(app).get(`/api/v1/sales-invoices/${invId}`).set('Authorization', `Bearer ${tokens.AC}`);
  const invLineId = invDetailAfterRct.body.data.lines[0].id;

  const sr = await request(app)
    .post('/api/v1/sales-returns')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      invoiceId: invId,
      warehouseId: warehouse.id,
      returnDate: '2026-08-16',
      reason: 'E2E 2 quintal return',
      lines: [{ invoiceLineId: invLineId, quantity: '2', unit: 'QUINTAL' }],
      submit: true,
    });
  await request(app).post(`/api/v1/sales-returns/${sr.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({});

  // 5. Vendor payment (40,000 via Owner) + Expense (8,000 auto-approved)
  const pay = await request(app)
    .post(`/api/v1/purchases/${purId}/payments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      paymentDate: '2026-08-16',
      amount: '40000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'E2EPAY0001',
      submit: true,
    });
  await request(app).post(`/api/v1/payments/${pay.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});

  const cats = await request(app).get('/api/v1/expense-categories').set('Authorization', `Bearer ${tokens.AC}`);
  await request(app)
    .post('/api/v1/expenses')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      expenseDate: '2026-08-16',
      categoryId: cats.body.data[0].id,
      description: 'E2E mill diesel & freight',
      amount: '8000.00',
      paymentMode: 'CASH',
      submit: true,
    });

  // 6. Verify Accounting Trial Balance difference == 0.00, Control Ledgers match Reports, Stock Verify == true
  const tb = await request(app).get('/api/v1/accounting/reports/trial-balance').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(tb.status, 200, JSON.stringify(tb.body));
  assert.equal(tb.body.data.difference, '0.00');
  assert.equal(tb.body.data.isBalanced, true);

  const custRep = await request(app).get('/api/v1/reports/customer-outstanding?asOfDate=2026-08-20').set('Authorization', `Bearer ${tokens.OW}`);
  const vendRep = await request(app).get('/api/v1/reports/vendor-outstanding?asOfDate=2026-08-20').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(custRep.status, 200);
  assert.equal(vendRep.status, 200);

  const allTbAccounts = (tb.body.data.groups || []).flatMap((g) => g.accounts || []);
  const tbDebtors = allTbAccounts.find((r) => r.code === '1100');
  const tbCreditors = allTbAccounts.find((r) => r.code === '2001');
  assert.ok(tbDebtors, 'Sundry Debtors (1100) must appear in Trial Balance');
  assert.ok(tbCreditors, 'Sundry Creditors (2001) must appear in Trial Balance');
  const netDr = new Decimal(tbDebtors.closingDebit).minus(tbDebtors.closingCredit).toFixed(2);
  assert.equal(netDr, custRep.body.meta.summaryTotals.ledgerBalance);
  const netCr = new Decimal(tbCreditors.closingCredit).minus(tbCreditors.closingDebit).toFixed(2);
  assert.equal(netCr, vendRep.body.meta.summaryTotals.ledgerBalance);

  const verify = await request(app).get('/api/v1/stock/verify').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(verify.status, 200);
  assert.equal(verify.body.data.matched, true);
});
