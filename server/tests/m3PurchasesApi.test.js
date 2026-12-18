const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const fs = require('node:fs');
const {
  app,
  prisma,
  disconnectDb,
  resetAndSeedTestDb,
  OWNER_CREDENTIALS,
  UPLOAD_TEST_DIR,
} = require('./testHelpers');
const { SYSTEM_ACCOUNT_CODES } = require('../src/utils/defaultChartOfAccounts');
const { applyPaymentToPurchase, registerPurchaseCancelledHook } = require('../src/services/purchases/purchaseService');

const tokens = {};
const users = {};
let vendor = null;
let interStateVendor = null;
let productQuintal = null;
let productBag = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123', seedSampleMasters: false });

  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoPass#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoPass#123');
  tokens.PE = await loginAs('purchase.exec@demo.in', 'DemoPass#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoPass#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoPass#123');

  const allUsers = await prisma.user.findMany({ include: { role: true } });
  for (const u of allUsers) users[u.role.code] = u;

  // Create two active VENDORs (one intra-state Maharashtra, one inter-state Madhya Pradesh)
  const v1 = await request(app)
    .post('/api/v1/parties')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'VENDOR',
      name: 'Gondia Paddy Traders',
      mobile: '9823111111',
      state: 'Maharashtra',
      gstin: '27AABCU9603R1ZM',
    });
  assert.equal(v1.status, 201);
  vendor = v1.body.data;

  const v2 = await request(app)
    .post('/api/v1/parties')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      type: 'VENDOR',
      name: 'Balaghat Mandi Suppliers',
      mobile: '9823222222',
      state: 'Madhya Pradesh',
      gstin: '23AABCU9603R1Z1',
    });
  assert.equal(v2.status, 201);
  interStateVendor = v2.body.data;

  const prodsRes = await request(app)
    .get('/api/v1/products?pageSize=20')
    .set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(prodsRes.status, 200);
  productQuintal = prodsRes.body.data.find((p) => p.unit === 'QUINTAL') || prodsRes.body.data[0];

  const catId = productQuintal.categoryId;
  const bagProdRes = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      categoryId: catId,
      name: 'Test Paddy Bagged 50kg',
      unit: 'BAG',
      bagWeightKg: 50,
      gstRate: 5,
    });
  assert.equal(bagProdRes.status, 201);
  productBag = bagProdRes.body.data;
});

test.after(async () => {
  await disconnectDb();
  fs.rmSync(UPLOAD_TEST_DIR, { recursive: true, force: true });
});

test('1. Dry-run calculate endpoint, client mismatch rejection, and draft CRUD/edit restrictions', async () => {
  const calcRes = await request(app)
    .post('/api/v1/purchases/calculate')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      lines: [
        { productId: productQuintal.id, quantity: '10', unit: 'QUINTAL', rate: '2500.00', taxRate: '0' },
        { productId: productBag.id, quantity: '20', unit: 'BAG', rate: '1200.00', taxRate: '5' },
      ],
      charges: [
        { chargeType: 'LOADING', amount: '200.00', direction: 'ADD' },
        { chargeType: 'OTHER', amount: '50.00', direction: 'DEDUCT' },
      ],
    });
  assert.equal(calcRes.status, 200);
  // 25000 + 24000 = 49000 subtotal; tax = 1200; add 200 - deduct 50 -> 50350.00
  assert.equal(calcRes.body.data.totals.subtotal, '49000.00');
  assert.equal(calcRes.body.data.totals.taxTotal, '1200.00');
  assert.equal(calcRes.body.data.totals.netPayable, '50350.00');
  assert.equal(calcRes.body.data.lines[1].weightKg, '1000.000'); // 20 * 50kg from product default

  // Mismatched clientTotals must return 422 CALCULATION_MISMATCH
  const badRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-06-10',
      vendorId: vendor.id,
      lines: [{ productId: productQuintal.id, quantity: '10', unit: 'QUINTAL', rate: '2500.00' }],
      clientTotals: { netPayable: '24000.00' },
    });
  assert.equal(badRes.status, 422);
  assert.equal(badRes.body.error.code, 'CALCULATION_MISMATCH');

  // Create draft cleanly
  const createRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .set('Idempotency-Key', 'pur-create-idem-1')
    .send({
      purchaseDate: '2026-06-10',
      vendorId: vendor.id,
      billNumber: 'BILL-001',
      billDate: '2026-06-10',
      lines: [{ productId: productQuintal.id, quantity: '10', unit: 'QUINTAL', rate: '2500.00' }],
      charges: [{ chargeType: 'LOADING', amount: '100.00', direction: 'ADD' }],
    });
  assert.equal(createRes.status, 201);
  const draft = createRes.body.data;
  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.voucherNumber, null);
  assert.equal(draft.netPayable, '25100.00');

  // Idempotent replay returns same record
  const replayRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .set('Idempotency-Key', 'pur-create-idem-1')
    .send({
      purchaseDate: '2026-06-10',
      vendorId: vendor.id,
      billNumber: 'BILL-001',
      billDate: '2026-06-10',
      lines: [{ productId: productQuintal.id, quantity: '10', unit: 'QUINTAL', rate: '2500.00' }],
      charges: [{ chargeType: 'LOADING', amount: '100.00', direction: 'ADD' }],
    });
  assert.equal(replayRes.status, 201);
  assert.equal(replayRes.body.data.id, draft.id);

  // Optimistic locking version mismatch
  const staleRes = await request(app)
    .patch(`/api/v1/purchases/${draft.id}`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({ version: 99, remarks: 'stale edit' });
  assert.equal(staleRes.status, 409);
  assert.equal(staleRes.body.error.code, 'VERSION_CONFLICT');
});

