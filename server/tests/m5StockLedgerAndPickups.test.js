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

const tokens = {};
let vendor = null;
let transporter = null;
let vehicle1 = null;
let whMain = null;
let whSecond = null;
let prodQuintal = null;
let prodBag = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

async function createAndApprovePurchase({ qtyQuintal = '100', qtyBag = '40' } = {}) {
  const lines = [];
  if (qtyQuintal) {
    lines.push({ productId: prodQuintal.id, quantity: qtyQuintal, unit: 'QUINTAL', rate: '2500.00', taxRate: '0' });
  }
  if (qtyBag) {
    lines.push({ productId: prodBag.id, quantity: qtyBag, unit: 'BAG', bagWeightKg: '50', rate: '1800.00', taxRate: '0' });
  }

  const createRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-08-01',
      vendorId: vendor.id,
      billNumber: `BILL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      lines,
    });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
  const pur = createRes.body.data;

  const subRes = await request(app)
    .post(`/api/v1/purchases/${pur.id}/submit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(subRes.status, 200, JSON.stringify(subRes.body));

  // Approve through required levels using PM, AC, OW depending on policy
  const approverOrder = [tokens.PM, tokens.AC, tokens.OW];
  let latest = subRes.body.data;
  for (const tok of approverOrder) {
    if (latest.status === 'APPROVED') break;
    const res = await request(app)
      .post(`/api/v1/purchases/${pur.id}/approve`)
      .set('Authorization', `Bearer ${tok}`)
      .send({ comment: 'Approved for M5 test' });
    if (res.status === 200) {
      latest = res.body.data;
    }
  }
  assert.equal(latest.status, 'APPROVED', `Expected APPROVED, got ${JSON.stringify(latest)}`);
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
    .send({ type: 'VENDOR', name: 'M5 Rice Mandi Vendor', mobile: '9822110001', state: 'Maharashtra' });
  assert.equal(vRes.status, 201);
  vendor = vRes.body.data;

  const tRes = await request(app)
    .post('/api/v1/parties')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'TRANSPORTER', name: 'M5 Rapid Roadlines', mobile: '9822110002', state: 'Maharashtra' });
  assert.equal(tRes.status, 201);
  transporter = tRes.body.data;

  const vehRes = await request(app)
    .post(`/api/v1/parties/${transporter.id}/vehicles`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ vehicleNumber: 'MH-35-AB-1001', vehicleType: '12-Wheeler Truck', driverName: 'Raju', driverMobile: '9822110003' });
  assert.equal(vehRes.status, 201);
  vehicle1 = vehRes.body.data;

  const whListRes = await request(app).get('/api/v1/warehouses').set('Authorization', `Bearer ${tokens.OW}`);
  assert.equal(whListRes.status, 200);
  whMain = whListRes.body.data[0];

  const wh2Res = await request(app)
    .post('/api/v1/warehouses')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ name: 'M5 Secondary Godown', address: 'Plot 2, Gondia' });
  assert.equal(wh2Res.status, 201);
  whSecond = wh2Res.body.data;

  const catsRes = await request(app).get('/api/v1/product-categories').set('Authorization', `Bearer ${tokens.OW}`);
  const catId = catsRes.body.data[0].id;

  const p1Res = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ categoryId: catId, name: 'M5 HMT Paddy', unit: 'QUINTAL', minStock: '0' });
  assert.equal(p1Res.status, 201);
  prodQuintal = p1Res.body.data;

  const p2Res = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ categoryId: catId, name: 'M5 Sona Bag Rice', unit: 'BAG', bagWeightKg: '50', minStock: '0' });
  assert.equal(p2Res.status, 201);
  prodBag = p2Res.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('1-4. Stock ledger SQL immutability, negative-stock guard, postingKey idempotency, and unit conversion', async () => {
  // Post movement using BAG (10 bags * 50kg = 500.000 KG)
  const r1 = await prisma.$transaction((tx) =>
    stockService.postMovement(tx, {
      postingKey: 'TEST:M5:IDEMP:1',
      movementDate: '2026-08-01',
      warehouseId: whMain.id,
      productId: prodBag.id,
      movementType: 'OPENING',
      enteredQuantity: '10',
      enteredUnit: 'BAG',
      bagWeightKg: '50',
      sourceType: 'STOCK_DOCUMENT',
      sourceId: '00000000-0000-4000-8000-000000000001',
      sourceNumber: 'TEST-1',
    })
  );
  assert.equal(r1.created, true);
  assert.equal(r1.movement.quantityKg.toString(), '500');

  // Re-posting same postingKey must be idempotent
  const r2 = await prisma.$transaction((tx) =>
    stockService.postMovement(tx, {
      postingKey: 'TEST:M5:IDEMP:1',
      movementDate: '2026-08-01',
      warehouseId: whMain.id,
      productId: prodBag.id,
      movementType: 'OPENING',
      enteredQuantity: '10',
      enteredUnit: 'BAG',
      bagWeightKg: '50',
      sourceType: 'STOCK_DOCUMENT',
      sourceId: '00000000-0000-4000-8000-000000000001',
    })
  );
  assert.equal(r2.created, false);
  assert.equal(r2.movement.id, r1.movement.id);

  const balBefore = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodBag.id);
  assert.equal(balBefore.toFixed(3), '500.000');

  // TON & QUINTAL conversion check
  await prisma.$transaction((tx) =>
    stockService.postMovement(tx, {
      postingKey: 'TEST:M5:TON:1',
      movementDate: '2026-08-01',
      warehouseId: whSecond.id,
      productId: prodQuintal.id,
      movementType: 'ADJUSTMENT_IN',
      enteredQuantity: '1.250',
      enteredUnit: 'TON',
      sourceType: 'STOCK_DOCUMENT',
      sourceId: '00000000-0000-4000-8000-000000000002',
    })
  );
  const tonBal = await stockService.getProductWarehouseBalance(prisma, whSecond.id, prodQuintal.id);
  assert.equal(tonBal.toFixed(3), '1250.000');

  // Raw SQL UPDATE & DELETE on stock_movements MUST fail at database trigger level
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`UPDATE "stock_movements" SET "quantity_kg" = 999 WHERE "id" = '${r1.movement.id}'::uuid`),
    /append-only/i
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`DELETE FROM "stock_movements" WHERE "id" = '${r1.movement.id}'::uuid`),
    /append-only/i
  );

  // Raw SQL INSERT into stock_movements taking balance below 0 MUST fail at database trigger level
  await assert.rejects(
    () =>
      prisma.$executeRawUnsafe(`
        INSERT INTO "stock_movements"
          ("movement_date", "warehouse_id", "product_id", "quantity_kg", "movement_type", "entered_quantity", "entered_unit", "source_type", "source_id", "posting_key")
        VALUES
          ('2026-08-02', '${whMain.id}'::uuid, '${prodBag.id}'::uuid, -600.000, 'DISPATCH', 600.000, 'KG', 'STOCK_DOCUMENT', '00000000-0000-4000-8000-000000000003'::uuid, 'RAW:NEG:TEST')
      `),
    /INSUFFICIENT_STOCK/i
  );

  // Owner enables allowNegativeStock -> outward beyond balance succeeds
  const negOnRes = await request(app)
    .put('/api/v1/stock/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ inventory: { allowNegativeStock: true } });
  assert.equal(negOnRes.status, 200);

  await prisma.$transaction((tx) =>
    stockService.postMovement(tx, {
      postingKey: 'TEST:M5:ALLOWNEG:1',
      movementDate: '2026-08-02',
      warehouseId: whMain.id,
      productId: prodBag.id,
      movementType: 'DISPATCH',
      enteredQuantity: '600',
      enteredUnit: 'KG',
      sourceType: 'STOCK_DOCUMENT',
      sourceId: '00000000-0000-4000-8000-000000000004',
    })
  );
  const negBal = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodBag.id);
  assert.equal(negBal.toFixed(3), '-100.000');

  // Reverse the negative dispatch & disable allowNegativeStock again
  const movNeg = await prisma.stockMovement.findUnique({ where: { postingKey: 'TEST:M5:ALLOWNEG:1' } });
  await prisma.$transaction((tx) =>
    stockService.reverseMovement(tx, {
      movementId: movNeg.id,
      postingKey: 'TEST:M5:ALLOWNEG:REV',
      reversalDate: '2026-08-02',
      reason: 'Cleanup negative test',
    })
  );
  const negOffRes = await request(app)
    .put('/api/v1/stock/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ inventory: { allowNegativeStock: false } });
  assert.equal(negOffRes.status, 200);
});

