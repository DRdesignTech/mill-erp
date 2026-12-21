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
const stockService = require('../src/services/inventory/stockService');
const { processNextJob } = require('../src/services/jobs/jobQueueService');
const { LOW_STOCK_CHECK_JOB, PICKUP_OVERDUE_JOB } = require('../src/services/inventory/inventoryJobWorker');

const tokens = {};
let vendor = null;
let whMain = null;
let whSecond = null;
let prodPaddy = null;
let prodDal = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

async function createAndApprovePurchase({ qty = '100', prodId }) {
  const createRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-08-01',
      vendorId: vendor.id,
      billNumber: `M5H-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      lines: [{ productId: prodId, quantity: qty, unit: 'QUINTAL', rate: '2000.00', taxRate: '0' }],
    });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
  const pur = createRes.body.data;

  const subRes = await request(app)
    .post(`/api/v1/purchases/${pur.id}/submit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(subRes.status, 200);

  let latest = subRes.body.data;
  for (const tok of [tokens.PM, tokens.AC, tokens.OW]) {
    if (latest.status === 'APPROVED') break;
    const res = await request(app)
      .post(`/api/v1/purchases/${pur.id}/approve`)
      .set('Authorization', `Bearer ${tok}`)
      .send({ comment: 'OK' });
    if (res.status === 200) latest = res.body.data;
  }
  assert.equal(latest.status, 'APPROVED');
  return latest;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123', seedSampleMasters: false });

  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoPass#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoPass#123');
  tokens.PE = await loginAs('purchase.exec@demo.in', 'DemoPass#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoPass#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoPass#123');

  const vRes = await request(app)
    .post('/api/v1/parties')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'VENDOR', name: 'M5 Hooks Vendor', mobile: '9822220001', state: 'Maharashtra' });
  vendor = vRes.body.data;

  const whListRes = await request(app).get('/api/v1/warehouses').set('Authorization', `Bearer ${tokens.OW}`);
  whMain = whListRes.body.data[0];

  const wh2Res = await request(app)
    .post('/api/v1/warehouses')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ name: 'M5 Transfer Godown', address: 'Plot 3' });
  whSecond = wh2Res.body.data;

  const catsRes = await request(app).get('/api/v1/product-categories').set('Authorization', `Bearer ${tokens.OW}`);
  const catId = catsRes.body.data[0].id;

  const p1Res = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ categoryId: catId, name: 'M5 Hook Paddy', unit: 'QUINTAL', minStock: '0' });
  prodPaddy = p1Res.body.data;

  const p2Res = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ categoryId: catId, name: 'M5 Hook Toor Dal', unit: 'QUINTAL', minStock: '0' });
  prodDal = p2Res.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('14-17. Opening stock, dispatch, atomic transfers (+ concurrency), adjustment approval workflow, and document reversal', async () => {
  // 17. Opening stock (50q = 5000kg) in whMain
  const opsRes = await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: whMain.id,
      lines: [{ productId: prodPaddy.id, quantity: '50', unit: 'QUINTAL' }],
    });
  assert.equal(opsRes.status, 201, JSON.stringify(opsRes.body));
  assert.ok(opsRes.body.data.documentNumber.startsWith('OPS/26-27/'));

  // Duplicate opening stock for same warehouse + product -> 409 ALREADY_POSTED
  const dupOps = await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: whMain.id,
      lines: [{ productId: prodPaddy.id, quantity: '10', unit: 'QUINTAL' }],
    });
  assert.equal(dupOps.status, 409);
  assert.equal(dupOps.body.error.code, 'ALREADY_POSTED');

  // 14. Inter-godown transfer: 20q (2000kg) from whMain -> whSecond
  const trfRes = await request(app)
    .post('/api/v1/stock/transfers')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-02',
      fromWarehouseId: whMain.id,
      toWarehouseId: whSecond.id,
      reason: 'Move to drying yard',
      lines: [{ productId: prodPaddy.id, quantity: '20', unit: 'QUINTAL' }],
    });
  assert.equal(trfRes.status, 201);
  assert.ok(trfRes.body.data.documentNumber.startsWith('TRF/26-27/'));
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whMain.id, prodPaddy.id)).toFixed(3), '3000.000');
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodPaddy.id)).toFixed(3), '2000.000');

  // Transfer exceeding whMain balance (4000 > 3000) -> 422 INSUFFICIENT_STOCK and zero movement added
  const badTrf = await request(app)
    .post('/api/v1/stock/transfers')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-02',
      fromWarehouseId: whMain.id,
      toWarehouseId: whSecond.id,
      lines: [{ productId: prodPaddy.id, quantity: '40', unit: 'QUINTAL' }],
    });
  assert.equal(badTrf.status, 422);
  assert.equal(badTrf.body.error.code, 'INSUFFICIENT_STOCK');
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whMain.id, prodPaddy.id)).toFixed(3), '3000.000');
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodPaddy.id)).toFixed(3), '2000.000');

  // Concurrent transfers between whMain and whSecond (zero deadlocks & total conserved at 5000kg)
  const [c1, c2] = await Promise.all([
    request(app)
      .post('/api/v1/stock/transfers')
      .set('Authorization', `Bearer ${tokens.SM}`)
      .send({
        documentDate: '2026-08-02',
        fromWarehouseId: whMain.id,
        toWarehouseId: whSecond.id,
        reason: 'Parallel 1',
        lines: [{ productId: prodPaddy.id, quantity: '5', unit: 'QUINTAL' }],
      }),
    request(app)
      .post('/api/v1/stock/transfers')
      .set('Authorization', `Bearer ${tokens.SM}`)
      .send({
        documentDate: '2026-08-02',
        fromWarehouseId: whSecond.id,
        toWarehouseId: whMain.id,
        reason: 'Parallel 2',
        lines: [{ productId: prodPaddy.id, quantity: '3', unit: 'QUINTAL' }],
      }),
  ]);
  assert.equal(c1.status, 201);
  assert.equal(c2.status, 201);
  const b1 = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodPaddy.id);
  const b2 = await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodPaddy.id);
  assert.equal(b1.plus(b2).toFixed(3), '5000.000');

  // 15. Dispatch 500 KG from whSecond + insufficient dispatch test
  const dspRes = await request(app)
    .post('/api/v1/stock/dispatches')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-03',
      warehouseId: whSecond.id,
      reason: 'Milling batch issue',
      lines: [{ productId: prodPaddy.id, quantity: '500', unit: 'KG' }],
    });
  assert.equal(dspRes.status, 201);
  assert.ok(dspRes.body.data.documentNumber.startsWith('DSP/26-27/'));

  const badDsp = await request(app)
    .post('/api/v1/stock/dispatches')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-03',
      warehouseId: whSecond.id,
      reason: 'Too much',
      lines: [{ productId: prodPaddy.id, quantity: '99999', unit: 'KG' }],
    });
  assert.equal(badDsp.status, 422);
  assert.equal(badDsp.body.error.code, 'INSUFFICIENT_STOCK');

  // 16. Adjustments via approval engine:
  // Small adjustment (80 KG <= 100 KG) -> 1-level approval (PM)
  const adjSmall = await request(app)
    .post('/api/v1/stock/adjustments')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-03',
      warehouseId: whMain.id,
      direction: 'OUT',
      reason: 'Cleaning loss under 100kg',
      submit: true,
      lines: [{ productId: prodPaddy.id, quantity: '80', unit: 'KG' }],
    });
  assert.equal(adjSmall.status, 201, JSON.stringify(adjSmall.body));
  assert.equal(adjSmall.body.data.status, 'PENDING_APPROVAL');
  assert.ok(adjSmall.body.data.documentNumber.startsWith('ADJ/26-27/'));

  // Stock MUST NOT have changed yet while PENDING_APPROVAL!
  const beforeSmallApp = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodPaddy.id);
  assert.equal(beforeSmallApp.toFixed(3), b1.toFixed(3));

  const appSmall = await request(app)
    .post(`/api/v1/stock/adjustments/${adjSmall.body.data.id}/approve`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ comment: 'Approved tier 1' });
  assert.equal(appSmall.status, 200);
  assert.equal(appSmall.body.data.status, 'POSTED');
  const afterSmallApp = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodPaddy.id);
  assert.equal(afterSmallApp.toFixed(3), beforeSmallApp.minus(80).toFixed(3));

  // Large adjustment (250 KG > 100 KG) -> 2-level approval (PM -> OW)
  const adjLarge = await request(app)
    .post('/api/v1/stock/adjustments')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-03',
      warehouseId: whMain.id,
      direction: 'IN',
      reason: 'Physical verification surplus',
      submit: true,
      lines: [{ productId: prodPaddy.id, quantity: '250', unit: 'KG' }],
    });
  assert.equal(adjLarge.status, 201);

  const l1 = await request(app)
    .post(`/api/v1/stock/adjustments/${adjLarge.body.data.id}/approve`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ comment: 'Level 1 checked' });
  assert.equal(l1.status, 200);
  assert.equal(l1.body.data.status, 'PENDING_APPROVAL'); // Still waiting on OW!

  const l2 = await request(app)
    .post(`/api/v1/stock/adjustments/${adjLarge.body.data.id}/approve`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ comment: 'Final approval' });
  assert.equal(l2.status, 200);
  assert.equal(l2.body.data.status, 'POSTED');

  // Reverse dispatch document -> restores 500 KG into whSecond
  const beforeRev = await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodPaddy.id);
  const revRes = await request(app)
    .post(`/api/v1/stock/documents/${dspRes.body.data.id}/reverse`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({ reason: 'Wrong batch dispatched' });
  assert.equal(revRes.status, 200);
  assert.equal(revRes.body.data.status, 'REVERSED');
  const afterRev = await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodPaddy.id);
  assert.equal(afterRev.toFixed(3), beforeRev.plus(500).toFixed(3));

  const verify = await stockService.verifyBalances();
  assert.equal(verify.matched, true);
});

