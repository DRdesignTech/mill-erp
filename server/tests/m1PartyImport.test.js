const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const ExcelJS = require('exceljs');
const request = require('supertest');
const { app, disconnectDb, resetAndSeedTestDb, OWNER_CREDENTIALS, UPLOAD_TEST_DIR } = require('./testHelpers');

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200);
  return res.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });
});

test.after(async () => {
  await fs.rm(UPLOAD_TEST_DIR, { recursive: true, force: true }).catch(() => {});
  await disconnectDb();
});

test('Template downloads and its own sample row validates and commits cleanly', async () => {
  await resetAndSeedTestDb();
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  const tplRes = await request(app)
    .get('/api/v1/parties/import/template?type=VENDOR')
    .set('Authorization', `Bearer ${ow}`)
    .responseType('arraybuffer');
  assert.equal(tplRes.status, 200);

  const upRes = await request(app)
    .post('/api/v1/parties/import')
    .set('Authorization', `Bearer ${ow}`)
    .field('type', 'VENDOR')
    .attach('file', Buffer.from(tplRes.body), 'vendor_template.xlsx');
  assert.equal(upRes.status, 201);
  assert.equal(upRes.body.data.status, 'VALIDATED');
  assert.equal(upRes.body.data.validRows, 1);
  assert.equal(upRes.body.data.errorRows, 0);

  const commitRes = await request(app)
    .post(`/api/v1/parties/import/${upRes.body.data.id}/commit`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(commitRes.status, 200);
  assert.equal(commitRes.body.data.status, 'COMMITTED');
  assert.equal(commitRes.body.data.committedRows, 1);

  // Second commit returns 409 CONFLICT
  const secondCommit = await request(app)
    .post(`/api/v1/parties/import/${upRes.body.data.id}/commit`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(secondCommit.status, 409);
});

test('100-row mixed Excel handles valid, errors, intra-file & DB duplicates, formulas, and formula-neutralized errors.csv', async () => {
  await resetAndSeedTestDb();
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  // Seed one existing vendor in DB to test DB duplicate check
  await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'Existing DB Vendor',
    mobile: '9822990000',
    state: 'Maharashtra',
    gstin: '27AABCE9900A1Z5',
  });

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Vendors');
  sheet.addRow(['Name', 'Mobile', 'State', 'GSTIN', 'Vendor Type']);

  // 95 valid rows
  for (let i = 1; i <= 95; i++) {
    const num4 = String(1000 + i).slice(0, 4);
    const pan = `AABCV${num4}A`;
    sheet.addRow([
      `Bulk Vendor ${i}`,
      `9824${String(100000 + i).slice(0, 6)}`,
      'Maharashtra',
      `27${pan}1Z5`,
      'Market Vendor',
    ]);
  }
  // Row 97: duplicate inside file (same GSTIN as Bulk Vendor 1)
  sheet.addRow(['Dup In File', '9824100999', 'Maharashtra', '27AABCV1001A1Z5', 'Market Vendor']);
  // Row 98: duplicate against DB
  sheet.addRow(['Existing DB Vendor', '9822990000', 'Maharashtra', '27AABCE9900A1Z5', 'Market Vendor']);
  // Row 99: unknown vendor type + formula injection attempt in Name
  sheet.addRow(['=1+1', '9824200001', 'Maharashtra', '27AABCV2001A1Z5', 'FakeType']);
  // Row 100: uncached formula cell (no result)
  const fRow = sheet.addRow(['Formula Row', '9824200002', 'Maharashtra', '', 'Market Vendor']);
  fRow.getCell(1).value = { formula: '1+1' };
  // Row 101: invalid mobile
  sheet.addRow(['Bad Mobile Row', '12345', 'Maharashtra', '', 'Market Vendor']);

  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  const up = await request(app)
    .post('/api/v1/parties/import')
    .set('Authorization', `Bearer ${ow}`)
    .field('type', 'VENDOR')
    .attach('file', buf, 'vendors_100.xlsx');
  assert.equal(up.status, 201);
  assert.equal(up.body.data.totalRows, 100);
  assert.equal(up.body.data.validRows, 95);
  assert.equal(up.body.data.duplicateRows, 2);
  assert.equal(up.body.data.errorRows, 3);

  const errCsv = await request(app)
    .get(`/api/v1/parties/import/${up.body.data.id}/errors.csv`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(errCsv.status, 200);
  assert.match(errCsv.text, /'=1\+1/);

  const commit = await request(app)
    .post(`/api/v1/parties/import/${up.body.data.id}/commit`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(commit.status, 200);
  assert.equal(commit.body.data.committedRows, 95);
});

test('Legacy .xls format and over-limit files are rejected cleanly', async () => {
  await resetAndSeedTestDb();
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  const xlsRes = await request(app)
    .post('/api/v1/parties/import')
    .set('Authorization', `Bearer ${ow}`)
    .field('type', 'VENDOR')
    .attach('file', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'legacy.xls');
  assert.equal(xlsRes.status, 422);
  assert.match(xlsRes.body.error.message, /\.xlsx/i);

  const hugeRes = await request(app)
    .post('/api/v1/parties/import')
    .set('Authorization', `Bearer ${ow}`)
    .field('type', 'VENDOR')
    .attach('file', Buffer.alloc(6 * 1024 * 1024, 0x20), 'huge.csv');
  assert.equal(hugeRes.status, 413);
});
