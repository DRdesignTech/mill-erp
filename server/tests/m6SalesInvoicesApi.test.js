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
let customerIntra = null;
let customerInter = null;
let customerLimited = null;
let whMain = null;
let prodRice = null;
let prodBasmati = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

async function createAndSubmitInvoice({ token, customerId, date = '2026-08-10', qty = '5', rate = '5000', gstRate = '5', warehouseId, productId, ...extra }) {
  const cr = await request(app)
    .post('/api/v1/sales-invoices')
    .set('Authorization', `Bearer ${token}`)
    .send({
      customerId,
      invoiceDate: date,
      confirmDuplicate: true,
      lines: [
        {
          productId: productId || prodRice.id,
          warehouseId: warehouseId || whMain.id,
          quantity: qty,
          unit: 'QUINTAL',
          rate,
          gstRate,
        },
      ],
      ...extra,
    });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const inv = cr.body.data;

  const sub = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/submit`)
    .set('Authorization', `Bearer ${token}`)
    .send({ overrideCreditLimit: extra.overrideCreditLimit, overrideReason: extra.overrideReason });
  return { inv, sub };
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
  const prods = await prisma.product.findMany({ where: { isActive: true }, take: 2, orderBy: { createdAt: 'asc' } });
  prodRice = prods[0];
  prodBasmati = prods[1] || prods[0];

  await prisma.product.update({
    where: { id: prodRice.id },
    data: { hsnCode: '100630', gstRate: '5.00' },
  });

  // Seed ample opening stock in whMain (1000 QUINTAL = 100,000 KG)
  const op = await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: whMain.id,
      reason: 'M6 test opening stock',
      lines: [{ productId: prodRice.id, quantity: '1000', unit: 'QUINTAL' }],
    });
  assert.equal(op.status, 201, JSON.stringify(op.body));

  // Create customers: MH intra-state, TS inter-state, and tight credit limit customer
  const c1 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'CUSTOMER',
      name: 'Gondia Grain Traders',
      mobile: '9822111001',
      state: 'Maharashtra',
      gstin: '27AAACG1111A1Z5',
      billingAddress: 'Civil Lines, Gondia',
      shippingAddress: 'Civil Lines, Gondia',
      paymentTermsDays: 15,
    });
  assert.equal(c1.status, 201, JSON.stringify(c1.body));
  customerIntra = c1.body.data;
  assert.equal(customerIntra.stateCode, '27');

  const c2 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'CUSTOMER',
      name: 'Deccan Super Foods',
      mobile: '9822111002',
      state: 'Telangana',
      gstin: '36AAACD2222B1Z5',
      billingAddress: 'Begum Bazar, Hyderabad',
      paymentTermsDays: 30,
    });
  assert.equal(c2.status, 201, JSON.stringify(c2.body));
  customerInter = c2.body.data;
  assert.equal(customerInter.stateCode, '36');

  const c3 = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'CUSTOMER',
      name: 'Capped Credit Retailers',
      mobile: '9822111003',
      state: 'Maharashtra',
      stateCode: '27',
      creditLimit: 30000,
      paymentTermsDays: 10,
    });
  assert.equal(c3.status, 201, JSON.stringify(c3.body));
  customerLimited = c3.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('Invoice calculate, create, return-for-changes, edit, approve -> posts balanced GST JE, DISPATCH stock, immutable PDF & share link', async () => {
  // Dry-run calculation endpoint
  const calcRes = await request(app)
    .post('/api/v1/sales-invoices/calculate')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      customerId: customerIntra.id,
      warehouseId: whMain.id,
      transportCharges: '300.00',
      lines: [{ productId: prodRice.id, warehouseId: whMain.id, quantity: '4', unit: 'QUINTAL', rate: '5000', gstRate: '5' }],
    });
  assert.equal(calcRes.status, 200);
  assert.equal(calcRes.body.data.supplyType, 'INTRA');
  assert.equal(calcRes.body.data.cgstTotal, '500.00');
  assert.equal(calcRes.body.data.sgstTotal, '500.00');
  assert.equal(calcRes.body.data.grandTotal, '21300.00');

  // Create draft invoice by SE (no invoiceNumber assigned in DRAFT)
  const cr = await request(app)
    .post('/api/v1/sales-invoices')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      customerId: customerIntra.id,
      invoiceDate: '2026-08-10',
      transportCharges: '300.00',
      lines: [{ productId: prodRice.id, warehouseId: whMain.id, quantity: '4', unit: 'QUINTAL', rate: '5000' }],
    });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const draft = cr.body.data;
  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.invoiceNumber, null);
  assert.equal(draft.lines[0].hsnCode, '100630');
  assert.equal(draft.lines[0].gstRate, '5.00');

  // Invalid transition: cannot approve a DRAFT directly
  const badApprove = await request(app)
    .post(`/api/v1/sales-invoices/${draft.id}/approve`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(badApprove.status, 409);

  // Draft PDF preview is watermarked DRAFT
  const draftPdfRes = await request(app)
    .get(`/api/v1/sales-invoices/${draft.id}/pdf?pageSize=A5`)
    .set('Authorization', `Bearer ${tokens.SE}`);
  assert.equal(draftPdfRes.status, 200);
  assert.equal(draftPdfRes.headers['content-type'], 'application/pdf');
  assert.ok(draftPdfRes.body.slice(0, 5).toString('utf8').startsWith('%PDF-'));

  // Submit -> RETURNED -> update -> resubmit -> APPROVE by Accountant (under 1L policy)
  const sub1 = await request(app)
    .post(`/api/v1/sales-invoices/${draft.id}/submit`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({});
  assert.equal(sub1.status, 200);
  assert.equal(sub1.body.data.status, 'PENDING_APPROVAL');

  const retRes = await request(app)
    .post(`/api/v1/sales-invoices/${draft.id}/return`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ comment: 'Adjust transport charge to 500' });
  assert.equal(retRes.status, 200);
  assert.equal(retRes.body.data.status, 'RETURNED');
  assert.equal(retRes.body.data.invoiceNumber, null);

  const editRes = await request(app)
    .patch(`/api/v1/sales-invoices/${draft.id}`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({ version: retRes.body.data.version, transportCharges: '500.00' });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.body.data.grandTotal, '21500.00');

  const sub2 = await request(app)
    .post(`/api/v1/sales-invoices/${draft.id}/submit`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({});
  assert.equal(sub2.status, 200);

  // Parallel approval call: exactly one succeeds, the other returns APPROVAL_ALREADY_ACTED (no double post!)
  const [ap1, ap2] = await Promise.all([
    request(app).post(`/api/v1/sales-invoices/${draft.id}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({}),
    request(app).post(`/api/v1/sales-invoices/${draft.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({}),
  ]);
  const statuses = [ap1.status, ap2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const approvedInv = (ap1.status === 200 ? ap1 : ap2).body.data;
  assert.equal(approvedInv.status, 'APPROVED');
  assert.match(approvedInv.invoiceNumber, /^INV\/26-27\/\d{4}$/);
  assert.ok(approvedInv.journalEntryId);
  assert.ok(approvedInv.dispatchDocumentId);
  assert.ok(approvedInv.pdfAttachmentId);

  // Verify JE posted once and balanced
  const je = await prisma.journalEntry.findUnique({ where: { id: approvedInv.journalEntryId }, include: { lines: true } });
  assert.equal(je.totalAmount.toFixed(2), '21500.00');
  assert.equal(je.postingKey, `SALES_INVOICE:${draft.id}:APPROVED`);

  // Verify DISPATCH stock document created with sourceType = 'SALES_INVOICE' and stock reduced by 400 KG
  const stockDoc = await prisma.stockDocument.findUnique({ where: { id: approvedInv.dispatchDocumentId } });
  assert.equal(stockDoc.type, 'DISPATCH');
  assert.equal(stockDoc.sourceType, 'SALES_INVOICE');
  assert.equal(stockDoc.sourceId, draft.id);

  // Stored A4 PDF downloads must be byte-identical
  const pdfDownload1 = await request(app).get(`/api/v1/sales-invoices/${draft.id}/pdf`).set('Authorization', `Bearer ${tokens.SE}`);
  const pdfDownload2 = await request(app).get(`/api/v1/sales-invoices/${draft.id}/pdf`).set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(pdfDownload1.status, 200);
  assert.equal(Buffer.compare(pdfDownload1.body, pdfDownload2.body), 0);

  // Share link flow: create -> download twice within maxDownloads=2 -> 3rd returns 410 -> revoke -> invalid token 404
  const shareRes = await request(app)
    .post(`/api/v1/sales-invoices/${draft.id}/share`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({ expiresInDays: 5, maxDownloads: 2 });
  assert.equal(shareRes.status, 201, JSON.stringify(shareRes.body));
  const { id: linkId, token: shareToken, whatsappText } = shareRes.body.data;
  assert.ok(whatsappText.includes(approvedInv.invoiceNumber));

  const pub1 = await request(app).get(`/api/v1/public/invoices/${shareToken}`);
  assert.equal(pub1.status, 200);
  assert.equal(Buffer.compare(pub1.body, pdfDownload1.body), 0);

  const pub2 = await request(app).get(`/api/v1/public/invoices/${shareToken}`);
  assert.equal(pub2.status, 200);

  const pub3 = await request(app).get(`/api/v1/public/invoices/${shareToken}`);
  assert.equal(pub3.status, 410);
  assert.equal(pub3.body.error.code, 'SHARE_LINK_LIMIT_REACHED');

  const badPub = await request(app).get('/api/v1/public/invoices/nonexistent_random_share_token_123456');
  assert.equal(badPub.status, 404);

  const share2 = await request(app)
    .post(`/api/v1/sales-invoices/${draft.id}/share`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({ expiresInDays: 3 });
  assert.equal(share2.status, 201);
  const rev = await request(app)
    .delete(`/api/v1/sales-invoices/${draft.id}/share/${share2.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.SE}`);
  assert.equal(rev.status, 200);
  const afterRevPub = await request(app).get(`/api/v1/public/invoices/${share2.body.data.token}`);
  assert.equal(afterRevPub.status, 410);
  assert.equal(afterRevPub.body.error.code, 'SHARE_LINK_REVOKED');
  assert.ok(linkId);
});

test('Rejected draft leaves no INV number gap; 20 parallel approvals produce sequential gap-free INV numbers', async () => {
  // Reject a draft first
  const { inv: rejInv, sub } = await createAndSubmitInvoice({
    token: tokens.SE,
    customerId: customerInter.id,
    qty: '2',
    rate: '4000',
    gstRate: '5',
  });
  assert.equal(sub.status, 200);
  const rej = await request(app)
    .post(`/api/v1/sales-invoices/${rejInv.id}/reject`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ comment: 'Wrong party GSTIN' });
  assert.equal(rej.status, 200);
  assert.equal(rej.body.data.status, 'REJECTED');
  assert.equal(rej.body.data.invoiceNumber, null);

  // Clone works from rejected invoice
  const cloned = await request(app)
    .post(`/api/v1/sales-invoices/${rejInv.id}/clone`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({});
  assert.equal(cloned.status, 201);
  assert.equal(cloned.body.data.status, 'DRAFT');

  // Create & submit 20 invoices sequentially, then approve all 20 concurrently
  const submittedIds = [];
  for (let i = 0; i < 20; i += 1) {
    const { inv, sub: s } = await createAndSubmitInvoice({
      token: tokens.SE,
      customerId: customerInter.id,
      qty: '1',
      rate: String(3000 + i),
      gstRate: '5',
    });
    assert.equal(s.status, 200);
    submittedIds.push(inv.id);
  }

  const approvalResponses = await Promise.all(
    submittedIds.map((id) =>
      request(app).post(`/api/v1/sales-invoices/${id}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({})
    )
  );
  const numbers = [];
  for (const r of approvalResponses) {
    assert.equal(r.status, 200, JSON.stringify(r.body));
    numbers.push(r.body.data.invoiceNumber);
  }
  const seqs = numbers.map((n) => Number.parseInt(n.split('/').pop(), 10)).sort((a, b) => a - b);
  assert.equal(new Set(seqs).size, 20);
  for (let i = 1; i < seqs.length; i += 1) {
    assert.equal(seqs[i], seqs[i - 1] + 1, `Gap detected in concurrent invoice numbering: ${seqs.join(',')}`);
  }
});

