const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ExcelJS = require('exceljs');
const request = require('supertest');

const {
  app,
  prisma,
  disconnectDb,
  resetAndSeedTestDb,
  UPLOAD_TEST_DIR,
  OWNER_CREDENTIALS,
} = require('./testHelpers');
const { processPendingJobs } = require('../src/services/jobs/jobQueueService');

let ownerToken = null;
let peToken = null;
let pmToken = null;
let acToken = null;
let vendorA = null;
let productPaddy = null;
let productBasmati = null;

async function makeXlsxBuffer(buildFn) {
  const wb = new ExcelJS.Workbook();
  await buildFn(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function loginAs(identifier, password) {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password });
  assert.equal(loginRes.status, 200);
  return loginRes.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123', includeSampleMasters: true });
  ownerToken = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  peToken = await loginAs('purchase.exec@demo.in', 'DemoPass#123');
  pmToken = await loginAs('purchase.manager@demo.in', 'DemoPass#123');
  acToken = await loginAs('accounts@demo.in', 'DemoPass#123');

  vendorA = await prisma.party.create({
    data: {
      code: 'VND-API01',
      type: 'VENDOR',
      name: 'Shree Ganesh Agro Industries',
      mobile: '9822003344',
      state: 'Maharashtra',
      isActive: true,
    },
  });

  const paddyCat = await prisma.productCategory.findFirst({ where: { code: 'PAD' } });
  const basCat = await prisma.productCategory.findFirst({ where: { code: 'BAS' } });

  productPaddy = await prisma.product.create({
    data: {
      code: 'PRD-API01',
      categoryId: paddyCat.id,
      name: 'Swarna Paddy',
      unit: 'QUINTAL',
      minStock: '10.000',
      isActive: true,
    },
  });

  productBasmati = await prisma.product.create({
    data: {
      code: 'PRD-API02',
      categoryId: basCat.id,
      name: '1121 Sella Basmati',
      unit: 'QUINTAL',
      minStock: '10.000',
      isActive: true,
    },
  });
});

test.after(async () => {
  fs.rmSync(UPLOAD_TEST_DIR, { recursive: true, force: true });
  await disconnectDb();
});

