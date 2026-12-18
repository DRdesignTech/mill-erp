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

const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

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

async function createAndApprovePurchase({ amountQty = '10', rate = '3000', date = '2026-08-05' }) {
  const cr = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      vendorId: vendor.id,
      purchaseDate: date,
      billNumber: `BILL-${Math.floor(Math.random() * 100000)}`,
      billDate: date,
      confirmDuplicate: true,
      lines: [
        {
          productId: prod.id,
          quantity: amountQty,
          unit: 'QUINTAL',
          rate,
          taxRate: '0',
        },
      ],
    });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const p = cr.body.data;

  const sub = await request(app).post(`/api/v1/purchases/${p.id}/submit`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  assert.equal(sub.status, 200, JSON.stringify(sub.body));

  if (sub.body.data.status === 'PENDING_APPROVAL') {
    const ap1 = await request(app).post(`/api/v1/purchases/${p.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
    assert.equal(ap1.status, 200, JSON.stringify(ap1.body));
    return ap1.body.data;
  }
  return sub.body.data;
}

async function createAndApproveInvoice({ qty = '10', rate = '5000', gstRate = '5', date = '2026-08-06' }) {
  const cr = await request(app)
    .post('/api/v1/sales-invoices')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      invoiceDate: date,
      confirmDuplicate: true,
      lines: [
        {
          productId: prod.id,
          warehouseId: warehouse.id,
          quantity: qty,
          unit: 'QUINTAL',
          rate,
          gstRate,
        },
      ],
    });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const inv = cr.body.data;

  const sub = await request(app).post(`/api/v1/sales-invoices/${inv.id}/submit`).set('Authorization', `Bearer ${tokens.AC}`).send({});
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  const ap = await request(app).post(`/api/v1/sales-invoices/${inv.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  return ap.body.data;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoUser#123', seedSampleMasters: true });
  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoUser#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoUser#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoUser#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoUser#123');

  warehouse = await prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  prod = await prisma.product.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  await prisma.product.update({ where: { id: prod.id }, data: { hsnCode: '100630', gstRate: '5.00' } });

  vendor = await prisma.party.findFirst({ where: { type: 'VENDOR', isActive: true } });
  customer = await prisma.party.findFirst({ where: { type: 'CUSTOMER', isActive: true } });
  await prisma.party.update({ where: { id: vendor.id }, data: { paymentTermsDays: 10 } });
  companyBank = await prisma.companyBankAccount.findFirst({ where: { isActive: true } });

  // Seed opening stock + initial Cash/Bank funds via opening balance journal
  const op = await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: warehouse.id,
      reason: 'Part B test opening stock',
      lines: [{ productId: prod.id, quantity: '500', unit: 'QUINTAL' }],
    });
  assert.equal(op.status, 201, JSON.stringify(op.body));

  const cashAcc = await prisma.account.findUnique({ where: { code: '1001' } });
  const bankAcc = await prisma.account.findFirst({ where: { companyBankAccountId: companyBank.id } });
  const capAcc = await prisma.account.findUnique({ where: { code: '3001' } });

  const fundJe = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      entryDate: '2026-08-01',
      voucherType: 'MANUAL_JOURNAL',
      narration: 'Seed Cash & Bank opening fund for Part B tests',
      lines: [
        { accountId: cashAcc.id, debit: '50000.00', credit: '0.00' },
        { accountId: bankAcc.id, debit: '500000.00', credit: '0.00' },
        { accountId: capAcc.id, debit: '0.00', credit: '550000.00' },
      ],
    });
  assert.equal(fundJe.status, 201, JSON.stringify(fundJe.body));
});

test.after(async () => {
  await disconnectDb();
});

