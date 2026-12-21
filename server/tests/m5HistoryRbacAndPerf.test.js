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
let wh1 = null;
let prodList = [];

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123', seedSampleMasters: true });

  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoPass#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoPass#123');
  tokens.PE = await loginAs('purchase.exec@demo.in', 'DemoPass#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoPass#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoPass#123');

  const whRes = await request(app).get('/api/v1/warehouses').set('Authorization', `Bearer ${tokens.OW}`);
  wh1 = whRes.body.data[0];
  const pRes = await request(app).get('/api/v1/products?pageSize=25').set('Authorization', `Bearer ${tokens.OW}`);
  prodList = pRes.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('21. Role permissions matrix across pickups, stock operations, thresholds & settings', async () => {
  const vRes = await request(app).get('/api/v1/lookups/parties?type=VENDOR').set('Authorization', `Bearer ${tokens.OW}`);
  const vendor = vRes.body.data[0];

  const purCreate = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseDate: '2026-08-01',
      vendorId: vendor.id,
      lines: [{ productId: prodList[0].id, quantity: '50', unit: 'QUINTAL', rate: '2000.00' }],
    });
  assert.equal(purCreate.status, 201);
  const pur = purCreate.body.data;
  await request(app).post(`/api/v1/purchases/${pur.id}/submit`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  await request(app).post(`/api/v1/purchases/${pur.id}/approve`).set('Authorization', `Bearer ${tokens.PM}`).send({});
  await request(app).post(`/api/v1/purchases/${pur.id}/approve`).set('Authorization', `Bearer ${tokens.AC}`).send({});

  // PE creates pickup, PM creates another pickup -> PE cannot see PM's pickup without pickups.view.all
  const pePkp = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PE}`)
    .send({
      purchaseId: pur.id,
      warehouseId: wh1.id,
      pickupDate: '2026-08-02',
      pickupPersonName: 'Ramesh PE',
      lines: [{ purchaseLineId: pur.lines[0].id, orderedQuantity: '10' }],
    });
  assert.equal(pePkp.status, 201);

  const pmPkp = await request(app)
    .post('/api/v1/pickups')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({
      purchaseId: pur.id,
      warehouseId: wh1.id,
      pickupDate: '2026-08-02',
      pickupPersonName: 'Vikram PM',
      lines: [{ purchaseLineId: pur.lines[0].id, orderedQuantity: '10' }],
    });
  assert.equal(pmPkp.status, 201);

  // PE cannot view PM's pickup directly
  const peReadPm = await request(app)
    .get(`/api/v1/pickups/${pmPkp.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.PE}`);
  assert.equal(peReadPm.status, 403);

  // PM sees both pickups
  const pmList = await request(app).get('/api/v1/pickups').set('Authorization', `Bearer ${tokens.PM}`);
  assert.equal(pmList.status, 200);
  assert.ok(pmList.body.meta.total >= 2);

  // Transition pePkp to IN_TRANSIT
  await request(app).post(`/api/v1/pickups/${pePkp.body.data.id}/mark-picked-up`).set('Authorization', `Bearer ${tokens.PE}`).send({});
  await request(app).post(`/api/v1/pickups/${pePkp.body.data.id}/mark-in-transit`).set('Authorization', `Bearer ${tokens.PE}`).send({});

  // PE and PM CANNOT deliver pickups (403); SM CAN deliver!
  assert.equal(
    (
      await request(app)
        .post(`/api/v1/pickups/${pePkp.body.data.id}/deliver`)
        .set('Authorization', `Bearer ${tokens.PE}`)
        .send({ lines: [{ pickupLineId: pePkp.body.data.lines[0].id, actualQuantity: '10' }] })
    ).status,
    403
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/v1/pickups/${pePkp.body.data.id}/deliver`)
        .set('Authorization', `Bearer ${tokens.PM}`)
        .send({ lines: [{ pickupLineId: pePkp.body.data.lines[0].id, actualQuantity: '10' }] })
    ).status,
    403
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/v1/pickups/${pePkp.body.data.id}/deliver`)
        .set('Authorization', `Bearer ${tokens.SM}`)
        .send({ deliveryDate: '2026-08-03', lines: [{ pickupLineId: pePkp.body.data.lines[0].id, actualQuantity: '10' }] })
    ).status,
    200
  );

  // SE can view stock overview, CANNOT post dispatches or view ledger/pickups
  assert.equal((await request(app).get('/api/v1/stock').set('Authorization', `Bearer ${tokens.SE}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/pickups').set('Authorization', `Bearer ${tokens.SE}`)).status, 403);
  assert.equal(
    (
      await request(app)
        .post('/api/v1/stock/dispatches')
        .set('Authorization', `Bearer ${tokens.SE}`)
        .send({
          documentDate: '2026-08-03',
          warehouseId: wh1.id,
          reason: 'Not allowed',
          lines: [{ productId: prodList[0].id, quantity: '1', unit: 'KG' }],
        })
    ).status,
    403
  );

  // PM cannot toggle allowNegativeStock (Owner-only!), though PM can change pickups.overdueAfterDays
  const pmNegDeny = await request(app)
    .put('/api/v1/stock/settings')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ inventory: { allowNegativeStock: true } });
  assert.equal(pmNegDeny.status, 403);

  const pmSettingOk = await request(app)
    .put('/api/v1/stock/settings')
    .set('Authorization', `Bearer ${tokens.PM}`)
    .send({ pickups: { overdueAfterDays: 3 } });
  assert.equal(pmSettingOk.status, 200);

  // Summary, history endpoints & product stock detail + vehicles lookup
  assert.equal((await request(app).get('/api/v1/pickups/summary').set('Authorization', `Bearer ${tokens.PM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/pickups/history/by-person').set('Authorization', `Bearer ${tokens.PM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/pickups/history/by-vehicle').set('Authorization', `Bearer ${tokens.PM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/pickups/history/by-vendor').set('Authorization', `Bearer ${tokens.PM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/pickups/history/by-product').set('Authorization', `Bearer ${tokens.PM}`)).status, 200);
  assert.equal((await request(app).get(`/api/v1/stock/${prodList[0].id}`).set('Authorization', `Bearer ${tokens.SM}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/stock/movements/summary').set('Authorization', `Bearer ${tokens.AC}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/stock/verify').set('Authorization', `Bearer ${tokens.AC}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/lookups/vehicles').set('Authorization', `Bearer ${tokens.PE}`)).status, 200);
});

test('22. Ledger query performance & index usage on 5,000+ stock movements across 20 products and 3 warehouses', async () => {
  // Ensure we have 3 warehouses and 20 products
  const catsRes = await request(app).get('/api/v1/product-categories').set('Authorization', `Bearer ${tokens.OW}`);
  const catId = catsRes.body.data[0].id;

  while (prodList.length < 20) {
    const p = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${tokens.OW}`)
      .send({ categoryId: catId, name: `PerfVariety-${prodList.length + 1}`, unit: 'QUINTAL' });
    prodList.push(p.body.data);
  }
  const whIds = [wh1.id];
  for (let w = 2; w <= 3; w += 1) {
    const wr = await request(app)
      .post('/api/v1/warehouses')
      .set('Authorization', `Bearer ${tokens.OW}`)
      .send({ name: `PerfGodown-${w}` });
    whIds.push(wr.body.data.id);
  }

  // Bulk insert 5,100 rows cleanly using PostgreSQL generate_series inside one fast statement
  const targetWh = whIds[1];
  const targetProd = prodList[5].id;
  await prisma.$executeRawUnsafe(`
    WITH gs AS (
      SELECT generate_series(1, 5100) AS i
    ),
    whs AS (
      SELECT ARRAY['${whIds[0]}'::uuid, '${whIds[1]}'::uuid, '${whIds[2]}'::uuid] AS arr
    ),
    prds AS (
      SELECT ARRAY[${prodList.slice(0, 20).map((p) => `'${p.id}'::uuid`).join(',')}] AS arr
    )
    INSERT INTO "stock_movements" (
      "movement_date", "warehouse_id", "product_id", "quantity_kg",
      "movement_type", "entered_quantity", "entered_unit",
      "source_type", "source_id", "source_number", "posting_key"
    )
    SELECT
      DATE '2026-04-01' + ((gs.i % 90)::int),
      whs.arr[1 + (gs.i % 3)],
      prds.arr[1 + (gs.i % 20)],
      10.000,
      'ADJUSTMENT_IN',
      10.000,
      'KG',
      'STOCK_DOCUMENT',
      '00000000-0000-4000-8000-000000000099'::uuid,
      'PERF-SEED',
      'PERF:' || gs.i::text
    FROM gs, whs, prds
  `);

  const t0 = Date.now();
  const ledgerRes = await request(app)
    .get(`/api/v1/stock/ledger?warehouseId=${targetWh}&productId=${targetProd}&page=1&pageSize=25`)
    .set('Authorization', `Bearer ${tokens.SM}`);
  const elapsedMs = Date.now() - t0;

  assert.equal(ledgerRes.status, 200);
  assert.ok(ledgerRes.body.meta.total >= 80);
  assert.equal(ledgerRes.body.data[0].runningBalanceKg, '10.000');
  assert.equal(ledgerRes.body.data[1].runningBalanceKg, '20.000');
  assert.ok(elapsedMs < 3000, `Ledger query too slow: ${elapsedMs}ms`);

  // Verify PostgreSQL EXPLAIN uses index on stock_movements for (warehouse_id, product_id, movement_date, id)
  const planRows = await prisma.$queryRawUnsafe(`
    EXPLAIN (FORMAT JSON)
    SELECT "id", SUM("quantity_kg") OVER (PARTITION BY "warehouse_id", "product_id" ORDER BY "movement_date", "created_at", "id")
    FROM "stock_movements"
    WHERE "warehouse_id" = '${targetWh}'::uuid AND "product_id" = '${targetProd}'::uuid
  `);
  const planStr = JSON.stringify(planRows);
  assert.match(planStr, /Index Scan|Bitmap Index Scan|idx_stock_movements_wh_prod_date_id/);

  // Reconcile all 60 pairs across 5,100+ rows via /stock/verify
  const verifyRes = await request(app).get('/api/v1/stock/verify').set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.data.matched, true);
});
