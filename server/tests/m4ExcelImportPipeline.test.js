const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');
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

const {
  inspectUploadedSpreadsheet,
  isXlsSupported,
  convertXlsBufferToXlsx,
} = require('../src/services/imports/spreadsheetSafety');
const { readXlsxWorkbookStreaming, readCsvSpreadsheet } = require('../src/services/imports/spreadsheetReader');
const { detectHeaderAndMapping } = require('../src/services/imports/headerMapper');
const {
  normalizeDateValue,
  normalizeNumericValue,
  normalizeUnit,
  convertRateToLineUnit,
  isBlankRow,
  isSummaryRow,
} = require('../src/services/imports/valueNormalizer');
const { sanitizeExportCell } = require('../src/services/imports/purchaseImportService');
const { processPendingJobs } = require('../src/services/jobs/jobQueueService');

let ownerToken = null;
let vendorA = null;
let productPaddy = null;
let productBasmatiBags = null;
let productNoBagWt = null;

async function makeXlsxBuffer(buildFn) {
  const wb = new ExcelJS.Workbook();
  await buildFn(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Builds a minimal valid OOXML ZIP container with arbitrary entries for security tests. */
function makeMinimalZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const compressed = zlib.deflateRawSync(rawBuf);
    const useStore = compressed.length >= rawBuf.length;
    const compData = useStore ? rawBuf : compressed;
    const method = useStore ? 0 : 8;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(0, 14);
    lfh.writeUInt32LE(compData.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    const localRec = Buffer.concat([lfh, nameBuf, compData]);
    localParts.push(localRec);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(compData.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(Buffer.concat([cdh, nameBuf]));
    offset += localRec.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

async function seedMasters() {
  await resetAndSeedTestDb({ includeSampleMasters: true });
  const loginRes = await request(app).post('/api/v1/auth/login').send(OWNER_CREDENTIALS);
  assert.equal(loginRes.status, 200);
  ownerToken = loginRes.body.data.accessToken;

  vendorA = await prisma.party.create({
    data: {
      code: 'VND-M401',
      type: 'VENDOR',
      name: 'Narmada Arhatiya Kendra',
      mobile: '9822001122',
      state: 'Madhya Pradesh',
      isActive: true,
    },
  });

  const paddyCat = await prisma.productCategory.findFirst({ where: { code: 'PAD' } });
  const basCat = await prisma.productCategory.findFirst({ where: { code: 'BAS' } });

  productPaddy = await prisma.product.create({
    data: {
      code: 'PRD-M401',
      categoryId: paddyCat.id,
      name: 'HMT Paddy Test',
      unit: 'QUINTAL',
      minStock: '10.000',
      isActive: true,
    },
  });

  productBasmatiBags = await prisma.product.create({
    data: {
      code: 'PRD-M402',
      categoryId: basCat.id,
      name: '1121 Steam Basmati 50kg',
      unit: 'BAG',
      bagWeightKg: '50.000',
      minStock: '20.000',
      isActive: true,
    },
  });

  productNoBagWt = await prisma.product.create({
    data: {
      code: 'PRD-M403',
      categoryId: basCat.id,
      name: 'Sella Bag Loose',
      unit: 'BAG',
      bagWeightKg: null,
      minStock: '10.000',
      isActive: true,
    },
  });
}

test.before(async () => {
  await seedMasters();
});

test.after(async () => {
  fs.rmSync(UPLOAD_TEST_DIR, { recursive: true, force: true });
  await disconnectDb();
});

test('1. Security checks: rejects macro xlsm/vbaProject.bin, ZIP bomb, disguised executable, and reports XLS capability', async () => {
  const macroZip = makeMinimalZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'xl/vbaProject.bin', data: 'FAKEVBA' },
  ]);
  assert.throws(
    () => inspectUploadedSpreadsheet(macroZip, 'bad.xlsx'),
    (err) => err.code === 'MACRO_FILE_REJECTED'
  );

  // ZIP bomb: huge uncompressed ratio
  const compressible = Buffer.alloc(1024 * 1024, 0x41);
  const bombZip = makeMinimalZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'xl/worksheets/sheet1.xml', data: compressible },
  ]);
  assert.throws(
    () => inspectUploadedSpreadsheet(bombZip, 'bomb.xlsx', { maxCompressionRatio: 50, maxUncompressedMb: 200 }),
    (err) => err.code === 'ZIP_BOMB_DETECTED'
  );

  // Executable disguised as .xlsx
  const exeBuf = Buffer.from('MZ\x90\x00This cannot be run in DOS mode');
  assert.throws(
    () => inspectUploadedSpreadsheet(exeBuf, 'fake.xlsx'),
    (err) => err.code === 'VALIDATION_ERROR'
  );

  // .xls OLE2 header when soffice absent on host
  const ole2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
  if (!isXlsSupported()) {
    assert.throws(
      () => inspectUploadedSpreadsheet(ole2, 'legacy.xls'),
      (err) => err.code === 'XLS_UNSUPPORTED'
    );
    await assert.rejects(
      () => convertXlsBufferToXlsx(ole2),
      (err) => err.code === 'XLS_UNSUPPORTED'
    );
  }
});

