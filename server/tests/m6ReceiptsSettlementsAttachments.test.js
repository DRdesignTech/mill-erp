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

const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
  'hex'
);
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF', 'utf8');

const tokens = {};
let customer = null;
let customerOther = null;
let bankAccount = null;
let whMain = null;
let prodRice = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

async function createAndApproveInvoice(custId, qty, rate, invoiceDate = '2026-08-15') {
  const cr = await request(app)
    .post('/api/v1/sales-invoices')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: custId,
      invoiceDate,
      confirmDuplicate: true,
      lines: [{ productId: prodRice.id, warehouseId: whMain.id, quantity: qty, unit: 'QUINTAL', rate, gstRate: '5' }],
    });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const id = cr.body.data.id;

  const sub = await request(app).post(`/api/v1/sales-invoices/${id}/submit`).set('Authorization', `Bearer ${tokens.AC}`).send({});
  assert.equal(sub.status, 200, JSON.stringify(sub.body));

  // If > 1,00,000 -> level 1 AC, level 2 OW (and OW overrides level 1 if AC created it)
  let current = sub.body.data;
  for (const tok of [tokens.OW, tokens.AC]) {
    if (current.status === 'APPROVED') break;
    const ap = await request(app).post(`/api/v1/sales-invoices/${id}/approve`).set('Authorization', `Bearer ${tok}`).send({});
    if (ap.status === 200) current = ap.body.data;
  }
  assert.equal(current.status, 'APPROVED');
  return current;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoUser#123', seedSampleMasters: true });
  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoUser#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoUser#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoUser#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoUser#123');
  tokens.PE = await loginAs('purchase.exec@demo.in', 'DemoUser#123');

  whMain = await prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  prodRice = await prisma.product.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  bankAccount = await prisma.companyBankAccount.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  assert.ok(bankAccount, 'Sample company bank account should be seeded');

  const op = await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: whMain.id,
      reason: 'Receipts test opening stock',
      lines: [{ productId: prodRice.id, quantity: '2000', unit: 'QUINTAL' }],
    });
  assert.equal(op.status, 201);

  const c1 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'CUSTOMER',
      name: 'Mahalaxmi Rice Distributors',
      mobile: '9822999001',
      state: 'Maharashtra',
      gstin: '27AAACM3333C1Z5',
      paymentTermsDays: 10,
    });
  assert.equal(c1.status, 201);
  customer = c1.body.data;

  const c2 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'CUSTOMER',
      name: 'Other Buyer Co',
      mobile: '9822999002',
      state: 'Maharashtra',
      stateCode: '27',
    });
  assert.equal(c2.status, 201);
  customerOther = c2.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('Auto-approve policy <= 1L works on receipt submit, partial/multiple allocations, deallocate & cancel restore invoice balance', async () => {
  const inv = await createAndApproveInvoice(customer.id, '10', '4000', '2026-08-05'); // Taxable 40k + 5% = 42,000.00

  // Record first partial receipt ₹25,000 via CASH, allocate ₹20,000, leave ₹5,000 unallocated -> submit immediately (auto-approved!)
  const r1 = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-10',
      receivedAmount: '25000.00',
      paymentMode: 'CASH',
      allocations: [{ invoiceId: inv.id, amount: '20000.00' }],
      submit: true,
    });
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  const rec1 = r1.body.data;
  assert.equal(rec1.status, 'APPROVED');
  assert.match(rec1.receiptNumber, /^RCT\/26-27\/\d{4}$/);
  assert.equal(rec1.allocatedAmount, '20000.00');
  assert.equal(rec1.unallocatedAmount, '5000.00');
  assert.equal(rec1.reconciliationStatus, 'NOT_RECONCILED');
  assert.ok(rec1.approvalHistory[0].actions.some((a) => a.action === 'AUTO_APPROVED'));

  // Invoice updated: received 20,000, balance 22,000, PARTIAL
  const invAfter1 = await request(app).get(`/api/v1/sales-invoices/${inv.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(invAfter1.body.data.receivedAmount, '20000.00');
  assert.equal(invAfter1.body.data.balanceAmount, '22000.00');
  assert.equal(invAfter1.body.data.paymentStatus, 'PARTIAL');

  // Allocate remaining ₹5,000 later
  const allocMore = await request(app)
    .post(`/api/v1/receipts/${rec1.id}/allocate`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ allocations: [{ invoiceId: inv.id, amount: '5000.00' }] });
  assert.equal(allocMore.status, 200);
  assert.equal(allocMore.body.data.unallocatedAmount, '0.00');

  // Cross-customer allocation refused with PARTY_MISMATCH
  const otherInv = await createAndApproveInvoice(customerOther.id, '5', '3000', '2026-08-10');
  const recCash = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-11',
      receivedAmount: '17000.00',
      paymentMode: 'CASH',
      submit: true,
    });
  assert.equal(recCash.status, 201);
  const crossAlloc = await request(app)
    .post(`/api/v1/receipts/${recCash.body.data.id}/allocate`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ allocations: [{ invoiceId: otherInv.id, amount: '1000.00' }] });
  assert.equal(crossAlloc.status, 422);
  assert.equal(crossAlloc.body.error.code, 'PARTY_MISMATCH');

  // Use convenience endpoint POST /sales-invoices/:id/payments for remaining ₹17,000 -> PAID!
  const convRes = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/payments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      receiptDate: '2026-08-12',
      paymentMode: 'UPI',
      transactionId: 'TXNCONV001',
      rrn: '000012345678',
      acknowledgeWarnings: true,
      companyBankAccountId: bankAccount.id,
      submit: true,
    });
  assert.equal(convRes.status, 201, JSON.stringify(convRes.body));
  const invPaid = await request(app).get(`/api/v1/sales-invoices/${inv.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(invPaid.body.data.paymentStatus, 'PAID');
  assert.equal(invPaid.body.data.balanceAmount, '0.00');
  assert.equal(invPaid.body.data.payments.length, 3);

  // Deallocate ₹5,000 settlement -> balance restores to 5,000, PARTIAL
  const settToDealloc = allocMore.body.data.allocations.find((a) => a.amount === '5000.00' && a.status === 'ACTIVE');
  const dealloc = await request(app)
    .post(`/api/v1/receipts/${rec1.id}/deallocate`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ settlementId: settToDealloc.id, reason: 'Moved portion to newer bill' });
  assert.equal(dealloc.status, 200);
  const invPart = await request(app).get(`/api/v1/sales-invoices/${inv.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(invPart.body.data.balanceAmount, '5000.00');
  assert.equal(invPart.body.data.paymentStatus, 'PARTIAL');

  // Cancel receipt 1 -> reverses JE + remaining settlements on inv
  const cancelRes = await request(app)
    .post(`/api/v1/receipts/${rec1.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ reason: 'Cheque/cash entry duplicated by clerk' });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.data.status, 'CANCELLED');

  const invRestored = await request(app).get(`/api/v1/sales-invoices/${inv.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(invRestored.body.data.receivedAmount, '17000.00');
  assert.equal(invRestored.body.data.balanceAmount, '25000.00');
});

test('20 parallel allocations to one invoice never exceed its remaining balance', async () => {
  const inv = await createAndApproveInvoice(customerOther.id, '2', '5000', '2026-08-14'); // 10,500.00

  // Create 20 approved receipts of ₹1,000 each
  const receipts = [];
  for (let i = 0; i < 20; i += 1) {
    const r = await request(app)
      .post('/api/v1/receipts')
      .set('Authorization', `Bearer ${tokens.AC}`)
      .send({
        customerId: customerOther.id,
        receiptDate: '2026-08-15',
        receivedAmount: '1000.00',
        paymentMode: 'CASH',
        submit: true,
      });
    assert.equal(r.status, 201);
    receipts.push(r.body.data);
  }

  // Fire 20 parallel allocations of ₹1,000 each against one ₹10,500 invoice
  const results = await Promise.all(
    receipts.map((r) =>
      request(app)
        .post(`/api/v1/receipts/${r.id}/allocate`)
        .set('Authorization', `Bearer ${tokens.AC}`)
        .send({ allocations: [{ invoiceId: inv.id, amount: '1000.00' }] })
    )
  );

  const succeeded = results.filter((r) => r.status === 200);
  const failed = results.filter((r) => r.status === 422 && r.body.error.code === 'ALLOCATION_EXCEEDS_BALANCE');
  assert.equal(succeeded.length, 10);
  assert.equal(failed.length, 10);

  const invFinal = await request(app).get(`/api/v1/sales-invoices/${inv.id}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(invFinal.body.data.receivedAmount, '10000.00');
  assert.equal(invFinal.body.data.balanceAmount, '500.00');
});

