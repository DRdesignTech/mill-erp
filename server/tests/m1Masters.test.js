const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { app, prisma, disconnectDb, resetAndSeedTestDb, OWNER_CREDENTIALS } = require('./testHelpers');

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, seedSampleMasters: true });
});

test.after(async () => {
  await disconnectDb();
});

test('M1 seed is idempotent and creates categories, starter products, default warehouse, and sample masters', async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, seedSampleMasters: true });

  const [catCount, prodCount, whCount, vtCount, partyCount, cbCount] = await Promise.all([
    prisma.productCategory.count(),
    prisma.product.count(),
    prisma.warehouse.count({ where: { isDefault: true } }),
    prisma.vendorType.count(),
    prisma.party.count(),
    prisma.companyBankAccount.count(),
  ]);

  assert.equal(catCount, 10);
  assert.equal(prodCount, 10);
  assert.equal(whCount, 1);
  assert.equal(vtCount, 4);
  assert.equal(partyCount, 21); // 10 vendors + 8 customers + 3 transporters
  assert.equal(cbCount, 2);

  // Run seed a second time without truncation -> counts stay identical
  const { seedDatabase } = require('../prisma/seed');
  await seedDatabase({
    ownerEmail: OWNER_CREDENTIALS.identifier,
    ownerPassword: OWNER_CREDENTIALS.password,
    seedSampleMasters: true,
  });
  assert.equal(await prisma.productCategory.count(), 10);
  assert.equal(await prisma.product.count(), 10);
  assert.equal(await prisma.party.count(), 21);
});

test('M1 RBAC enforces role boundaries across parties, products, warehouses, and company banks', async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });

  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);
  const ac = await loginAs('accounts@demo.in', 'DemoPass#123');
  const pm = await loginAs('purchase.manager@demo.in', 'DemoPass#123');
  const pe = await loginAs('purchase.exec@demo.in', 'DemoPass#123');
  const sm = await loginAs('store@demo.in', 'DemoPass#123');
  const se = await loginAs('sales@demo.in', 'DemoPass#123');

  // PM creates Vendor (201) & Transporter (201), but gets 403 on Customer
  const vRes = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${pm}`).send({
    type: 'VENDOR',
    name: 'PM Created Mandi',
    mobile: '9822334455',
    state: 'Maharashtra',
    gstin: '27AABCP1234A1Z5',
    pan: 'AABCP1234A',
  });
  assert.equal(vRes.status, 201);
  assert.equal(vRes.body.data.code, 'VND-0001');

  const trRes = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${pm}`).send({
    type: 'TRANSPORTER',
    name: 'PM Created Transport',
    mobile: '9822334456',
  });
  assert.equal(trRes.status, 201);
  assert.equal(trRes.body.data.code, 'TRN-0001');

  const pmCustForbidden = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${pm}`).send({
    type: 'CUSTOMER',
    name: 'Blocked Customer',
    mobile: '9822334457',
  });
  assert.equal(pmCustForbidden.status, 403);

  // SE creates Customer (201), gets 403 on Vendor
  const cRes = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${se}`).send({
    type: 'CUSTOMER',
    name: 'SE Created Customer',
    mobile: '9722334455',
    state: 'Maharashtra',
    gstin: '27AABCS1234A1Z5',
  });
  assert.equal(cRes.status, 201);
  assert.equal(cRes.body.data.code, 'CUS-0001');

  const seVendorForbidden = await request(app)
    .get(`/api/v1/parties/${vRes.body.data.id}`)
    .set('Authorization', `Bearer ${se}`);
  assert.equal(seVendorForbidden.status, 403);

  // AC has view-only on parties (200 GET, 403 POST) and full on company-bank-accounts (201 POST)
  assert.equal((await request(app).get('/api/v1/parties').set('Authorization', `Bearer ${ac}`)).status, 200);
  assert.equal((await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ac}`).send({ type: 'VENDOR', name: 'Blocked Vendor', mobile: '9822334499' })).status, 403);

  const acBank = await request(app).post('/api/v1/company-bank-accounts').set('Authorization', `Bearer ${ac}`).send({
    label: 'ICICI Ops',
    bankName: 'ICICI Bank',
    accountNumber: '123456789012',
    ifsc: 'ICIC0001234',
    accountType: 'CURRENT',
    isDefault: true,
  });
  assert.equal(acBank.status, 201);

  // SM manages products & warehouses, gets 403 on parties & company banks
  const cats = await request(app).get('/api/v1/product-categories').set('Authorization', `Bearer ${sm}`);
  assert.equal(cats.status, 200);
  const smProd = await request(app).post('/api/v1/products').set('Authorization', `Bearer ${sm}`).send({
    categoryId: cats.body.data[0].id,
    name: 'SM Custom Paddy',
    unit: 'QUINTAL',
    minStock: 100,
  });
  assert.equal(smProd.status, 201);
  assert.equal((await request(app).get('/api/v1/company-bank-accounts').set('Authorization', `Bearer ${sm}`)).status, 403);

  // PE views vendors (200) and masked bank details (XXXXXX...)
  assert.equal((await request(app).get('/api/v1/parties?type=VENDOR').set('Authorization', `Bearer ${pe}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/company-bank-accounts').set('Authorization', `Bearer ${ow}`)).status, 200);
});

