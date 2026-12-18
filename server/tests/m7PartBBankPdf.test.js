const test = require('node:test');
const assert = require('node:assert/strict');
const PDFDocument = require('pdfkit');
const request = require('supertest');
const {
  app,
  prisma,
  disconnectDb,
  resetAndSeedTestDb,
  OWNER_CREDENTIALS,
} = require('./testHelpers');
const { processPendingJobs } = require('../src/services/jobs/jobQueueService');

const tokens = {};
let bankSbi = null;
let customerA = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200);
  return res.body.data.accessToken;
}

function buildPdfBuffer(drawFn, pdfOptions = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, ...pdfOptions });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    drawFn(doc);
    doc.end();
  });
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoUser#123', seedSampleMasters: true });
  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoUser#123');

  const bRes = await request(app)
    .post('/api/v1/company-bank-accounts')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      label: 'SBI PDF Account',
      bankName: 'State Bank of India',
      branch: 'Gondia',
      accountNumber: '554433221100',
      ifsc: 'SBIN0000123',
      accountType: 'CURRENT',
      openingBalance: 50000,
      openingBalanceSide: 'DR',
      openingBalanceDate: '2026-04-01T00:00:00.000Z',
      isDefault: true,
    });
  assert.equal(bRes.status, 201);
  bankSbi = bRes.body.data;

  const capLedger = await prisma.account.findUnique({ where: { code: '3001' } });
  await request(app)
    .post('/api/v1/accounting/opening-balances/post')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      openingDate: '2026-04-01',
      extraLines: [{ accountId: capLedger.id, debit: '0.00', credit: '50000.00' }],
    });

  const cRes = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'CUSTOMER', name: 'Amravati Dal Mill', mobile: '9822900001', state: 'Maharashtra' });
  assert.equal(cRes.status, 201);
  customerA = cRes.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('27. PDF bank statement parsing respects bank.pdfEnabled, rejects scanned PDF, decrypts password PDF, and parses digital SBI PDF', async () => {
  // 1) Upload PDF while bank.pdfEnabled = false -> rejected 422
  const validPdf = await buildPdfBuffer((doc) => {
    doc.fontSize(12).text('State Bank of India - Statement of Account');
    doc.fontSize(10).text('Opening Balance: 50,000.00 Cr');
    doc.text('05/09/2026  NEFT/SBINR2202609051234/AMRAVATI DAL  CR  25,000.00  75,000.00');
    doc.text('06/09/2026  IMPS/CHARGES/BANK FEE  DR  150.00  74,850.00');
    doc.text('Closing Balance: 74,850.00 Cr');
  });

  const disabledRes = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', validPdf, 'sbi_sep2026.pdf');
  assert.equal(disabledRes.status, 422);

  // Enable bank.pdfEnabled
  const setEn = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ bank: { pdfEnabled: true } });
  assert.equal(setEn.status, 200);

  // 2) Create approved receipt matching UTR SBINR2202609051234
  const rctRes = await request(app)
    .post('/api/v1/receipts')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      customerId: customerA.id,
      receiptDate: '2026-09-05',
      receivedAmount: '25000.00',
      paymentMode: 'NEFT',
      companyBankAccountId: bankSbi.id,
      utr: 'SBINR2202609051234',
      submit: true,
    });
  assert.equal(rctRes.status, 201);
  if (rctRes.body.data.status === 'PENDING_APPROVAL') {
    await request(app)
      .post(`/api/v1/receipts/${rctRes.body.data.id}/approve`)
      .set('Authorization', `Bearer ${tokens.OW}`)
      .send({});
  }

  // 3) Upload valid digital PDF -> worker extracts, matches & reconciles!
  const upValid = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', validPdf, 'sbi_sep2026.pdf');
  assert.equal(upValid.status, 201, JSON.stringify(upValid.body));

  await processPendingJobs({ workerId: 'test-pdf-worker' });

  const stmtValid = await request(app)
    .get(`/api/v1/bank/statements/${upValid.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(stmtValid.status, 200);
  assert.equal(stmtValid.body.data.totalRows, 2);
  assert.equal(stmtValid.body.data.balanceCheckPassed, true);
  assert.equal(stmtValid.body.data.closingBalance, '74850.00');

  const matchesRes = await request(app)
    .get(`/api/v1/bank/statements/${upValid.body.data.id}/matches`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(matchesRes.body.data.length, 1);
  assert.equal(matchesRes.body.data[0].matchType, 'AUTO_EXACT');

  // Approve match & check reconciliation = 0.00
  const appRes = await request(app)
    .post(`/api/v1/bank/matches/${matchesRes.body.data[0].id}/approve`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(appRes.status, 200);

  const brsRes = await request(app)
    .get(`/api/v1/bank/reconciliation?bankAccountId=${bankSbi.id}&asOn=2026-09-06`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(brsRes.status, 200);
  assert.equal(brsRes.body.data.summary.difference, '0.00');
  assert.equal(brsRes.body.data.summary.isReconciled, true);

  // 4) Scanned/blank PDF (draw vector rect only, no text) -> FAILED with PDF_SCANNED_UNSUPPORTED
  const scannedPdf = await buildPdfBuffer((doc) => {
    doc.rect(50, 50, 200, 100).stroke();
  });
  const upScan = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', scannedPdf, 'scanned_stmt.pdf');
  assert.equal(upScan.status, 201);
  await processPendingJobs({ workerId: 'test-pdf-scan' });

  const scanAfter = await request(app)
    .get(`/api/v1/bank/statements/${upScan.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(scanAfter.body.data.status, 'FAILED');
  assert.equal(scanAfter.body.data.failureCode, 'PDF_SCANNED_UNSUPPORTED');

  // 5) Password-protected PDF: missing password -> PDF_PASSWORD_REQUIRED; reprocess with correct password -> parses!
  const encPdf = await buildPdfBuffer(
    (doc) => {
      doc.fontSize(12).text('HDFC Bank Encrypted Statement');
      doc.fontSize(10).text('10/09/2026  NEFT/HDFCR1234567890/TEST  CR  10,000.00  84,850.00');
    },
    { userPassword: 'SecretPdf#99' }
  );

  const upEnc = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', encPdf, 'hdfc_locked.pdf');
  assert.equal(upEnc.status, 201);
  await processPendingJobs({ workerId: 'test-pdf-enc' });

  const encNoPass = await request(app)
    .get(`/api/v1/bank/statements/${upEnc.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(encNoPass.body.data.status, 'FAILED');
  assert.equal(encNoPass.body.data.failureCode, 'PDF_PASSWORD_REQUIRED');

  const unlockRes = await request(app)
    .post(`/api/v1/bank/statements/${upEnc.body.data.id}/reprocess`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ pdfPassword: 'SecretPdf#99' });
  assert.equal(unlockRes.status, 200, JSON.stringify(unlockRes.body));
  assert.equal(unlockRes.body.data.totalRows, 1);

  // 6) Broken running balance PDF -> status = NEEDS_REVIEW
  const brokenPdf = await buildPdfBuffer((doc) => {
    doc.fontSize(10).text('12/09/2026  Payment 1  DR  1,000.00  83,850.00');
    doc.text('13/09/2026  Broken Math Row  DR  500.00  50,000.00');
  });
  const upBroken = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', brokenPdf, 'broken_math.pdf');
  assert.equal(upBroken.status, 201);
  await processPendingJobs({ workerId: 'test-pdf-broken' });

  const brokenAfter = await request(app)
    .get(`/api/v1/bank/statements/${upBroken.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(brokenAfter.body.data.status, 'NEEDS_REVIEW');
  assert.equal(brokenAfter.body.data.balanceCheckPassed, false);
});