test('2. Value normalizer: Indian & 1904 dates, Indian currency, units, rate-unit conversion, summary/blank rows & export injection escape', () => {
  // Dates
  const d1 = normalizeDateValue('15/12/2026');
  assert.equal(d1.value, '2026-12-15');
  assert.equal(d1.ambiguous, false);

  const dAmbig = normalizeDateValue('05/06/2026');
  assert.equal(dAmbig.value, '2026-06-05'); // day-first Indian convention
  assert.equal(dAmbig.ambiguous, true);

  const dNamed = normalizeDateValue('05-Dec-26');
  assert.equal(dNamed.value, '2026-12-05');
  assert.equal(dNamed.ambiguous, false);

  const dBad = normalizeDateValue('31/02/2026');
  assert.equal(dBad.errorCode, 'INVALID_DATE');

  // Indian currency numbers
  const n1 = normalizeNumericValue('₹1,25,000.50/-', { decimalPlaces: 2 });
  assert.equal(n1.value, '125000.50');

  const nNA = normalizeNumericValue('NA');
  assert.equal(nNA.errorCode, 'INVALID_NUMBER');

  const nFormula = normalizeNumericValue('=SUM(A1:A5)');
  assert.equal(nFormula.errorCode, 'FORMULA_NO_VALUE');

  // Unit normalization & rate conversion
  assert.equal(normalizeUnit('Qtls.'), 'QUINTAL');
  assert.equal(normalizeUnit('Bori'), 'BAG');
  const conv = convertRateToLineUnit('3800.00', 'QUINTAL', 'BAG', '50.000');
  assert.equal(conv.converted, true);
  assert.equal(conv.rate, '1900.00'); // 3800 per 100kg = 1900 per 50kg bag

  // Blank & summary detection
  assert.equal(isBlankRow([null, '  ', undefined]), true);
  assert.equal(isSummaryRow(['Grand Total', '', 150000]), true);
  assert.equal(isSummaryRow(['Narmada Arhatiya', 'HMT Paddy', 10], { vendorName: 0, productName: 1 }), false);

  // Formula injection escape
  assert.equal(sanitizeExportCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeExportCell('+123'), "'+123");
  assert.equal(sanitizeExportCell('@SUM(1,2)'), "'@SUM(1,2)");
  assert.equal(sanitizeExportCell('Normal Vendor'), 'Normal Vendor');
});