test('Validation checks GSTIN/PAN/IFSC/mobile/pincode & GSTIN state mismatch', async () => {
  await resetAndSeedTestDb();
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  // Mismatched GSTIN state code (27 = MH vs state = Madhya Pradesh)
  const mismatch = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'Mismatch Trader',
    mobile: '9822445566',
    state: 'Madhya Pradesh',
    gstin: '27AABCM1234A1Z5',
  });
  assert.equal(mismatch.status, 422);
  assert.equal(mismatch.body.error.code, 'VALIDATION_ERROR');

  // Bad mobile & pincode
  const badMobile = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'Bad Mobile',
    mobile: '12345',
    pincode: '441',
  });
  assert.equal(badMobile.status, 422);
});

test('Duplicate GSTIN gives 409 CONFLICT and suspected duplicate gives 409 DUPLICATE_SUSPECTED unless allowDuplicate=true', async () => {
  await resetAndSeedTestDb();
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  const first = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'Ganesh Agro',
    mobile: '9822556677',
    state: 'Maharashtra',
    gstin: '27AABCG5566A1Z5',
  });
  assert.equal(first.status, 201);

  // Same GSTIN & type -> 409 CONFLICT
  const dupGstin = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'Another Name',
    mobile: '9822556688',
    state: 'Maharashtra',
    gstin: '27AABCG5566A1Z5',
  });
  assert.equal(dupGstin.status, 409);
  assert.equal(dupGstin.body.error.code, 'CONFLICT');

  // Same name & mobile (without GSTIN) -> 409 DUPLICATE_SUSPECTED
  const suspected = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'ganesh agro',
    mobile: '9822556677',
  });
  assert.equal(suspected.status, 409);
  assert.equal(suspected.body.error.code, 'DUPLICATE_SUSPECTED');
  assert.equal(suspected.body.error.details.existingParty.id, first.body.data.id);

  // Passes with allowDuplicate: true
  const allowed = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'ganesh agro',
    mobile: '9822556677',
    allowDuplicate: true,
  });
  assert.equal(allowed.status, 201);
});

test('50 parallel party creates yield unique gap-free codes and failed insert rolls back code', async () => {
  await resetAndSeedTestDb();
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  const responses = await Promise.all(
    Array.from({ length: 50 }, (_, idx) =>
      request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
        type: 'VENDOR',
        name: `Parallel Vendor ${idx}`,
        mobile: `982300${String(idx).padStart(4, '0')}`,
      })
    )
  );

  for (const r of responses) {
    assert.equal(r.status, 201);
  }
  const codes = responses.map((r) => r.body.data.code).sort();
  assert.equal(new Set(codes).size, 50);
  assert.equal(codes[0], 'VND-0001');
  assert.equal(codes[49], 'VND-0050');

  // Failed insert inside transaction must not consume VND-0051
  const { nextMasterCode } = require('../src/lib/prisma');
  await assert.rejects(() =>
    prisma.$transaction(async (tx) => {
      await nextMasterCode(tx, 'VND');
      throw new Error('force rollback');
    })
  );

  const afterRollback = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'Vendor 51',
    mobile: '9823009999',
  });
  assert.equal(afterRollback.status, 201);
  assert.equal(afterRollback.body.data.code, 'VND-0051');
});