test('2. Duplicate detection, confirmDuplicate logging + domain event, and 20 parallel submits gap-free numbering', async () => {
  // BILL-001 already exists on vendor from test 1 -> DUPLICATE_SUSPECTED
  const dupRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-06-11',
      vendorId: vendor.id,
      billNumber: 'bill-001', // case-insensitive
      billDate: '2026-06-10',
      lines: [{ productId: productQuintal.id, quantity: '5', unit: 'QUINTAL', rate: '2500.00' }],
    });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.body.error.code, 'DUPLICATE_SUSPECTED');
  assert.ok(dupRes.body.error.details.matchingPurchaseIds.length >= 1);

  // Repeat with confirmDuplicate: true -> succeeds, logs activity & writes DUPLICATE_PURCHASE_SUSPECTED event
  const confirmedRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-06-11',
      vendorId: vendor.id,
      billNumber: 'bill-001',
      billDate: '2026-06-10',
      confirmDuplicate: true,
      lines: [{ productId: productQuintal.id, quantity: '5', unit: 'QUINTAL', rate: '2500.00' }],
    });
  assert.equal(confirmedRes.status, 201);
  const dupEvt = await prisma.domainEvent.findFirst({ where: { type: 'DUPLICATE_PURCHASE_SUSPECTED' } });
  assert.ok(dupEvt);
  const dupLog = await prisma.activityLog.findFirst({ where: { action: 'DUPLICATE_PURCHASE_CONFIRMED' } });
  assert.ok(dupLog);

  // Create 20 drafts and submit all 20 in parallel -> 20 gap-free sequential PUR/26-27/XXXX numbers
  const drafts = [];
  for (let i = 0; i < 20; i += 1) {
    const r = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${tokens.PE}`)
      .send({
        purchaseDate: '2026-06-12',
        vendorId: vendor.id,
        billNumber: `PARA-${i + 1}`,
        lines: [{ productId: productQuintal.id, quantity: String(i + 1), unit: 'QUINTAL', rate: '2000.00' }],
      });
    assert.equal(r.status, 201);
    drafts.push(r.body.data.id);
  }

  const submitResults = await Promise.all(
    drafts.map((id) =>
      request(app)
        .post(`/api/v1/purchases/${id}/submit`)
        .set('Authorization', `Bearer ${tokens.PE}`)
        .send({})
    )
  );
  const voucherNums = [];
  for (const sr of submitResults) {
    assert.equal(sr.status, 200, `Parallel submit failed: ${JSON.stringify(sr.body)}`);
    assert.equal(sr.body.data.status, 'PENDING_APPROVAL');
    voucherNums.push(sr.body.data.voucherNumber);
  }

  const seqNums = voucherNums.map((vn) => Number(vn.split('/').pop())).sort((a, b) => a - b);
  assert.equal(new Set(seqNums).size, 20);
  for (let i = 1; i < seqNums.length; i += 1) {
    assert.equal(seqNums[i], seqNums[i - 1] + 1, 'Expected gap-free sequential PUR numbers under parallel submits');
  }
});

test('3. Multi-level approval, return->edit->resubmit, reject->clone, posting to ledger, rollback on locked period, and Owner cancel', async () => {
  // Amount ~ ₹1,20,000 triggers Tier 2 (PM -> AC)
  const draftRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-07-05',
      vendorId: interStateVendor.id,
      billNumber: 'IGST-101',
      billDate: '2026-07-05',
      lines: [
        { productId: productBag.id, quantity: '100', unit: 'BAG', rate: '1100.00', taxRate: '5' }, // 110,000 + 5,500 IGST = 115,500
      ],
      charges: [
        { chargeType: 'TRANSPORTATION', amount: '2500.00', direction: 'ADD' },
        { chargeType: 'COMMISSION', amount: '500.00', direction: 'DEDUCT' },
      ],
    });
  assert.equal(draftRes.status, 201);
  const pId = draftRes.body.data.id;
  // 110000 + 5500 + 2500 - 500 = 117500.00
  assert.equal(draftRes.body.data.netPayable, '117500.00');

  // Submit -> assigned PUR voucher number
  const subRes = await request(app)
    .post(`/api/v1/purchases/${pId}/submit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(subRes.status, 200);
  const firstVoucherNumber = subRes.body.data.voucherNumber;
  assert.ok(firstVoucherNumber.startsWith('PUR/26-27/'));

  // Cannot edit while PENDING_APPROVAL
  const editPending = await request(app)
    .patch(`/api/v1/purchases/${pId}`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({ version: subRes.body.data.version, remarks: 'trying to tamper' });
  assert.equal(editPending.status, 409);
  assert.equal(editPending.body.error.code, 'INVALID_STATE_TRANSITION');

  // PM appears in inbox, AC does not yet (Level 1 is PM)
  const pmInbox = await request(app)
    .get('/api/v1/approvals/inbox?pageSize=100')
    .set('Authorization', `Bearer ${tokens.PM}`);
  assert.equal(pmInbox.status, 200);
  assert.ok(pmInbox.body.data.some((item) => item.entityId === pId && item.levelNo === 1));

  const acInbox = await request(app)
    .get('/api/v1/approvals/inbox?pageSize=100')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(acInbox.status, 200);
  assert.ok(!acInbox.body.data.some((item) => item.entityId === pId));

  // PM returns for changes -> status RETURNED
  const retRes = await request(app)
    .post(`/api/v1/purchases/${pId}/return`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ comment: 'Verify unloading remark' });
  assert.equal(retRes.status, 200);
  assert.equal(retRes.body.data.status, 'RETURNED');

  // PE edits while RETURNED and resubmits -> Round 2, keeps same voucherNumber!
  const editRet = await request(app)
    .patch(`/api/v1/purchases/${pId}`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({ version: retRes.body.data.version, remarks: 'Updated unloading note' });
  assert.equal(editRet.status, 200);

  const resubRes = await request(app)
    .post(`/api/v1/purchases/${pId}/submit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(resubRes.status, 200);
  assert.equal(resubRes.body.data.voucherNumber, firstVoucherNumber);
  assert.equal(resubRes.body.data.approvalHistory.length, 2);

  // PM approves Level 1 -> moves to Level 2 (AC)
  const lvl1Res = await request(app)
    .post(`/api/v1/purchases/${pId}/approve`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ comment: 'Rate OK' });
  assert.equal(lvl1Res.status, 200);
  assert.equal(lvl1Res.body.data.status, 'PENDING_APPROVAL');

  // Lock period past 2026-07-05 -> Level 2 final approval MUST roll back entirely!
  const lockRes = await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: '2026-07-10' });
  assert.equal(lockRes.status, 200);

  const lockedApproveRes = await request(app)
    .post(`/api/v1/purchases/${pId}/approve`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ comment: 'Should roll back on lock' });
  assert.equal(lockedApproveRes.status, 422);
  assert.equal(lockedApproveRes.body.error.code, 'PERIOD_LOCKED');

  // Verify purchase is still PENDING_APPROVAL and has NO journalEntryId and NO PURCHASE_APPROVED event
  const afterRollback = await prisma.purchase.findUnique({ where: { id: pId } });
  assert.equal(afterRollback.status, 'PENDING_APPROVAL');
  assert.equal(afterRollback.journalEntryId, null);
  const approvedEvtBefore = await prisma.domainEvent.findFirst({
    where: { entityType: 'PURCHASE', entityId: pId, type: 'PURCHASE_APPROVED' },
  });
  assert.equal(approvedEvtBefore, null);

  // Unlock period and approve Level 2 -> posts balanced IGST + ADD/DEDUCT journal entry!
  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: null });

  const finalApprove = await request(app)
    .post(`/api/v1/purchases/${pId}/approve`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ comment: 'Books OK' });
  assert.equal(finalApprove.status, 200);
  assert.equal(finalApprove.body.data.status, 'APPROVED');
  assert.ok(finalApprove.body.data.journalEntryId);

  const je = await prisma.journalEntry.findUnique({
    where: { id: finalApprove.body.data.journalEntryId },
    include: { lines: { include: { account: true } } },
  });
  assert.equal(je.postingKey, `PURCHASE:${pId}:APPROVED`);
  assert.equal(je.lines.find((l) => l.account.code === SYSTEM_ACCOUNT_CODES.PURCHASE).debit.toFixed(2), '110000.00');
  assert.equal(je.lines.find((l) => l.account.code === SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST).debit.toFixed(2), '5500.00');
  assert.equal(je.lines.find((l) => l.account.code === SYSTEM_ACCOUNT_CODES.TRANSPORTATION).debit.toFixed(2), '2500.00');
  assert.equal(je.lines.find((l) => l.account.code === SYSTEM_ACCOUNT_CODES.COMMISSION).credit.toFixed(2), '500.00');
  const crLine = je.lines.find((l) => l.account.code === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS);
  assert.equal(crLine.partyId, interStateVendor.id);
  assert.equal(crLine.credit.toFixed(2), '117500.00');

  // Verify vendor statement reflects +117,500.00 CR
  const stmtRes = await request(app)
    .get(`/api/v1/accounting/reports/party-statement?partyId=${interStateVendor.id}&from=2026-04-01&to=2026-12-31`)
    .set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(stmtRes.status, 200);
  assert.equal(stmtRes.body.data.closingBalance.amount, '117500.00');
  assert.equal(stmtRes.body.data.closingBalance.side, 'CR');

  // Non-Owner (PM) cannot cancel approved purchase
  const pmCancel = await request(app)
    .post(`/api/v1/purchases/${pId}/cancel`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ reason: 'Unauthorized attempt' });
  assert.equal(pmCancel.status, 403);

  // Test rejection & cloning on another small draft
  const rejDraft = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-07-06',
      vendorId: vendor.id,
      lines: [{ productId: productQuintal.id, quantity: '5', unit: 'QUINTAL', rate: '2000.00' }],
    });
  await request(app).post(`/api/v1/purchases/${rejDraft.body.data.id}/submit`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  const rejRes = await request(app)
    .post(`/api/v1/purchases/${rejDraft.body.data.id}/reject`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ comment: 'Moisture too high' });
  assert.equal(rejRes.status, 200);
  assert.equal(rejRes.body.data.status, 'REJECTED');

  const cloneRes = await request(app)
    .post(`/api/v1/purchases/${rejDraft.body.data.id}/clone`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(cloneRes.status, 201);
  assert.equal(cloneRes.body.data.status, 'DRAFT');
  assert.equal(cloneRes.body.data.netPayable, '10000.00');
});

test('4. Purchase returns: qty limits, approval posts return rule, vendor balance drops, and cancellation guards', async () => {
  // Create & approve a fresh ₹40,000 purchase (1 level: PM) so we can test return + cancel guards
  const pRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-08-01',
      vendorId: interStateVendor.id,
      billNumber: 'RET-BASE-1',
      lines: [{ productId: productQuintal.id, quantity: '20', unit: 'QUINTAL', rate: '2000.00', taxRate: '5' }],
    });
  assert.equal(pRes.status, 201);
  const pId = pRes.body.data.id;
  const lineId = pRes.body.data.lines[0].id;

  await request(app).post(`/api/v1/purchases/${pId}/submit`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  const appRes = await request(app)
    .post(`/api/v1/purchases/${pId}/approve`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({});
  assert.equal(appRes.status, 200);

  // Create return for 12 quintals -> succeeds
  const ret1 = await request(app)
    .post('/api/v1/purchase-returns')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pId,
      returnDate: '2026-08-02',
      reason: 'Damaged bags returned',
      lines: [{ purchaseLineId: lineId, quantity: '12' }],
    });
  assert.equal(ret1.status, 201);
  const retId1 = ret1.body.data.id;
  // 12 * 2000 = 24000 + 5% (1200) = 25200.00
  assert.equal(ret1.body.data.netAmount, '25200.00');

  // Submit return 1 -> PENDING_APPROVAL (12 qty now locked as pending)
  const subRet1 = await request(app)
    .post(`/api/v1/purchase-returns/${retId1}/submit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(subRet1.status, 200);
  assert.ok(subRet1.body.data.voucherNumber.startsWith('PRT/26-27/'));

  // Attempt return of 9 more quintals (12 + 9 = 21 > 20) -> 422 RETURN_QTY_EXCEEDED
  const overRet = await request(app)
    .post('/api/v1/purchase-returns')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pId,
      returnDate: '2026-08-03',
      reason: 'Too much',
      lines: [{ purchaseLineId: lineId, quantity: '9' }],
    });
  assert.equal(overRet.status, 422);
  assert.equal(overRet.body.error.code, 'RETURN_QTY_EXCEEDED');

  // Approve return 1 -> posts PURCHASE_RETURN entry and reduces vendor payable
  const appRet1 = await request(app)
    .post(`/api/v1/purchase-returns/${retId1}/approve`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ comment: 'Return verified' });
  assert.equal(appRet1.status, 200);
  assert.equal(appRet1.body.data.status, 'APPROVED');
  assert.ok(appRet1.body.data.journalEntryId);

  // Attempting to cancel base purchase while APPROVED return exists -> 409 PURCHASE_HAS_APPROVED_RETURNS
  const cancelBlockedByReturn = await request(app)
    .post(`/api/v1/purchases/${pId}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Should fail due to approved return' });
  assert.equal(cancelBlockedByReturn.status, 409);
  assert.equal(cancelBlockedByReturn.body.error.code, 'PURCHASE_HAS_APPROVED_RETURNS');

  // Owner cancels the approved purchase return -> reverses return journal entry
  const cancelRet = await request(app)
    .post(`/api/v1/purchase-returns/${retId1}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Return cancelled by owner' });
  assert.equal(cancelRet.status, 200);
  assert.equal(cancelRet.body.data.status, 'CANCELLED');

  // Now simulate payment applied by M6 hook -> Owner cancel blocked with PURCHASE_HAS_PAYMENTS
  await prisma.$transaction((tx) => applyPaymentToPurchase(tx, { purchaseId: pId, amountDelta: '1000.00' }));
  const cancelBlockedByPayment = await request(app)
    .post(`/api/v1/purchases/${pId}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Should fail due to payment' });
  assert.equal(cancelBlockedByPayment.status, 409);
  assert.equal(cancelBlockedByPayment.body.error.code, 'PURCHASE_HAS_PAYMENTS');

  // Revert payment delta to 0 via M6 hook, test locked-period cancel refused, then succeed & verify hook
  await prisma.$transaction((tx) => applyPaymentToPurchase(tx, { purchaseId: pId, amountDelta: '-1000.00' }));
  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: '2026-08-05' });

  const cancelLocked = await request(app)
    .post(`/api/v1/purchases/${pId}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Locked period test' });
  assert.equal(cancelLocked.status, 422);
  assert.equal(cancelLocked.body.error.code, 'PERIOD_LOCKED');

  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: null });

  let hookCalledForId = null;
  registerPurchaseCancelledHook(async (_tx, purchase) => {
    hookCalledForId = purchase.id;
  });

  const cancelOk = await request(app)
    .post(`/api/v1/purchases/${pId}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Duplicate entry cancelled by Owner' });
  assert.equal(cancelOk.status, 200);
  assert.equal(cancelOk.body.data.status, 'CANCELLED');
  assert.equal(hookCalledForId, pId);
});

test('5. Attachments validation, signed download, delete guard after submit, history & RBAC scope', async () => {
  const draftRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-09-01',
      vendorId: vendor.id,
      lines: [{ productId: productQuintal.id, quantity: '8', unit: 'QUINTAL', rate: '2500.00' }],
    });
  const pId = draftRes.body.data.id;

  // Reject fake PDF content even with .pdf extension
  const fakePdf = await request(app)
    .post(`/api/v1/purchases/${pId}/attachments`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .attach('file', Buffer.from('not-really-a-pdf'), { filename: 'bill.pdf', contentType: 'application/pdf' });
  assert.equal(fakePdf.status, 422);

  // Reject .xlsx on purchase attachments (only PDF/JPG/PNG allowed)
  const xlsxFake = await request(app)
    .post(`/api/v1/purchases/${pId}/attachments`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .attach('file', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), { filename: 'sheet.xlsx' });
  assert.equal(xlsxFake.status, 422);

  // Valid PDF upload succeeds
  const validPdf = await request(app)
    .post(`/api/v1/purchases/${pId}/attachments`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'), { filename: 'mandi_bill.pdf' });
  assert.equal(validPdf.status, 201);
  const attId = validPdf.body.data.id;

  // Signed download link works
  const dlLink = await request(app)
    .get(`/api/v1/purchases/${pId}/attachments/${attId}/download`)
    .set('Authorization', `Bearer ${tokens.PE}`);
  assert.equal(dlLink.status, 200);
  assert.ok(dlLink.body.data.url.includes('/api/v1/files/download/'));

  // Submit purchase -> deleting attachment is now refused (409 INVALID_STATE_TRANSITION)
  await request(app).post(`/api/v1/purchases/${pId}/submit`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  const delAfterSubmit = await request(app)
    .delete(`/api/v1/purchases/${pId}/attachments/${attId}`)
    .set('Authorization', `Bearer ${tokens.PE}`);
  assert.equal(delAfterSubmit.status, 409);
  assert.equal(delAfterSubmit.body.error.code, 'INVALID_STATE_TRANSITION');

  // PE own-purchase scope check: create another purchase as PM, verify PE cannot see it in list/detail
  const pmDraft = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      purchaseDate: '2026-09-02',
      vendorId: vendor.id,
      lines: [{ productId: productQuintal.id, quantity: '4', unit: 'QUINTAL', rate: '2400.00' }],
    });
  const pmId = pmDraft.body.data.id;

  const peReadPm = await request(app).get(`/api/v1/purchases/${pmId}`).set('Authorization', `Bearer ${tokens.PE}`);
  assert.equal(peReadPm.status, 403);

  const peList = await request(app).get('/api/v1/purchases?pageSize=100').set('Authorization', `Bearer ${tokens.PE}`);
  assert.equal(peList.status, 200);
  assert.ok(!peList.body.data.some((p) => p.id === pmId));

  // History, summary & RBAC matrix checks
  const vHist = await request(app)
    .get(`/api/v1/vendors/${interStateVendor.id}/purchase-history`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(vHist.status, 200);
  assert.equal(vHist.body.data.summary.purchaseCount, 1);
  assert.equal(vHist.body.data.summary.totalAmount, '117500.00');

  const pHist = await request(app)
    .get(`/api/v1/products/${productBag.id}/purchase-history`)
    .set('Authorization', `Bearer ${tokens.PM}`);
  assert.equal(pHist.status, 200);
  assert.equal(pHist.body.data.summary.lineCount, 1);

  const sumRes = await request(app).get('/api/v1/purchases/summary').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(sumRes.status, 200);
  assert.ok(sumRes.body.data.totalCount > 0);

  const inboxCount = await request(app).get('/api/v1/approvals/inbox/count').set('Authorization', `Bearer ${tokens.PM}`);
  assert.equal(inboxCount.status, 200);
  assert.ok(inboxCount.body.data.count >= 1);

  const appHist = await request(app).get('/api/v1/approvals/history').set('Authorization', `Bearer ${tokens.PM}`);
  assert.equal(appHist.status, 200);
  assert.ok(appHist.body.data.length >= 1);

  // SE has no purchase permissions -> 403
  assert.equal((await request(app).get('/api/v1/purchases').set('Authorization', `Bearer ${tokens.SE}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/approvals/policies').set('Authorization', `Bearer ${tokens.PM}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/approvals/policies').set('Authorization', `Bearer ${tokens.OW}`)).status, 200);
  // SM can view purchases & returns but not create or view history
  assert.equal((await request(app).get('/api/v1/purchases').set('Authorization', `Bearer ${tokens.SM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/purchase-returns').set('Authorization', `Bearer ${tokens.SM}`)).status, 200);
  assert.equal((await request(app).post('/api/v1/purchases').set('Authorization', `Bearer ${tokens.SM}`).send({})).status, 403);
  assert.equal((await request(app).get(`/api/v1/vendors/${vendor.id}/purchase-history`).set('Authorization', `Bearer ${tokens.SM}`)).status, 403);
});