test('18 & 19. Vendor payments: auto-approve <= 25k, Owner approve > 25k, purchase partial/paid updates, cancel & reconciled lock', async () => {
  const pur = await createAndApprovePurchase({ amountQty: '10', rate: '4000' }); // netPayable 40000.00

  // Record 20,000 convenience payment directly on purchase -> auto-approved, PARTIAL
  const p1 = await request(app)
    .post(`/api/v1/purchases/${pur.id}/payments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      paymentDate: '2026-08-10',
      amount: '20000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'PAYUTR0001',
      submit: true,
    });
  assert.equal(p1.status, 201, JSON.stringify(p1.body));
  assert.equal(p1.body.data.status, 'APPROVED');
  assert.match(p1.body.data.paymentNumber, /^PAY\/\d{2}-\d{2}\/\d{4}$/);
  assert.equal(p1.body.data.allocatedAmount, '20000.00');
  assert.equal(p1.body.data.unallocatedAmount, '0.00');

  const purAfter1 = await request(app).get(`/api/v1/purchases/${pur.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(purAfter1.body.data.paidAmount, '20000.00');
  assert.equal(purAfter1.body.data.paymentStatus, 'PARTIAL');

  // Cannot cancel purchase while paid
  const purCancelBlocked = await request(app)
    .post(`/api/v1/purchases/${pur.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Test cancel blocked by payment' });
  assert.equal(purCancelBlocked.status, 409);
  assert.equal(purCancelBlocked.body.error.code, 'PURCHASE_HAS_PAYMENTS');

  // Payment > 25k requires Owner approval (PM/AC cannot auto-approve)
  const p2 = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      payeeType: 'VENDOR',
      partyId: vendor.id,
      paymentDate: '2026-08-11',
      amount: '26000.00',
      paymentMode: 'CASH',
      submit: true,
    });
  assert.equal(p2.status, 201, JSON.stringify(p2.body));
  assert.equal(p2.body.data.status, 'PENDING_APPROVAL');

  const ap2 = await request(app)
    .post(`/api/v1/payments/${p2.body.data.id}/approve`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({});
  assert.equal(ap2.status, 200, JSON.stringify(ap2.body));
  assert.equal(ap2.body.data.status, 'APPROVED');

  // Duplicate UTR check across payments
  const dupUtr = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      payeeType: 'VENDOR',
      partyId: vendor.id,
      paymentDate: '2026-08-12',
      amount: '5000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'PAYUTR0001',
    });
  assert.equal(dupUtr.status, 409);
  assert.equal(dupUtr.body.error.code, 'DUPLICATE_PAYMENT_REFERENCE');

  // Payment attachment upload allowed after approval, delete blocked
  const attUp = await request(app)
    .post(`/api/v1/payments/${p1.body.data.id}/attachments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .attach('file', PNG_1X1, 'bank_advice.png');
  assert.equal(attUp.status, 201, JSON.stringify(attUp.body));
  const attDel = await request(app)
    .delete(`/api/v1/payments/${p1.body.data.id}/attachments/${attUp.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(attDel.status, 409);

  // Reconciled lock blocks cancel
  await prisma.payment.update({ where: { id: p1.body.data.id }, data: { reconciliationStatus: 'RECONCILED' } });
  const cancelRec = await request(app)
    .post(`/api/v1/payments/${p1.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Should fail because reconciled' });
  assert.equal(cancelRec.status, 409);
  assert.equal(cancelRec.body.error.code, 'PAYMENT_RECONCILED');

  // Restore unreconciled & cancel p1 -> purchase paidAmount drops back to 0.00
  await prisma.payment.update({ where: { id: p1.body.data.id }, data: { reconciliationStatus: 'NOT_RECONCILED' } });
  const cancelP1 = await request(app)
    .post(`/api/v1/payments/${p1.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'NEFT returned by clearing house' });
  assert.equal(cancelP1.status, 200, JSON.stringify(cancelP1.body));
  assert.equal(cancelP1.body.data.status, 'CANCELLED');

  const purAfterCancel = await request(app).get(`/api/v1/purchases/${pur.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(purAfterCancel.body.data.paidAmount, '0.00');
  assert.equal(purAfterCancel.body.data.paymentStatus, 'UNPAID');

  // Vendor outstanding detail & ageing report check
  const vOut = await request(app).get(`/api/v1/vendors/${vendor.id}/outstanding?asOfDate=2026-08-20`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(vOut.status, 200, JSON.stringify(vOut.body));
  assert.equal(vOut.body.data.ledgerBalance, '14000.00'); // 40000 purchase - 26000 p2 payment

  const vRep = await request(app).get('/api/v1/reports/vendor-outstanding?asOfDate=2026-08-20').set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(vRep.status, 200);
});

test('20 & 21. Customer excess credit refund & negative cash block vs warn', async () => {
  // Without customer credit, refund fails with REFUND_EXCEEDS_CREDIT
  const noCreditRef = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      payeeType: 'CUSTOMER',
      partyId: customer.id,
      paymentDate: '2026-08-10',
      amount: '5000.00',
      paymentMode: 'BANK_TRANSFER',
      companyBankAccountId: companyBank.id,
      utr: 'REFUTR001',
      submit: true,
    });
  assert.equal(noCreditRef.status, 422);
  assert.equal(noCreditRef.body.error.code, 'REFUND_EXCEEDS_CREDIT');

  // PM cannot create customer refund (missing payments.refund.create)
  const pmRefund = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      payeeType: 'CUSTOMER',
      partyId: customer.id,
      paymentDate: '2026-08-10',
      amount: '1000.00',
      paymentMode: 'CASH',
    });
  assert.equal(pmRefund.status, 403);

  // Customer pays 12,000 unallocated advance receipt -> now has 12,000 CR excess credit
  const rct = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-11',
      receivedAmount: '12000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'CUSTADV001',
      submit: true,
    });
  assert.equal(rct.status, 201, JSON.stringify(rct.body));

  // Refunding 15,000 > 12,000 fails
  const overRef = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      payeeType: 'CUSTOMER',
      partyId: customer.id,
      paymentDate: '2026-08-12',
      amount: '15000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'REFUTR002',
    });
  assert.equal(overRef.status, 422);
  assert.equal(overRef.body.error.code, 'REFUND_EXCEEDS_CREDIT');

  // Refunding exact 12,000 succeeds
  const okRef = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      payeeType: 'CUSTOMER',
      partyId: customer.id,
      paymentDate: '2026-08-12',
      amount: '12000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: companyBank.id,
      utr: 'REFUTR003',
      submit: true,
    });
  assert.equal(okRef.status, 201, JSON.stringify(okRef.body));
  assert.equal(okRef.body.data.status, 'APPROVED');

  // Negative cash check: enable finance.blockNegativeCash=true -> Cash payment above Cash balance blocks!
  await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ finance: { blockNegativeCash: true } });

  const negCashBlocked = await request(app)
    .post('/api/v1/payments')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      payeeType: 'VENDOR',
      partyId: vendor.id,
      paymentDate: '2026-08-12',
      amount: '95000.00',
      paymentMode: 'CASH',
    });
  assert.equal(negCashBlocked.status, 422);
  assert.equal(negCashBlocked.body.error.code, 'NEGATIVE_CASH_BLOCKED');

  await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ finance: { blockNegativeCash: false } });
});