test('Payment mode rules, leading-zero string preservation, spreadsheet warnings, duplicate UTR/TXN & Owner approval > 1L', async () => {
  // Receipt > 1,00,000 waits for Owner approval (no auto-approve)
  const bigRct = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-16',
      receivedAmount: '150000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: bankAccount.id,
      utr: '00098765432101234567',
      transactionId: '1.23E+11', // triggers LOOKS_LIKE_SPREADSHEET_NUMBER warning if unacknowledged
      submit: true,
    });
  // Recommended/spreadsheet warning blocks without acknowledgeWarnings: true
  assert.equal(bigRct.status, 422);
  assert.equal(bigRct.body.error.details.requiresAcknowledgement, true);

  // Numeric RRN rejected cleanly as non-string
  const numericRrn = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-16',
      receivedAmount: '150000.00',
      paymentMode: 'UPI',
      companyBankAccountId: bankAccount.id,
      rrn: 123456789012,
    });
  assert.equal(numericRrn.status, 422);

  // Acknowledge warnings + 20-digit UTR with leading zeros -> PENDING_APPROVAL -> Owner approves
  const okBig = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-16',
      receivedAmount: '150000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: bankAccount.id,
      utr: '00098765432101234567',
      acknowledgeWarnings: true,
      submit: true,
    });
  assert.equal(okBig.status, 201, JSON.stringify(okBig.body));
  assert.equal(okBig.body.data.status, 'PENDING_APPROVAL');
  assert.equal(okBig.body.data.utr, '00098765432101234567');

  // AC cannot self-approve or approve > 1L Owner tier
  const acApprove = await request(app).post(`/api/v1/receipts/${okBig.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({});
  assert.equal(acApprove.status, 403);

  const owApprove = await request(app).post(`/api/v1/receipts/${okBig.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});
  assert.equal(owApprove.status, 200);
  assert.equal(owApprove.body.data.status, 'APPROVED');

  // Duplicate UTR caught with DUPLICATE_PAYMENT_REFERENCE, allowed with confirmDuplicate: true
  const dupUtr = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-17',
      receivedAmount: '5000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: bankAccount.id,
      utr: '00098765432101234567',
    });
  assert.equal(dupUtr.status, 409);
  assert.equal(dupUtr.body.error.code, 'DUPLICATE_PAYMENT_REFERENCE');

  const confirmedDup = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-17',
      receivedAmount: '5000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: bankAccount.id,
      utr: '00098765432101234567',
      confirmDuplicate: true,
    });
  assert.equal(confirmedDup.status, 201);
  assert.equal(confirmedDup.body.data.confirmDuplicate, true);

  // CHEQUE requires instrumentNumber
  const badCheque = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-17',
      receivedAmount: '5000.00',
      paymentMode: 'CHEQUE',
      companyBankAccountId: bankAccount.id,
    });
  assert.equal(badCheque.status, 422);
});