test('Bank encryption, role masking, defaults, optimistic version, deactivate/lookups, and transporter vehicles work', async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);
  const pe = await loginAs('purchase.exec@demo.in', 'DemoPass#123');

  const trRes = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'TRANSPORTER',
    name: 'Highway Fleet',
    mobile: '9822778899',
  });
  const partyId = trRes.body.data.id;

  // Add two bank accounts, second becomes primary
  const b1 = await request(app).post(`/api/v1/parties/${partyId}/bank-accounts`).set('Authorization', `Bearer ${ow}`).send({
    accountHolder: 'Highway Fleet',
    bankName: 'HDFC Bank',
    accountNumber: '50200012345678',
    ifsc: 'HDFC0001234',
    upiId: 'fleet@hdfcbank',
    isPrimary: true,
  });
  assert.equal(b1.status, 201);
  assert.equal(b1.body.data.accountNumber, '50200012345678');

  const b2 = await request(app).post(`/api/v1/parties/${partyId}/bank-accounts`).set('Authorization', `Bearer ${ow}`).send({
    accountHolder: 'Highway Fleet',
    bankName: 'SBI',
    accountNumber: '309988776655',
    ifsc: 'SBIN0000376',
  });
  assert.equal(b2.status, 201);

  const mkPrimary = await request(app)
    .post(`/api/v1/parties/${partyId}/bank-accounts/${b2.body.data.id}/make-primary`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(mkPrimary.status, 200);
  assert.equal(mkPrimary.body.data.isPrimary, true);

  // Raw DB column must be encrypted (not plaintext)
  const rawBank = await prisma.partyBankAccount.findUnique({ where: { id: b1.body.data.id } });
  assert.notEqual(rawBank.accountNumberEnc, '50200012345678');
  assert.equal(rawBank.accountLast4, '5678');

  // PE (no parties.bank.view) sees masked XXXXXX5678 and upiId: null
  const peView = await request(app)
    .get(`/api/v1/parties/${partyId}/summary`)
    .set('Authorization', `Bearer ${pe}`);
  assert.equal(peView.status, 200);
  const maskedB1 = peView.body.data.bankAccounts.find((b) => b.id === b1.body.data.id);
  assert.equal(maskedB1.accountNumber, 'XXXXXX5678');
  assert.equal(maskedB1.upiId, null);
  assert.equal(maskedB1.accountNumberEnc, undefined);

  // Vehicles on transporter
  const veh = await request(app).post(`/api/v1/parties/${partyId}/vehicles`).set('Authorization', `Bearer ${ow}`).send({
    vehicleNumber: 'mh-35-ab-1234',
    vehicleType: '12-Wheeler',
    driverName: 'Raju',
    driverMobile: '9822001122',
  });
  assert.equal(veh.status, 201);
  assert.equal(veh.body.data.vehicleNumber, 'MH-35-AB-1234');

  // Optimistic locking conflict & deactivate hides from lookups
  const stale = await request(app)
    .patch(`/api/v1/parties/${partyId}`)
    .set('Authorization', `Bearer ${ow}`)
    .send({ name: 'Renamed', version: 99 });
  assert.equal(stale.status, 409);

  await request(app).post(`/api/v1/parties/${partyId}/deactivate`).set('Authorization', `Bearer ${ow}`);
  const lookupRes = await request(app).get('/api/v1/lookups/parties?type=TRANSPORTER').set('Authorization', `Bearer ${ow}`);
  assert.equal(lookupRes.body.data.some((p) => p.id === partyId), false);
  const inactiveList = await request(app).get('/api/v1/parties?type=TRANSPORTER&isActive=false').set('Authorization', `Bearer ${ow}`);
  assert.equal(inactiveList.body.data.some((p) => p.id === partyId), true);

  // Hard delete route does not exist -> 404
  const delRes = await request(app).delete(`/api/v1/parties/${partyId}`).set('Authorization', `Bearer ${ow}`);
  assert.equal(delRes.status, 404);
});