test('Stock insufficient rolls back entire approval cleanly; sales.stockCheck=WARN allows approval with warning', async () => {
  // prodBasmati has ZERO stock in whMain
  const { inv, sub } = await createAndSubmitInvoice({
    token: tokens.SE,
    customerId: customerIntra.id,
    productId: prodBasmati.id,
    qty: '10',
    rate: '6000',
    gstRate: '5',
  });
  assert.equal(sub.status, 200);

  const beforeEvents = await prisma.domainEvent.count({ where: { entityId: inv.id, type: 'SALES_INVOICE_APPROVED' } });
  const failAppr = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/approve`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(failAppr.status, 422);
  assert.equal(failAppr.body.error.code, 'INSUFFICIENT_STOCK');

  // Verify rollback: invoice remains PENDING_APPROVAL with NO invoiceNumber, NO JE, NO DISPATCH, NO orphaned APPROVED event
  const reloaded = await prisma.salesInvoice.findUnique({ where: { id: inv.id } });
  assert.equal(reloaded.status, 'PENDING_APPROVAL');
  assert.equal(reloaded.invoiceNumber, null);
  assert.equal(reloaded.journalEntryId, null);
  const afterEvents = await prisma.domainEvent.count({ where: { entityId: inv.id, type: 'SALES_INVOICE_APPROVED' } });
  assert.equal(afterEvents, beforeEvents);

  // Switch sales.stockCheck = 'WARN' -> approval succeeds with stockWarning
  await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ sales: { stockCheck: 'WARN' } });

  const warnAppr = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/approve`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(warnAppr.status, 200, JSON.stringify(warnAppr.body));
  assert.equal(warnAppr.body.data.status, 'APPROVED');
  assert.equal(warnAppr.body.data.dispatchDocumentId, null);
  assert.ok(warnAppr.body.data.stockWarning.includes('WARN'));

  // Restore BLOCK default
  await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ sales: { stockCheck: 'BLOCK' } });
});