test('Attachments hardening (magic bytes, post-approval add, post-approval delete blocked, preview CSP/nosniff, signed link, RBAC, reconciled lock)', async () => {
  const rRes = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-18',
      receivedAmount: '10000.00',
      paymentMode: 'CASH',
      submit: true,
    });
  assert.equal(rRes.status, 201);
  const receiptId = rRes.body.data.id;

  // Magic-byte rejection on spoofed .png containing plain text
  const badFile = await request(app)
    .post(`/api/v1/receipts/${receiptId}/attachments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .attach('file', Buffer.from('MZ_FAKE_EXE_NOT_PNG'), 'fake_receipt.png');
  assert.equal(badFile.status, 422);

  // Upload multiple real attachments (PNG + PDF) even AFTER approval
  const up1 = await request(app)
    .post(`/api/v1/receipts/${receiptId}/attachments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .attach('file', VALID_PNG, 'upi_screenshot_1.png');
  assert.equal(up1.status, 201);

  const up2 = await request(app)
    .post(`/api/v1/receipts/${receiptId}/attachments`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .attach('file', VALID_PDF, 'bank_advice_2.pdf');
  assert.equal(up2.status, 201);
  const attId = up1.body.data.id;

  // Attachment never makes receipt reconciled
  const checkRct = await request(app).get(`/api/v1/receipts/${receiptId}`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(checkRct.body.data.reconciliationStatus, 'NOT_RECONCILED');
  assert.equal(checkRct.body.data.attachments.length, 2);

  // Delete AFTER approval MUST be refused
  const delAfterAppr = await request(app)
    .delete(`/api/v1/receipts/${receiptId}/attachments/${attId}`)
    .set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(delAfterAppr.status, 409);

  // Unauthorized user (PM or SE without receipts.attachments.view) refused preview/download
  const sePreview = await request(app)
    .get(`/api/v1/receipts/${receiptId}/attachments/${attId}/preview`)
    .set('Authorization', `Bearer ${tokens.SE}`);
  assert.equal(sePreview.status, 403);

  // Signed link issuance + secure preview & download headers + activity_log recorded
  const urlRes = await request(app)
    .get(`/api/v1/receipts/${receiptId}/attachments/${attId}/url`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(urlRes.status, 200);
  const { previewUrl, downloadUrl } = urlRes.body.data;

  const prevRes = await request(app).get(previewUrl).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(prevRes.status, 200);
  assert.equal(prevRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(prevRes.headers['content-security-policy'], 'sandbox');
  assert.equal(prevRes.headers['cache-control'], 'private, no-store');
  assert.match(prevRes.headers['content-disposition'], /^inline;/);

  const dlRes = await request(app).get(downloadUrl).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(dlRes.status, 200);
  assert.match(dlRes.headers['content-disposition'], /^attachment;/);

  const accessLogs = await prisma.activityLog.count({
    where: { entityType: 'receipt', entityId: receiptId, action: { in: ['ATTACHMENT_PREVIEWED', 'ATTACHMENT_DOWNLOADED'] } },
  });
  assert.ok(accessLogs >= 2);

  // Reconciled receipt refuses cancellation
  await prisma.receipt.update({
    where: { id: receiptId },
    data: { reconciliationStatus: 'RECONCILED', reconciledAt: new Date() },
  });
  const cancelRecon = await request(app)
    .post(`/api/v1/receipts/${receiptId}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Try cancelling reconciled' });
  assert.equal(cancelRecon.status, 409);
  assert.equal(cancelRecon.body.error.code, 'RECEIPT_RECONCILED');
});

test('Outstanding, customer payment history, and ageing report agree to the paisa with GL ledger', async () => {
  const outRes = await request(app)
    .get(`/api/v1/customers/${customer.id}/outstanding?asOfDate=2026-09-30`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(outRes.status, 200, JSON.stringify(outRes.body));
  const out = outRes.body.data;
  // Opening + invoices - receipts (all on customer's 1100 ledger control account) === openInvoicesTotal - unallocatedCreditsTotal
  assert.equal(out.ledgerBalance, out.netOutstanding);

  const histRes = await request(app)
    .get(`/api/v1/customers/${customer.id}/payment-history`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(histRes.status, 200);
  assert.ok(histRes.body.data.length >= 2);

  const reportRes = await request(app)
    .get('/api/v1/reports/customer-outstanding?asOfDate=2026-09-30')
    .set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(reportRes.status, 200);
  assert.ok(reportRes.body.meta.summaryTotals);
  assert.ok(reportRes.body.meta.summaryTotals.ageing);
});