test('18-20. Thresholds, low-stock alerts & auto-resolve, M4 jobs, M1 warehouse block, and M3 return & cancel hooks', async () => {
  // Set global threshold 500 KG on prodDal
  const thrRes = await request(app)
    .put('/api/v1/stock/thresholds')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({ productId: prodDal.id, minStockKg: '500', isActive: true });
  assert.equal(thrRes.status, 200);

  // Add 1000 KG opening stock in whMain -> balance > 500, no active alert
  await request(app)
    .post('/api/v1/stock/opening-stock')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-01',
      warehouseId: whMain.id,
      lines: [{ productId: prodDal.id, quantity: '10', unit: 'QUINTAL' }],
    });

  // 19. M1 Warehouse deactivation blocked while whMain / whSecond has positive stock
  const deactBlocked = await request(app)
    .post(`/api/v1/warehouses/${whSecond.id}/deactivate`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({});
  assert.equal(deactBlocked.status, 409);
  assert.equal(deactBlocked.body.error.code, 'WAREHOUSE_HAS_STOCK');

  // 18. Dispatch 600 KG of prodDal -> remaining 400 KG <= 500 KG -> immediately triggers OPEN alert & event
  const dspAlert = await request(app)
    .post('/api/v1/stock/dispatches')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-03',
      warehouseId: whMain.id,
      reason: 'Customer order dispatch',
      lines: [{ productId: prodDal.id, quantity: '600', unit: 'KG' }],
    });
  assert.equal(dspAlert.status, 201);

  const alertsRes = await request(app)
    .get(`/api/v1/stock/alerts?productId=${prodDal.id}&activeOnly=true`)
    .set('Authorization', `Bearer ${tokens.SM}`);
  assert.equal(alertsRes.status, 200);
  assert.equal(alertsRes.body.data.length, 1);
  assert.equal(alertsRes.body.data[0].status, 'OPEN');
  const alertId = alertsRes.body.data[0].id;

  const ackRes = await request(app)
    .post(`/api/v1/stock/alerts/${alertId}/acknowledge`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({});
  assert.equal(ackRes.status, 200);
  assert.equal(ackRes.body.data.status, 'ACKNOWLEDGED');

  // Trigger manual alerts check & verify event exists
  const checkRes = await request(app)
    .post('/api/v1/stock/alerts/check')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({});
  assert.equal(checkRes.status, 200);

  // Test LOW_STOCK_CHECK & PICKUP_OVERDUE background jobs execution via M4 queue
  await prisma.backgroundJob.createMany({
    data: [
      { type: LOW_STOCK_CHECK_JOB, payload: {}, status: 'QUEUED', runAfter: new Date(Date.now() - 1000) },
      { type: PICKUP_OVERDUE_JOB, payload: {}, status: 'QUEUED', runAfter: new Date(Date.now() - 1000) },
    ],
  });
  const j1 = await processNextJob();
  const j2 = await processNextJob();
  assert.equal(j1.status, 'SUCCEEDED');
  assert.equal(j2.status, 'SUCCEEDED');

  // 20a. M3 Purchase + Delivered Pickup + Open Pickup -> Purchase Return & Purchase Cancellation hooks!
  const pur1 = await createAndApprovePurchase({ qty: '20', prodId: prodDal.id }); // 2000 KG
  const purLine1 = pur1.lines[0];

  // Pickup A (8q = 800kg) -> delivered into whMain (lifts whMain prodDal from 400 -> 1200, auto-resolving alert!)
  const pkpARes = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur1.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-03',
      pickupPersonName: 'Ramesh',
      vehicleNumber: 'MH-35-MK-0001',
      lines: [{ purchaseLineId: purLine1.id, orderedQuantity: '8' }],
    });
  assert.equal(pkpARes.status, 201);
  const pkpA = pkpARes.body.data;
  await request(app).post(`/api/v1/pickups/${pkpA.id}/mark-picked-up`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  await request(app).post(`/api/v1/pickups/${pkpA.id}/mark-in-transit`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  const delivA = await request(app)
    .post(`/api/v1/pickups/${pkpA.id}/deliver`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      deliveryDate: '2026-08-03',
      lines: [{ pickupLineId: pkpA.lines[0].id, actualQuantity: '8' }],
    });
  assert.equal(delivA.status, 200);

  // Alert must now be RESOLVED automatically because 400 + 800 = 1200 > 500!
  const alertAfter = await prisma.stockAlert.findUnique({ where: { id: alertId } });
  assert.equal(alertAfter.status, 'RESOLVED');

  // Pickup B (5q = 500kg) left in PENDING (open pickup!)
  const pkpBRes = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur1.id,
      warehouseId: whMain.id,
      pickupDate: '2025-01-01',
      expectedDeliveryDate: '2025-01-03', // deliberately past due for overdue check
      pickupPersonName: 'Ramesh',
      vehicleNumber: 'MH-35-MK-0002',
      lines: [{ purchaseLineId: purLine1.id, orderedQuantity: '5' }],
    });
  assert.equal(pkpBRes.status, 201);
  const pkpB = pkpBRes.body.data;
  assert.equal(pkpB.isOverdue, true);

  // Submit return of 10q when 8q was received: missing warehouseId MUST fail on submit!
  const retNoWh = await request(app)
    .post('/api/v1/purchase-returns')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur1.id,
      returnDate: '2026-08-04',
      reason: 'Quality issue',
      lines: [{ purchaseLineId: purLine1.id, quantity: '10' }],
    });
  assert.equal(retNoWh.status, 201);
  const subNoWh = await request(app)
    .post(`/api/v1/purchase-returns/${retNoWh.body.data.id}/submit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(subNoWh.status, 422);

  // Supply warehouseId -> submit & approve -> ONLY received portion (8q = 800kg) deducted from whMain!
  const updRet = await request(app)
    .patch(`/api/v1/purchase-returns/${retNoWh.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      version: retNoWh.body.data.version,
      lines: [{ purchaseLineId: purLine1.id, warehouseId: whMain.id, quantity: '10' }],
    });
  assert.equal(updRet.status, 200);
  await request(app).post(`/api/v1/purchase-returns/${retNoWh.body.data.id}/submit`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  const appRet = await request(app).post(`/api/v1/purchase-returns/${retNoWh.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  assert.equal(appRet.status, 200);

  // Stock in whMain dropped by 800 KG (1200 -> 400 KG)!
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whMain.id, prodDal.id)).toFixed(3), '400.000');

  // Cancel the approved return -> restores 800 KG (400 -> 1200 KG)!
  const cancelRet = await request(app)
    .post(`/api/v1/purchase-returns/${retNoWh.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Return cancelled after settlement' });
  assert.equal(cancelRet.status, 200);
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whMain.id, prodDal.id)).toFixed(3), '1200.000');

  // Dispatch 1000 KG so whMain only has 200 KG left (less than Pickup A's 800 KG receipt)
  await request(app)
    .post('/api/v1/stock/dispatches')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-04',
      warehouseId: whMain.id,
      reason: 'Sold out before cancel',
      lines: [{ productId: prodDal.id, quantity: '1000', unit: 'KG' }],
    });

  // Attempting to cancel approved purchase now MUST fail with INSUFFICIENT_STOCK_TO_REVERSE & keep purchase APPROVED!
  const blockedPurCancel = await request(app)
    .post(`/api/v1/purchases/${pur1.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Should fail on stock reversal' });
  assert.equal(blockedPurCancel.status, 409);
  assert.equal(blockedPurCancel.body.error.code, 'INSUFFICIENT_STOCK_TO_REVERSE');
  const purStillApp = await prisma.purchase.findUnique({ where: { id: pur1.id } });
  assert.equal(purStillApp.status, 'APPROVED');

  // Adjust 800 KG back in, then cancel approved purchase -> cancels Pickup B & reverses Pickup A receipt!
  const adjIn = await request(app)
    .post('/api/v1/stock/adjustments')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-04',
      warehouseId: whMain.id,
      direction: 'IN',
      reason: 'Return from floor',
      submit: true,
      lines: [{ productId: prodDal.id, quantity: '800', unit: 'KG' }],
    });
  await request(app).post(`/api/v1/stock/adjustments/${adjIn.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  await request(app).post(`/api/v1/stock/adjustments/${adjIn.body.data.id}/approve`).set('Authorization', `Bearer ${tokens.OW}`).send({});

  const okPurCancel = await request(app)
    .post(`/api/v1/purchases/${pur1.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Full purchase cancellation' });
  assert.equal(okPurCancel.status, 200, JSON.stringify(okPurCancel.body));
  assert.equal(okPurCancel.body.data.status, 'CANCELLED');

  const pkpBUpdated = await prisma.pickup.findUnique({ where: { id: pkpB.id } });
  assert.equal(pkpBUpdated.status, 'CANCELLED');
  assert.equal((await stockService.getProductWarehouseBalance(prisma, whMain.id, prodDal.id)).toFixed(3), '200.000');

  // Finally empty whSecond completely and verify warehouse deactivation succeeds!
  const remWh2 = await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodPaddy.id);
  await request(app)
    .post('/api/v1/stock/transfers')
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      documentDate: '2026-08-04',
      fromWarehouseId: whSecond.id,
      toWarehouseId: whMain.id,
      reason: 'Empty godown',
      lines: [{ productId: prodPaddy.id, quantity: remWh2.toFixed(3), unit: 'KG' }],
    });
  const deactOk = await request(app)
    .post(`/api/v1/warehouses/${whSecond.id}/deactivate`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({});
  assert.equal(deactOk.status, 200);
  assert.equal(deactOk.body.data.isActive, false);
});