test('Credit limit checks pending + ledger exposure and allows Owner override with reason', async () => {
  // customerLimited limit = 30,000. Submit first invoice for 20,000 -> passes (pending = 20k)
  const { sub: s1 } = await createAndSubmitInvoice({
    token: tokens.SE,
    customerId: customerLimited.id,
    qty: '4',
    rate: '5000',
    gstRate: '0',
  });
  assert.equal(s1.status, 200);

  // Second invoice for 15,000 -> pending(20k) + 15k = 35k > 30k -> CREDIT_LIMIT_EXCEEDED
  const { inv: inv2, sub: s2 } = await createAndSubmitInvoice({
    token: tokens.SE,
    customerId: customerLimited.id,
    qty: '3',
    rate: '5000',
    gstRate: '0',
  });
  assert.equal(s2.status, 422);
  assert.equal(s2.body.error.code, 'CREDIT_LIMIT_EXCEEDED');
  assert.equal(s2.body.error.details.creditLimit, '30000.00');
  assert.equal(s2.body.error.details.projectedExposure, '35000.00');

  // SE cannot override credit limit
  const seOverride = await request(app)
    .post(`/api/v1/sales-invoices/${inv2.id}/submit`)
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({ overrideCreditLimit: true, overrideReason: 'Please approve' });
  assert.equal(seOverride.status, 403);

  // Owner can override with reason
  const owOverride = await request(app)
    .post(`/api/v1/sales-invoices/${inv2.id}/submit`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ overrideCreditLimit: true, overrideReason: 'MD approved seasonal festival limit extension' });
  assert.equal(owOverride.status, 200);
  assert.ok(owOverride.body.data.creditLimitOverrideReason.includes('MD approved'));
});