test('1. Limits, downloadable sample template, synonyms CRUD & RBAC matrix on import routes', async () => {
  const limitsRes = await request(app)
    .get('/api/v1/imports/purchases/limits')
    .set('Authorization', `Bearer ${peToken}`);
  assert.equal(limitsRes.status, 200);
  assert.equal(typeof limitsRes.body.data.maxFileMb, 'number');
  assert.equal(typeof limitsRes.body.data.xlsSupported, 'boolean');

  const tplDl = await request(app)
    .get('/api/v1/imports/purchases/sample-template')
    .set('Authorization', `Bearer ${peToken}`);
  assert.equal(tplDl.status, 200);
  assert.ok(tplDl.headers['content-type'].includes('spreadsheetml.sheet'));

  // PE cannot create synonyms (needs imports.templates.manage)
  const peSyn = await request(app)
    .post('/api/v1/imports/purchases/synonyms')
    .set('Authorization', `Bearer ${peToken}`)
    .send({ fieldKey: 'productName', synonym: 'mandi maal' });
  assert.equal(peSyn.status, 403);

  // PM creates and deletes custom synonym, cannot delete system synonym
  const pmSyn = await request(app)
    .post('/api/v1/imports/purchases/synonyms')
    .set('Authorization', `Bearer ${pmToken}`)
    .send({ fieldKey: 'productName', synonym: 'mandi maal' });
  assert.equal(pmSyn.status, 201);

  const sysSynList = await request(app)
    .get('/api/v1/imports/purchases/synonyms?fieldKey=productName')
    .set('Authorization', `Bearer ${pmToken}`);
  const sysSyn = sysSynList.body.data.find((s) => s.isSystem);
  const delSys = await request(app)
    .delete(`/api/v1/imports/purchases/synonyms/${sysSyn.id}`)
    .set('Authorization', `Bearer ${pmToken}`);
  assert.equal(delSys.status, 403);

  const delCustom = await request(app)
    .delete(`/api/v1/imports/purchases/synonyms/${pmSyn.body.data.id}`)
    .set('Authorization', `Bearer ${pmToken}`);
  assert.equal(delCustom.status, 200);

  // Accountant cannot upload
  const csvBuf = Buffer.from('Date,Party Name,Item,Qty,Unit,Rate\n15/12/2026,Shree Ganesh Agro Industries,Swarna Paddy,10,QUINTAL,2400\n');
  const acUp = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${acToken}`)
    .attach('files', csvBuf, 'ac_denied.csv');
  assert.equal(acUp.status, 403);
});

test('2. Bulk multi-file upload (XLSX + CSV + unmapped), duplicate checksum guard, mapping -> template -> auto-match, alias learning & sibling update', async () => {
  const xlsxClean = await makeXlsxBuffer((wb) => {
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['Date', 'Party Name', 'Bill No', 'Item', 'Qty', 'Unit', 'Rate', 'Amount']);
    ws.addRow(['15/12/2026', 'Shree Ganesh Agro Industries', 'SG-API-01', 'Swarna Paddy', 10, 'QUINTAL', 2400, 24000]);
  });

  // Unfamiliar custom headers trigger NEEDS_MAPPING
  const xlsxNeedsMap = await makeXlsxBuffer((wb) => {
    const ws = wb.addWorksheet('CustomSheet');
    ws.addRow(['Col A Dt', 'Col B Merchant', 'Col C Ref', 'Col D Produce', 'Col E Units', 'Col F Price']);
    ws.addRow(['15/12/2026', 'Ganesh Agro Unknown', 'CU-01', 'Svarna Grain', 12, 2300]);
    ws.addRow(['15/12/2026', 'Ganesh Agro Unknown', 'CU-02', 'Svarna Grain', 8, 2300]);
  });

  const csvClean = Buffer.from(
    'Bill Date,Vendor,Bill No,Product,Qty,Unit,Rate,Amount\n15/12/2026,Shree Ganesh Agro Industries,SG-CSV-01,Swarna Paddy,5,QUINTAL,2400,12000\n'
  );

  // PE uploads batch of 3 files
  const upRes = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${peToken}`)
    .field('note', 'Mandi batch 1')
    .attach('files', xlsxClean, 'clean.xlsx')
    .attach('files', csvClean, 'clean.csv')
    .attach('files', xlsxNeedsMap, 'custom_headers.xlsx');

  assert.equal(upRes.status, 202);
  assert.match(upRes.body.data.batchNumber, /^IMP\//);
  assert.equal(upRes.body.data.fileCount, 3);
  assert.equal(upRes.body.data.status, 'UPLOADED');
  assert.equal(upRes.body.data.files[0].status, 'QUEUED');

  // Re-uploading identical file without confirmDuplicateFile fails with 409 DUPLICATE_FILE
  const dupUp = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${peToken}`)
    .attach('files', xlsxClean, 'clean_copy.xlsx');
  assert.equal(dupUp.status, 409);
  assert.equal(dupUp.body.error.code, 'DUPLICATE_FILE');

  // Process queue
  await processPendingJobs();

  const [fClean, fCsv, fCustom] = upRes.body.data.files;
  const f1Status = await request(app)
    .get(`/api/v1/imports/purchases/files/${fClean.id}`)
    .set('Authorization', `Bearer ${peToken}`);
  assert.equal(f1Status.body.data.status, 'READY_FOR_REVIEW');
  assert.equal(f1Status.body.data.validRows, 1);

  const f2Status = await request(app)
    .get(`/api/v1/imports/purchases/files/${fCsv.id}`)
    .set('Authorization', `Bearer ${peToken}`);
  assert.equal(f2Status.body.data.status, 'READY_FOR_REVIEW');

  const f3Status = await request(app)
    .get(`/api/v1/imports/purchases/files/${fCustom.id}`)
    .set('Authorization', `Bearer ${peToken}`);
  assert.equal(f3Status.body.data.status, 'NEEDS_MAPPING');

  // Preview custom file & apply explicit mapping + saveAsTemplate by PM
  const prevRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fCustom.id}/preview`)
    .set('Authorization', `Bearer ${pmToken}`);
  assert.equal(prevRes.status, 200);
  assert.equal(prevRes.body.data.sheets[0].previewRows.length, 3);

  const mapRes = await request(app)
    .post(`/api/v1/imports/purchases/files/${fCustom.id}/mapping`)
    .set('Authorization', `Bearer ${pmToken}`)
    .send({
      headerRow: 1,
      columnMapping: {
        date: 'Col A Dt',
        vendorName: 'Col B Merchant',
        billNumber: 'Col C Ref',
        productName: 'Col D Produce',
        quantity: 'Col E Units',
        rate: 'Col F Price',
      },
      defaultUnit: 'QUINTAL',
      groupingMode: 'PER_ROW',
      saveAsTemplate: true,
      templateName: 'Custom Mandi Format',
    });
  assert.equal(mapRes.status, 202);
  await processPendingJobs();

  const f3Groups = await request(app)
    .get(`/api/v1/imports/purchases/files/${fCustom.id}/groups`)
    .set('Authorization', `Bearer ${pmToken}`);
  assert.equal(f3Groups.body.data.length, 2);
  assert.equal(f3Groups.body.data[0].status, 'ERROR'); // unknown vendor + unknown product

  // Fix row 1 alias with remember=true -> immediately updates row 2 sibling too!
  const row1Id = f3Groups.body.data[0].rows[0].id;
  const matchRes = await request(app)
    .post(`/api/v1/imports/purchases/rows/${row1Id}/match`)
    .set('Authorization', `Bearer ${pmToken}`)
    .send({
      vendorId: vendorA.id,
      productId: productPaddy.id,
      remember: true,
    });
  assert.equal(matchRes.status, 200);
  assert.equal(matchRes.body.data.status, 'VALID');

  const f3GroupsAfter = await request(app)
    .get(`/api/v1/imports/purchases/files/${fCustom.id}/groups`)
    .set('Authorization', `Bearer ${pmToken}`);
  assert.equal(f3GroupsAfter.body.data[0].status, 'VALID');
  assert.equal(f3GroupsAfter.body.data[1].status, 'VALID'); // sibling auto-fixed!
});