test('22 & 23. Expenses: 9 seeded categories, custom category GL creation, <=10k auto-approve, GST & category report', async () => {
  const cats = await request(app).get('/api/v1/expense-categories').set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(cats.status, 200);
  assert.equal(cats.body.data.length >= 9, true);

  const newCat = await request(app)
    .post('/api/v1/expense-categories')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ name: 'Mandi Cess & Weighment', description: 'Local APMC weighbridge & cess fees' });
  assert.equal(newCat.status, 201, JSON.stringify(newCat.body));
  assert.equal(Boolean(newCat.body.data.account?.id), true);

  // Expense <= 10k auto-approves with GST input breakup
  const e1 = await request(app)
    .post('/api/v1/expenses')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      expenseDate: '2026-08-12',
      categoryId: newCat.body.data.id,
      payeeName: 'Gondia Weighbridge',
      description: 'Monthly weighbridge calibration',
      amount: '5000.00',
      gstApplicable: true,
      gstRate: '18',
      paymentMode: 'BANK_TRANSFER',
      companyBankAccountId: companyBank.id,
      utr: 'EXPUTR001',
      submit: true,
    });
  assert.equal(e1.status, 201, JSON.stringify(e1.body));
  assert.equal(e1.body.data.status, 'APPROVED');
  assert.equal(e1.body.data.cgstAmount, '450.00');
  assert.equal(e1.body.data.sgstAmount, '450.00');
  assert.equal(e1.body.data.totalAmount, '5900.00');
  assert.match(e1.body.data.expenseNumber, /^EXP\/\d{2}-\d{2}\/\d{4}$/);

  // Expense > 10k requires Owner approval
  const e2 = await request(app)
    .post('/api/v1/expenses')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      expenseDate: '2026-08-12',
      categoryId: cats.body.data[0].id,
      description: 'Major motor rewinding',
      amount: '15000.00',
      paymentMode: 'CASH',
      submit: true,
    });
  assert.equal(e2.status, 201, JSON.stringify(e2.body));
  assert.equal(e2.body.data.status, 'PENDING_APPROVAL');

  const apE2 = await request(app).post(`/api/v1/expenses/${e2.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  assert.equal(apE2.status, 200);
  assert.equal(apE2.body.data.status, 'APPROVED');

  const catRep = await request(app).get('/api/v1/reports/expenses/by-category?from=2026-08-01&to=2026-08-31').set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(catRep.status, 200, JSON.stringify(catRep.body));
  assert.equal(catRep.body.data.totals.totalAmount, '20900.00');
});

test('24 & 25. Credit/Debit notes (all 4 types), M5 weight-difference prefill & cancellation guards', async () => {
  // Purchase with delivered pickup having 50 KG weight shortage -> prefill PURCHASE_DEBIT note
  const pur = await createAndApprovePurchase({ amountQty: '10', rate: '3000', date: '2026-08-10' }); // 1000 KG @ 30/KG = 30,000
  const purFull = await request(app).get(`/api/v1/purchases/${pur.id}`).set('Authorization', `Bearer ${tokens.PM}`);
  const purLineId = purFull.body.data.lines[0].id;

  const pkp = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      purchaseId: pur.id,
      warehouseId: warehouse.id,
      pickupDate: '2026-08-10',
      pickupPersonName: 'Suresh',
      pickupPersonMobile: '9822999888',
      vehicleNumber: 'MH35AB1234',
      lines: [{ purchaseLineId: purLineId, quantity: '10', unit: 'QUINTAL' }],
    });
  assert.equal(pkp.status, 201, JSON.stringify(pkp.body));

  const pickupLineId = pkp.body.data.lines[0].id;
  await request(app).post(`/api/v1/pickups/${pkp.body.data.id}/mark-picked-up`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  await request(app).post(`/api/v1/pickups/${pkp.body.data.id}/mark-in-transit`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  const deliv = await request(app)
    .post(`/api/v1/pickups/${pkp.body.data.id}/deliver`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      lines: [{ pickupLineId, actualQuantity: '9.500', varianceReason: 'Transit moisture loss' }],
    });
  assert.equal(deliv.status, 200, JSON.stringify(deliv.body));

  const prefill = await request(app).get(`/api/v1/purchases/${pur.id}/weight-difference`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(prefill.status, 200, JSON.stringify(prefill.body));
  assert.equal(prefill.body.data.hasShortage, true);
  assert.equal(prefill.body.data.totalShortageWeightKg, '50.000');
  assert.equal(prefill.body.data.suggestedNotePayload.taxableAmount, '1500.00'); // 50 * 30

  // Create & approve prefilled PURCHASE_DEBIT -> auto-settles purchase by 1500.00
  const dbn = await request(app)
    .post('/api/v1/notes')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ ...prefill.body.data.suggestedNotePayload, noteDate: '2026-08-13', submit: true });
  assert.equal(dbn.status, 201, JSON.stringify(dbn.body));
  const dbnAppr = await request(app).post(`/api/v1/notes/${dbn.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  assert.equal(dbnAppr.status, 200, JSON.stringify(dbnAppr.body));
  assert.match(dbnAppr.body.data.noteNumber, /^DBN\/\d{2}-\d{2}\/\d{4}$/);
  assert.equal(dbnAppr.body.data.allocatedAmount, '1500.00');

  // Cannot cancel note while settlement active
  const cancelNoteBlocked = await request(app)
    .post(`/api/v1/notes/${dbn.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Blocked by settlement check' });
  assert.equal(cancelNoteBlocked.status, 409);
  assert.equal(cancelNoteBlocked.body.error.code, 'NOTE_HAS_SETTLEMENTS');

  // Create SALES_CREDIT, SALES_DEBIT, PURCHASE_CREDIT too
  const inv = await createAndApproveInvoice({ qty: '5', rate: '4000', gstRate: '5', date: '2026-08-11' });
  const sc = await request(app)
    .post('/api/v1/notes')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      noteType: 'SALES_CREDIT',
      noteDate: '2026-08-14',
      partyId: customer.id,
      salesInvoiceId: inv.id,
      reasonCategory: 'RATE_DIFFERENCE',
      reason: 'Agreed rate rebate',
      taxableAmount: '1000.00',
      gstRate: '5',
      submit: true,
    });
  assert.equal(sc.status, 201, JSON.stringify(sc.body));
  const scAp = await request(app).post(`/api/v1/notes/${sc.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  assert.equal(scAp.status, 200);
  assert.match(scAp.body.data.noteNumber, /^CRN\/\d{2}-\d{2}\/\d{4}$/);
  assert.equal(scAp.body.data.allocatedAmount, '1050.00');

  const sd = await request(app)
    .post('/api/v1/notes')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      noteType: 'SALES_DEBIT',
      noteDate: '2026-08-14',
      partyId: customer.id,
      reasonCategory: 'OTHER',
      reason: 'Detention charges recovered',
      taxableAmount: '500.00',
      gstRate: '0',
      submit: true,
    });
  assert.equal(sd.status, 201);
  assert.equal((await request(app).post(`/api/v1/notes/${sd.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({})).status, 200);

  const pc = await request(app)
    .post('/api/v1/notes')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      noteType: 'PURCHASE_CREDIT',
      noteDate: '2026-08-14',
      partyId: vendor.id,
      purchaseId: pur.id,
      reasonCategory: 'RATE_DIFFERENCE',
      reason: 'Additional vendor quality bonus',
      taxableAmount: '600.00',
      gstRate: '0',
      submit: true,
    });
  assert.equal(pc.status, 201);
  assert.equal((await request(app).post(`/api/v1/notes/${pc.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({})).status, 200);
});

test('26. Sales return: qty validation, inward M5 stock + M2 JE + auto-settlement & cancel guard', async () => {
  const inv = await createAndApproveInvoice({ qty: '10', rate: '4000', gstRate: '5', date: '2026-08-12' });
  const invLineId = inv.lines[0].id;

  const stockBefore = await request(app).get('/api/v1/stock').set('Authorization', `Bearer ${tokens.SM}`);
  const rowBefore = stockBefore.body.data.find((x) => x.productId === prod.id);

  // Returning 12 quintal > billed 10 quintal fails
  const overRet = await request(app)
    .post('/api/v1/sales-returns')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      invoiceId: inv.id,
      warehouseId: warehouse.id,
      returnDate: '2026-08-15',
      reason: 'Damaged bags',
      lines: [{ invoiceLineId: invLineId, quantity: '12', unit: 'QUINTAL' }],
    });
  assert.equal(overRet.status, 422);
  assert.equal(overRet.body.error.code, 'RETURN_EXCEEDS_INVOICE');

  // Return 2 quintal -> approve -> stock increases +200 KG & invoice balance drops
  const sr = await request(app)
    .post('/api/v1/sales-returns')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      invoiceId: inv.id,
      warehouseId: warehouse.id,
      returnDate: '2026-08-15',
      reason: 'Customer rejected 2 quintal lot',
      lines: [{ invoiceLineId: invLineId, quantity: '2', unit: 'QUINTAL' }],
      submit: true,
    });
  assert.equal(sr.status, 201, JSON.stringify(sr.body));
  assert.match(sr.body.data.returnNumber, /^SRT\/\d{2}-\d{2}\/\d{4}$/);

  const srAp = await request(app).post(`/api/v1/sales-returns/${sr.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({});
  assert.equal(srAp.status, 200, JSON.stringify(srAp.body));
  assert.equal(srAp.body.data.status, 'APPROVED');
  assert.equal(srAp.body.data.allocatedAmount, '8400.00'); // 2 * 4000 + 5% = 8400

  const stockAfter = await request(app).get('/api/v1/stock').set('Authorization', `Bearer ${tokens.SM}`);
  const rowAfter = stockAfter.body.data.find((x) => x.productId === prod.id);
  const diffKg = Number(rowAfter.totalKg) - Number(rowBefore.totalKg);
  assert.equal(diffKg, 200);

  // Cancel blocked while settlement active
  const cancelBlocked = await request(app)
    .post(`/api/v1/sales-returns/${sr.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Should fail on active settlement' });
  assert.equal(cancelBlocked.status, 409);
  assert.equal(cancelBlocked.body.error.code, 'SALES_RETURN_HAS_SETTLEMENTS');

  const verify = await request(app).get('/api/v1/stock/verify').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(verify.status, 200);
  assert.equal(verify.body.data.matched, true);
});