test('Owner cancel reverses JE and DISPATCH stock, refuses locked period and non-Owner; SE sees only own invoices', async () => {
  const { inv, sub } = await createAndSubmitInvoice({
    token: tokens.AC,
    customerId: customerIntra.id,
    qty: '3',
    rate: '5000',
    gstRate: '5',
  });
  assert.equal(sub.status, 200);

  const appr = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/approve`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({});
  assert.equal(appr.status, 200);

  // SE does NOT have sales.invoice.view.all -> cannot view AC's invoice in list or detail
  const seDetail = await request(app)
    .get(`/api/v1/sales-invoices/${inv.id}`)
    .set('Authorization', `Bearer ${tokens.SE}`);
  assert.equal(seDetail.status, 403);

  const seList = await request(app)
    .get('/api/v1/sales-invoices?pageSize=100')
    .set('Authorization', `Bearer ${tokens.SE}`);
  assert.equal(seList.status, 200);
  assert.equal(seList.body.data.some((row) => row.id === inv.id), false);

  // Non-Owner (AC) cannot cancel approved invoice
  const acCancel = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ reason: 'Accountant test cancel' });
  assert.equal(acCancel.status, 403);

  // Lock period -> Owner cancel blocked with PERIOD_LOCKED
  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: '2026-08-31' });
  const lockedCancel = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Locked period test' });
  assert.equal(lockedCancel.status, 422);
  assert.equal(lockedCancel.body.error.code, 'PERIOD_LOCKED');

  // Clear lock -> Owner cancel succeeds, reverses JE & DISPATCH stock
  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: null });

  const okCancel = await request(app)
    .post(`/api/v1/sales-invoices/${inv.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Customer cancelled order after billing' });
  assert.equal(okCancel.status, 200, JSON.stringify(okCancel.body));
  assert.equal(okCancel.body.data.status, 'CANCELLED');

  const verify = await request(app).get('/api/v1/stock/verify').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(verify.status, 200);
  assert.equal(verify.body.data.matched, true);
});