test('3. Edit row (immutable rawData + audit edit log), skip/unskip/reject, approval creates M3 purchase, 20-parallel race protection & bulk approve', async () => {
  const xlsx = await makeXlsxBuffer((wb) => {
    const ws = wb.addWorksheet('Orders');
    ws.addRow(['Date', 'Party Name', 'Bill No', 'Item', 'Qty', 'Unit', 'Rate', 'Amount']);
    ws.addRow(['15/12/2026', 'Shree Ganesh Agro Industries', 'IMP-AP-1', 'Swarna Paddy', 10, 'QUINTAL', 2400, 24000]);
    ws.addRow(['15/12/2026', 'Shree Ganesh Agro Industries', 'IMP-AP-2', '1121 Sella Basmati', 5, 'QUINTAL', 4000, 20000]);
    ws.addRow(['15/12/2026', 'Shree Ganesh Agro Industries', 'IMP-AP-3', 'Swarna Paddy', 8, 'QUINTAL', 2500, 20000]);
  });

  const upRes = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${peToken}`)
    .attach('files', xlsx, 'approval_flow.xlsx');
  assert.equal(upRes.status, 202);
  const fileId = upRes.body.data.files[0].id;
  await processPendingJobs();

  const grpRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}/groups`)
    .set('Authorization', `Bearer ${pmToken}`);
  assert.equal(grpRes.status, 200, JSON.stringify(grpRes.body));
  const g1 = grpRes.body.data.find((g) => g.billNumber === 'IMP-AP-1');
  const g2 = grpRes.body.data.find((g) => g.billNumber === 'IMP-AP-2');
  const g3 = grpRes.body.data.find((g) => g.billNumber === 'IMP-AP-3');
  assert.ok(g1 && g2 && g3);

  // PE can review/edit own upload, cannot approve
  const peEdit = await request(app)
    .patch(`/api/v1/imports/purchases/rows/${g1.rows[0].id}`)
    .set('Authorization', `Bearer ${peToken}`)
    .send({ quantity: '12', amount: '28800', version: g1.rows[0].version });
  assert.equal(peEdit.status, 200);
  assert.equal(peEdit.body.data.netPayable, '28800.00');
  // rawData stays untouched!
  assert.equal(String(peEdit.body.data.rows[0].rawData.Qty), '10');

  // Verify immutable edit audit trail exists
  const editTrail = await prisma.purchaseImportRowEdit.findMany({ where: { rowId: g1.rows[0].id } });
  assert.ok(editTrail.length >= 1);

  // PE cannot approve
  const peApprove = await request(app)
    .post(`/api/v1/imports/purchases/groups/${g1.id}/approve`)
    .set('Authorization', `Bearer ${peToken}`)
    .send({});
  assert.equal(peApprove.status, 403);

  // PM skips then unskips g2, rejects g3
  await request(app).post(`/api/v1/imports/purchases/groups/${g2.id}/skip`).set('Authorization', `Bearer ${pmToken}`);
  await request(app).post(`/api/v1/imports/purchases/groups/${g2.id}/unskip`).set('Authorization', `Bearer ${pmToken}`);
  await request(app)
    .post(`/api/v1/imports/purchases/groups/${g3.id}/reject`)
    .set('Authorization', `Bearer ${pmToken}`)
    .send({ reason: 'Duplicate lorry slip received offline' });

  // 20 parallel approve calls on g1 -> ONLY 1 succeeds, 19 get 409 CONFLICT!
  const parallelApprovals = await Promise.all(
    Array.from({ length: 20 }, () =>
      request(app)
        .post(`/api/v1/imports/purchases/groups/${g1.id}/approve`)
        .set('Authorization', `Bearer ${pmToken}`)
        .send({})
    )
  );
  const okResponses = parallelApprovals.filter((r) => r.status === 200);
  const conflictResponses = parallelApprovals.filter((r) => r.status === 409);
  assert.equal(okResponses.length, 1);
  assert.equal(conflictResponses.length, 19);

  const createdPurchase = okResponses[0].body.data.purchase;
  assert.equal(createdPurchase.source, 'EXCEL_IMPORT');
  assert.equal(createdPurchase.status, 'PENDING_APPROVAL'); // Submitted via M3!
  assert.match(createdPurchase.voucherNumber, /^PUR\//);
  assert.equal(createdPurchase.attachments.length, 1);
  assert.equal(createdPurchase.attachments[0].kind, 'excel_import_source');

  // Bulk approve remaining g2 -> completes file!
  const bulkRes = await request(app)
    .post(`/api/v1/imports/purchases/files/${fileId}/approve-bulk`)
    .set('Authorization', `Bearer ${pmToken}`)
    .send({});
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.body.data.summary.importedCount, 1);
  assert.equal(bulkRes.body.data.file.status, 'COMPLETED');

  // Original download URL + formula-safe error report xlsx download
  const origRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}/original`)
    .set('Authorization', `Bearer ${acToken}`);
  assert.equal(origRes.status, 200);
  assert.ok(origRes.body.data.url);

  const errRepRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}/error-report`)
    .set('Authorization', `Bearer ${acToken}`);
  assert.equal(errRepRes.status, 200);
  assert.ok(errRepRes.headers['content-type'].includes('spreadsheetml.sheet'));

  // PE scoping: PE gets 403 reading PM's own upload
  const pmUp = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${pmToken}`)
    .attach('files', xlsx, 'pm_only.xlsx')
    .field('confirmDuplicateFile', 'true');
  assert.equal(pmUp.status, 202);
  const peReadPmFile = await request(app)
    .get(`/api/v1/imports/purchases/files/${pmUp.body.data.files[0].id}`)
    .set('Authorization', `Bearer ${peToken}`);
  assert.equal(peReadPmFile.status, 403);
});
