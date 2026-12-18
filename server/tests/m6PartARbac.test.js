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
let customer = null;
let invoiceBySe = null;
let receiptByAc = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200);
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

  const wh = await prisma.warehouse.findFirst({ where: { isActive: true } });
  const prod = await prisma.product.findFirst({ where: { isActive: true } });

  const cRes = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({ type: 'CUSTOMER', name: 'RBAC Buyer', mobile: '9822555111', state: 'Maharashtra', stateCode: '27' });
  assert.equal(cRes.status, 201);
  customer = cRes.body.data;

  const invRes = await request(app)
    .post('/api/v1/sales-invoices')
    .set('Authorization', `Bearer ${tokens.SE}`)
    .send({
      customerId: customer.id,
      invoiceDate: '2026-08-20',
      lines: [{ productId: prod.id, warehouseId: wh.id, quantity: '2', unit: 'QUINTAL', rate: '4000', gstRate: '5' }],
    });
  assert.equal(invRes.status, 201);
  invoiceBySe = invRes.body.data;

  const rRes = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customer.id,
      receiptDate: '2026-08-20',
      receivedAmount: '5000.00',
      paymentMode: 'CASH',
    });
  assert.equal(rRes.status, 201);
  receiptByAc = rRes.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('Part A Role & Permission Matrix enforces strict 200/403 across OW, AC, PM, PE, SM, SE', async () => {
  // Sales Invoices GET / -> OW, AC, SM, SE allowed; PM, PE forbidden
  for (const role of ['OW', 'AC', 'SM', 'SE']) {
    const res = await request(app).get('/api/v1/sales-invoices').set('Authorization', `Bearer ${tokens[role]}`);
    assert.equal(res.status, 200, `${role} should read sales invoices`);
  }
  for (const role of ['PM', 'PE']) {
    const res = await request(app).get('/api/v1/sales-invoices').set('Authorization', `Bearer ${tokens[role]}`);
    assert.equal(res.status, 403, `${role} must be 403 on sales invoices`);
  }

  // Sales Invoices POST /calculate -> OW, AC, SE allowed; SM, PM, PE forbidden
  const calcBody = {
    customerId: customer.id,
    lines: [{ productId: invoiceBySe.lines[0].productId, warehouseId: invoiceBySe.lines[0].warehouseId, quantity: '1', unit: 'QUINTAL', rate: '1000', gstRate: '0' }],
  };
  for (const role of ['OW', 'AC', 'SE']) {
    const res = await request(app).post('/api/v1/sales-invoices/calculate').set('Authorization', `Bearer ${tokens[role]}`).send(calcBody);
    assert.equal(res.status, 200, `${role} should calculate sales invoice`);
  }
  for (const role of ['SM', 'PM', 'PE']) {
    const res = await request(app).post('/api/v1/sales-invoices/calculate').set('Authorization', `Bearer ${tokens[role]}`).send(calcBody);
    assert.equal(res.status, 403, `${role} must be 403 on sales invoice create/calculate`);
  }

  // Receipts POST / -> OW, AC allowed; SE, SM, PM, PE forbidden
  const rBody = { customerId: customer.id, receiptDate: '2026-08-21', receivedAmount: '1000', paymentMode: 'CASH' };
  for (const role of ['OW', 'AC']) {
    const res = await request(app).post('/api/v1/receipts').set('Authorization', `Bearer ${tokens[role]}`).send(rBody);
    assert.equal(res.status, 201, `${role} should create receipt`);
  }
  for (const role of ['SE', 'SM', 'PM', 'PE']) {
    const res = await request(app).post('/api/v1/receipts').set('Authorization', `Bearer ${tokens[role]}`).send(rBody);
    assert.equal(res.status, 403, `${role} must be 403 on receipt create`);
  }

  // Receipts GET /:id -> OW, AC, SE allowed (SE read-only on receipts.view); SM, PM, PE forbidden
  for (const role of ['OW', 'AC', 'SE']) {
    const res = await request(app).get(`/api/v1/receipts/${receiptByAc.id}`).set('Authorization', `Bearer ${tokens[role]}`);
    assert.equal(res.status, 200, `${role} should view receipt`);
  }
  for (const role of ['SM', 'PM', 'PE']) {
    const res = await request(app).get(`/api/v1/receipts/${receiptByAc.id}`).set('Authorization', `Bearer ${tokens[role]}`);
    assert.equal(res.status, 403, `${role} must be 403 on receipt view`);
  }

  // Payment mode rules PATCH -> OW, AC allowed; SE, SM, PM, PE forbidden
  for (const role of ['OW', 'AC']) {
    const res = await request(app)
      .patch('/api/v1/finance/payment-mode-rules')
      .set('Authorization', `Bearer ${tokens[role]}`)
      .send({ rules: [{ mode: 'OTHER', utrRule: 'OPTIONAL' }] });
    assert.equal(res.status, 200, `${role} should update payment mode rules`);
  }
  for (const role of ['SE', 'SM', 'PM', 'PE']) {
    const res = await request(app)
      .patch('/api/v1/finance/payment-mode-rules')
      .set('Authorization', `Bearer ${tokens[role]}`)
      .send({ rules: [{ mode: 'OTHER', utrRule: 'OPTIONAL' }] });
    assert.equal(res.status, 403, `${role} must be 403 on finance settings`);
  }

  // Customer outstanding -> OW, AC, SE allowed; PE, SM forbidden
  for (const role of ['OW', 'AC', 'SE']) {
    const res = await request(app).get(`/api/v1/customers/${customer.id}/outstanding`).set('Authorization', `Bearer ${tokens[role]}`);
    assert.equal(res.status, 200, `${role} should view customer outstanding`);
  }
  for (const role of ['PE', 'SM']) {
    const res = await request(app).get(`/api/v1/customers/${customer.id}/outstanding`).set('Authorization', `Bearer ${tokens[role]}`);
    assert.equal(res.status, 403, `${role} must be 403 on customer outstanding`);
  }
});