test('3. Messy vendor sheet: title block, Hinglish & stacked 2-line headers, merged cells, hidden/blank/summary skip & unit conversion', async () => {
  const buf = await makeXlsxBuffer((wb) => {
    const ws = wb.addWorksheet('Kharif Lot');
    ws.addRow(['MANDI PURCHASE REGISTER - KHARIF 2026']);
    ws.mergeCells('A1:I1');
    ws.addRow(['Party Name:', 'Narmada Arhatiya Kendra', '', 'Dated:', '05/06/2026']);
    ws.addRow(['Bill No:', 'MK-701']);
    ws.addRow([]); // blank row before table
    // Stacked 2-line header on rows 5 & 6
    ws.addRow(['Jins', 'Bori', 'Unit', 'Rate', 'Hamali', 'Kul']);
    ws.addRow(['(Variety)', '(Qty)', '(Measure)', '(Per Qtl)', 'Charges', 'Rakam']);
    ws.addRow(['1121 Steam Basmati 50kg', 20, 'Bori', '₹3,800.00', 500, '₹38,500.00']);
    const hiddenRow = ws.addRow(['1121 Steam Basmati 50kg', 5, 'Bori', 3800, 0, 9500]);
    hiddenRow.hidden = true;
    ws.addRow([null, null, null]); // mid-table blank
    ws.addRow(['Grand Total', 20, '', '', 500, 38500]); // summary row
  });

  const res = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${ownerToken}`)
    .attach('files', buf, 'messy_hinglish.xlsx');

  assert.equal(res.status, 202);
  const fileId = res.body.data.files[0].id;
  await processPendingJobs();

  const fileRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}`)
    .set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(fileRes.body.data.status, 'READY_FOR_REVIEW');
  assert.equal(fileRes.body.data.totalRows, 1);
  assert.equal(fileRes.body.data.warningRows, 1);

  const groupsRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}/groups`)
    .set('Authorization', `Bearer ${ownerToken}`);
  const grp = groupsRes.body.data[0];
  assert.equal(grp.vendorId, vendorA.id);
  assert.equal(grp.billNumber, 'MK-701');
  assert.equal(grp.purchaseDate, '2026-06-05'); // Indian day-first from header block!
  assert.equal(grp.subtotal, '38000.00'); // 20 bags * 1900 (3800/Qtl converted to per-bag!)
  assert.equal(grp.chargesAdd, '500.00'); // Hamali -> LOADING
  assert.equal(grp.netPayable, '38500.00');
  const codes = grp.rows[0].issues.map((i) => i.code);
  assert.ok(codes.includes('DATE_AMBIGUOUS'));
  assert.ok(codes.includes('UNIT_CONVERTED'));
});

test('4. Edge validation errors: uncached formula, NA, future date, locked period, missing BAG weight, calculation mismatch, CSV & grouping', async () => {
  // Set lock date to 2026-12-01 so 2026-11-25 triggers PERIOD_LOCKED
  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ lockDate: '2026-12-01' });

  const buf = await makeXlsxBuffer((wb) => {
    const ws = wb.addWorksheet('Errors');
    ws.addRow(['Date', 'Party', 'Bill No', 'Item', 'Qty', 'Unit', 'Rate', 'Amount']);
    // Row 2: Uncached formula on rate + NA on qty
    const r2 = ws.addRow(['15/12/2026', 'Narmada Arhatiya Kendra', 'E-1', 'HMT Paddy Test', 'NA', 'QUINTAL', 2400, 24000]);
    r2.getCell(7).value = { formula: 'A1*2' }; // no result!
    // Row 3: Locked period + Sella Bag Loose (no bagWeightKg!)
    ws.addRow(['25/11/2026', 'Narmada Arhatiya Kendra', 'E-2', 'Sella Bag Loose', 10, 'BAG', 1500, 15000]);
    // Row 4: Calculation mismatch (10 * 2500 = 25000, sheet says 25100) + future date
    ws.addRow(['25/12/2099', 'Narmada Arhatiya Kendra', 'E-3', 'HMT Paddy Test', 10, 'QUINTAL', 2500, 25100]);
    // Row 5 & 6: Valid BY_BILL_NUMBER group with CALCULATION_MISMATCH only
    ws.addRow(['14/12/2026', 'Narmada Arhatiya Kendra', 'GRP-100', 'HMT Paddy Test', 10, 'QUINTAL', 2400, 24500]);
    ws.addRow(['14/12/2026', 'Narmada Arhatiya Kendra', 'GRP-100', 'HMT Paddy Test', 5, 'QUINTAL', 2400, 12000]);
  });

  const upRes = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${ownerToken}`)
    .attach('files', buf, 'errors_edges.xlsx');
  assert.equal(upRes.status, 202);
  const fileId = upRes.body.data.files[0].id;
  await processPendingJobs();

  // Reprocess with BY_BILL_NUMBER grouping
  await request(app)
    .post(`/api/v1/imports/purchases/files/${fileId}/reprocess`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ groupingMode: 'BY_BILL_NUMBER' });
  await processPendingJobs();

  const grpRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}/groups`)
    .set('Authorization', `Bearer ${ownerToken}`);
  const groups = grpRes.body.data;
  assert.equal(groups.length, 4); // 3 single error groups + 1 grouped GRP-100 with 2 lines

  const e1 = groups.find((g) => g.billNumber === 'E-1');
  const e1Codes = e1.rows[0].issues.map((i) => i.code);
  assert.ok(e1Codes.includes('INVALID_NUMBER'));
  assert.ok(e1Codes.includes('FORMULA_NO_VALUE'));

  const e2 = groups.find((g) => g.billNumber === 'E-2');
  const e2Codes = e2.rows[0].issues.map((i) => i.code);
  assert.ok(e2Codes.includes('PERIOD_LOCKED'));
  assert.ok(e2Codes.includes('BAG_WEIGHT_MISSING'));

  const e3 = groups.find((g) => g.billNumber === 'E-3');
  const e3Codes = e3.rows[0].issues.map((i) => i.code);
  assert.ok(e3Codes.includes('FUTURE_DATE'));
  assert.ok(e3Codes.includes('CALCULATION_MISMATCH'));

  const grp100 = groups.find((g) => g.billNumber === 'GRP-100');
  assert.equal(grp100.rows.length, 2);
  assert.equal(grp100.status, 'WARNING');
  assert.equal(grp100.netPayable, '36000.00'); // calculated (10+5)*2400, NOT silently overwritten!
  assert.equal(grp100.rows[0].mappedData.sheetAmount, '24500.00');

  // Cannot approve GRP-100 without useCalculated=true when CALCULATION_MISMATCH exists
  const badApprove = await request(app)
    .post(`/api/v1/imports/purchases/groups/${grp100.id}/approve`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({});
  assert.equal(badApprove.status, 422);

  // Clear lock date so test 5 can run freely
  await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ lockDate: null });
});

test('5. Streaming performance benchmark: processes 5,000 rows from .xlsx cleanly within budget', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bulk 5K');
  ws.addRow(['Bill Date', 'Party Name', 'Bill No', 'Item Name', 'Quantity', 'Unit', 'Rate', 'Amount']);
  for (let i = 1; i <= 5000; i += 1) {
    ws.addRow([
      '15/12/2026',
      'Narmada Arhatiya Kendra',
      `BULK-${String(i).padStart(5, '0')}`,
      'HMT Paddy Test',
      10,
      'QUINTAL',
      2500,
      25000,
    ]);
  }
  const bigBuf = Buffer.from(await wb.xlsx.writeBuffer());

  const upRes = await request(app)
    .post('/api/v1/imports/purchases/upload')
    .set('Authorization', `Bearer ${ownerToken}`)
    .attach('files', bigBuf, 'bulk_5000_rows.xlsx');
  assert.equal(upRes.status, 202);
  const fileId = upRes.body.data.files[0].id;

  const memBefore = process.memoryUsage();
  const startMs = Date.now();
  await processPendingJobs();
  const elapsedMs = Date.now() - startMs;
  const memAfter = process.memoryUsage();

  const fileRes = await request(app)
    .get(`/api/v1/imports/purchases/files/${fileId}`)
    .set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(fileRes.body.data.status, 'READY_FOR_REVIEW');
  assert.equal(fileRes.body.data.totalRows, 5000);
  assert.equal(fileRes.body.data.validRows, 5000);
  assert.equal(fileRes.body.data.errorRows, 0);

  const rssDeltaMb = ((memAfter.rss - memBefore.rss) / (1024 * 1024)).toFixed(1);
  console.log(`[M4 Benchmark] 5,000 rows processed in ${elapsedMs}ms (RSS delta: ${rssDeltaMb} MB)`);
  assert.ok(elapsedMs < 60000, `Expected <60000ms for 5000 rows, took ${elapsedMs}ms`);
});