test('5-13. Pickups lifecycle, partial & excess weights, weighbridge tolerance, vehicle uniqueness, attachments & Owner receipt correction', async () => {
  // 5. Reject pickup against DRAFT purchase
  const draftRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-08-01',
      vendorId: vendor.id,
      lines: [{ productId: prodQuintal.id, quantity: '20', unit: 'QUINTAL', rate: '2500.00' }],
    });
  assert.equal(draftRes.status, 201);
  const draftPur = draftRes.body.data;

  const badPkp = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: draftPur.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-02',
      pickupPersonName: 'Ramesh',
      lines: [{ purchaseLineId: draftPur.lines[0].id, orderedQuantity: '10' }],
    });
  assert.equal(badPkp.status, 409);
  assert.equal(badPkp.body.error.code, 'PURCHASE_NOT_APPROVED');

  // Create approved purchase: 100 QUINTAL + 40 BAG (50kg)
  const pur = await createAndApprovePurchase({ qtyQuintal: '100', qtyBag: '40' });
  const qLine = pur.lines.find((l) => l.productId === prodQuintal.id);
  const bLine = pur.lines.find((l) => l.productId === prodBag.id);

  // 6. Create Pickup 1 for 60q + 40 bags using vehicle1
  const pkp1Res = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-02',
      expectedDeliveryDate: '2026-08-03',
      pickupPersonName: 'Ramesh Verma',
      pickupPersonMobile: '9822000004',
      vehicleId: vehicle1.id,
      lines: [
        { purchaseLineId: qLine.id, orderedQuantity: '60' },
        { purchaseLineId: bLine.id, orderedQuantity: '40' },
      ],
    });
  assert.equal(pkp1Res.status, 201, JSON.stringify(pkp1Res.body));
  const pkp1 = pkp1Res.body.data;
  assert.ok(pkp1.pickupNumber.startsWith('PKP/26-27/'));
  assert.equal(pkp1.status, 'PENDING');
  assert.equal(pkp1.orderedWeightKg, '8000.000'); // 60*100 + 40*50

  // 12. Same active vehicle on a second pickup must be blocked!
  const dupVehRes = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-02',
      pickupPersonName: 'Ramesh Verma',
      vehicleNumber: 'MH 35 AB 1001',
      lines: [{ purchaseLineId: qLine.id, orderedQuantity: '10' }],
    });
  assert.equal(dupVehRes.status, 409);
  assert.equal(dupVehRes.body.error.code, 'VEHICLE_ALREADY_ON_ACTIVE_PICKUP');

  // 6b. Exceeding remaining qty (only 40q left on qLine, try 41q) -> 422 PICKUP_QTY_EXCEEDED
  const overPkpRes = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-02',
      pickupPersonName: 'Ramesh Verma',
      lines: [{ purchaseLineId: qLine.id, orderedQuantity: '41' }],
    });
  assert.equal(overPkpRes.status, 422);
  assert.equal(overPkpRes.body.error.code, 'PICKUP_QTY_EXCEEDED');

  // 7. Create a temp 40q pickup and cancel it -> verify remaining qty returns to 40q
  const pkpTempRes = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-02',
      pickupPersonName: 'Suresh',
      vehicleNumber: 'MH-35-ZZ-9999',
      lines: [{ purchaseLineId: qLine.id, orderedQuantity: '40' }],
    });
  assert.equal(pkpTempRes.status, 201);
  const cancelTemp = await request(app)
    .post(`/api/v1/pickups/${pkpTempRes.body.data.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ reason: 'Vehicle breakdown before dispatch' });
  assert.equal(cancelTemp.status, 200);
  assert.equal(cancelTemp.body.data.status, 'CANCELLED');

  // 8. State machine: cannot jump PENDING -> IN_TRANSIT directly
  const jumpRes = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/mark-in-transit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({});
  assert.equal(jumpRes.status, 409);
  assert.equal(jumpRes.body.error.code, 'INVALID_STATE_TRANSITION');

  // Sequential transitions: PENDING -> PICKED_UP -> IN_TRANSIT
  const puRes = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/mark-picked-up`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({ note: 'Loaded at mandi' });
  assert.equal(puRes.status, 200);
  assert.equal(puRes.body.data.status, 'PICKED_UP');

  const trRes = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/mark-in-transit`)
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({ note: 'Left gondia highway' });
  assert.equal(trRes.status, 200);
  assert.equal(trRes.body.data.status, 'IN_TRANSIT');

  // Attach weighbridge slip PDF (magic header %PDF-1.4)
  const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
  const attRes = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/attachments`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .field('kind', 'weighbridge_slip')
    .attach('file', pdfBuf, 'wb-slip.pdf');
  assert.equal(attRes.status, 201);

  // 11. Weighbridge tolerance check: actual = 58*100 + 40*50 = 7800 KG, send gross 12000 - tare 4000 = 8000 (diff 200 > 25) -> 422 WEIGHBRIDGE_MISMATCH
  const pLineQ1 = pkp1.lines.find((l) => l.productId === prodQuintal.id);
  const pLineB1 = pkp1.lines.find((l) => l.productId === prodBag.id);

  const wbFail = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/deliver`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      deliveryDate: '2026-08-03',
      weighbridgeSlipNumber: 'WB-101',
      grossWeightKg: '12000',
      tareWeightKg: '4000',
      lines: [
        { pickupLineId: pLineQ1.id, actualQuantity: '58', varianceReason: 'Moisture loss' },
        { pickupLineId: pLineB1.id, actualQuantity: '40' },
      ],
    });
  assert.equal(wbFail.status, 422);
  assert.equal(wbFail.body.error.code, 'WEIGHBRIDGE_MISMATCH');

  // 9. Deliver Pickup 1 with short weight (58q + 40 bags = 7800 KG; weighbridge 11800 - 4000 = 7800)
  const deliver1 = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/deliver`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      deliveryDate: '2026-08-03',
      weighbridgeSlipNumber: 'WB-101',
      grossWeightKg: '11800',
      tareWeightKg: '4000',
      lines: [
        { pickupLineId: pLineQ1.id, actualQuantity: '58', varianceReason: 'Moisture loss in transit' },
        { pickupLineId: pLineB1.id, actualQuantity: '40' },
      ],
    });
  assert.equal(deliver1.status, 200, JSON.stringify(deliver1.body));
  assert.equal(deliver1.body.data.status, 'DELIVERED');
  assert.equal(deliver1.body.data.actualWeightKg, '7800.000');
  assert.equal(deliver1.body.data.varianceKg, '-200.000');
  assert.equal(deliver1.body.data.varianceFlag, true);
  assert.equal(deliver1.body.data.statusHistory.length, 4);

  // Check stock balances incremented by exact actual weight (5800kg quintal + 2000kg bags, plus earlier 500kg bag = 2500kg)
  const qBal1 = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodQuintal.id);
  const bBal1 = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodBag.id);
  assert.equal(qBal1.toFixed(3), '5800.000');
  assert.equal(bBal1.toFixed(3), '2500.000');

  // Double-delivery guard -> 409 ALREADY_DELIVERED; cancel delivered -> 409 ALREADY_DELIVERED
  const reDeliver = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/deliver`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      deliveryDate: '2026-08-03',
      lines: [
        { pickupLineId: pLineQ1.id, actualQuantity: '58' },
        { pickupLineId: pLineB1.id, actualQuantity: '40' },
      ],
    });
  assert.equal(reDeliver.status, 409);
  assert.equal(reDeliver.body.error.code, 'ALREADY_DELIVERED');

  const cancelDeliv = await request(app)
    .post(`/api/v1/pickups/${pkp1.id}/cancel`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Cannot cancel delivered' });
  assert.equal(cancelDeliv.status, 409);
  assert.equal(cancelDeliv.body.error.code, 'ALREADY_DELIVERED');

  // 10. Now vehicle1 is FREE again -> create Pickup 2 for remaining 40q and deliver EXCESS weight (42q = 4200kg)
  const pkp2Res = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur.id,
      warehouseId: whMain.id,
      pickupDate: '2026-08-04',
      pickupPersonName: 'Ramesh Verma',
      vehicleId: vehicle1.id,
      lines: [{ purchaseLineId: qLine.id, orderedQuantity: '40' }],
    });
  assert.equal(pkp2Res.status, 201);
  const pkp2 = pkp2Res.body.data;
  await request(app).post(`/api/v1/pickups/${pkp2.id}/mark-picked-up`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  await request(app).post(`/api/v1/pickups/${pkp2.id}/mark-in-transit`).set('Authorization', `Bearer ${tokens.PE}`).send({});

  const deliv2 = await request(app)
    .post(`/api/v1/pickups/${pkp2.id}/deliver`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({
      deliveryDate: '2026-08-04',
      lines: [{ pickupLineId: pkp2.lines[0].id, actualQuantity: '42', varianceReason: 'Extra sacks loaded' }],
    });
  assert.equal(deliv2.status, 200);
  assert.equal(deliv2.body.data.varianceKg, '200.000');

  const qBalAfterExcess = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodQuintal.id);
  assert.equal(qBalAfterExcess.toFixed(3), '10000.000'); // 5800 + 4200

  // 13. Receipt correction: Store Manager -> 403; Owner corrects Pickup 2 from 42q -> 40q (-200kg net change)
  const smCorrect = await request(app)
    .post(`/api/v1/pickups/${pkp2.id}/correct-receipt`)
    .set('Authorization', `Bearer ${tokens.SM}`)
    .send({ reason: 'Not allowed', lines: [{ pickupLineId: pkp2.lines[0].id, actualQuantity: '40' }] });
  assert.equal(smCorrect.status, 403);

  const owCorrect = await request(app)
    .post(`/api/v1/pickups/${pkp2.id}/correct-receipt`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      reason: 'Typo on weighbridge slip',
      correctionDate: '2026-08-04',
      lines: [{ pickupLineId: pkp2.lines[0].id, actualQuantity: '40' }],
    });
  assert.equal(owCorrect.status, 200, JSON.stringify(owCorrect.body));
  assert.equal(owCorrect.body.data.actualWeightKg, '4000.000');
  assert.equal(owCorrect.body.data.varianceKg, '0.000');
  const qBalCorrected = await stockService.getProductWarehouseBalance(prisma, whMain.id, prodQuintal.id);
  assert.equal(qBalCorrected.toFixed(3), '9800.000'); // 5800 + 4000

  // Purchase receipt summary check
  const summaryRes = await request(app)
    .get(`/api/v1/purchases/${pur.id}/receipt-summary`)
    .set('Authorization', `Bearer ${tokens.PM}`);
  assert.equal(summaryRes.status, 200);
  const sumQ = summaryRes.body.data.lines.find((l) => l.productId === prodQuintal.id);
  assert.equal(sumQ.orderedWeightKg, '10000.000');
  assert.equal(sumQ.deliveredActualWeightKg, '9800.000');
  assert.equal(sumQ.remainingToPickWeightKg, '0.000');
});
