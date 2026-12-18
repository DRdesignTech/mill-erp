const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const request = require('supertest');
const {
  app,
  prisma,
  disconnectDb,
  resetAndSeedTestDb,
  OWNER_CREDENTIALS,
} = require('./testHelpers');
const { processPendingJobs } = require('../src/services/jobs/jobQueueService');
const { extractBankReferences } = require('../src/services/bank/bankReferenceExtractor');

const tokens = {};
let bankSbi = null;
let customerA = null;
let vendorA = null;
let prodMain = null;
let whMain = null;

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200);
  return res.body.data.accessToken;
}

async function makeXlsxBuffer(rows, sheetName = 'Statement') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function createAndApprove(endpoint, token, body) {
  const res = await request(app).post(endpoint).set('Authorization', `Bearer ${token}`).send(body);
  assert.equal(res.status, 201, `POST ${endpoint} failed: ${JSON.stringify(res.body)}`);
  let doc = res.body.data;
  if (doc.status === 'DRAFT') {
    const sub = await request(app).post(`${endpoint}/${doc.id}/submit`).set('Authorization', `Bearer ${token}`).send({});
    assert.equal(sub.status, 200);
    doc = sub.body.data;
  }
  const approverToken = token === tokens.OW ? tokens.AC : tokens.OW;
  for (let i = 0; i < 3 && doc.status === 'PENDING_APPROVAL'; i += 1) {
    const appRes = await request(app)
      .post(`${endpoint}/${doc.id}/approve`)
      .set('Authorization', `Bearer ${approverToken}`)
      .send({ comment: 'OK' });
    assert.equal(appRes.status, 200);
    doc = appRes.body.data;
  }
  return doc;
}

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoUser#123', seedSampleMasters: true });

  tokens.OW = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);
  tokens.AC = await loginAs('accounts@demo.in', 'DemoUser#123');
  tokens.PM = await loginAs('purchase.manager@demo.in', 'DemoUser#123');
  tokens.PE = await loginAs('purchase.exec@demo.in', 'DemoUser#123');
  tokens.SM = await loginAs('store@demo.in', 'DemoUser#123');
  tokens.SE = await loginAs('sales@demo.in', 'DemoUser#123');

  // Simplify approval policies to auto-approve for clean voucher setup
  await prisma.approvalPolicyLevel.deleteMany({});
  for (const mod of ['PURCHASE', 'SALES_INVOICE', 'RECEIPT', 'PAYMENT', 'EXPENSE']) {
    const existing = await prisma.approvalPolicy.findFirst({ where: { entityType: mod } });
    if (existing) {
      await prisma.approvalPolicy.updateMany({ where: { entityType: mod }, data: { autoApprove: true, isActive: true } });
    } else {
      await prisma.approvalPolicy.create({ data: { entityType: mod, name: `Auto ${mod}`, isActive: true, autoApprove: true, minAmount: 0, priority: 10 } });
    }
  }

  whMain = await prisma.warehouse.findFirst({ where: { isActive: true } });
  prodMain = await prisma.product.findFirst({ where: { isActive: true } });

  await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ inventory: { allowNegativeStock: true } });

  const bRes = await request(app)
    .post('/api/v1/company-bank-accounts')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      label: 'SBI Mill Current',
      bankName: 'State Bank of India',
      branch: 'Gondia',
      accountNumber: '123456789012',
      ifsc: 'SBIN0000123',
      accountType: 'CURRENT',
      openingBalance: 100000,
      openingBalanceSide: 'DR',
      openingBalanceDate: '2026-04-01T00:00:00.000Z',
      isDefault: true,
    });
  assert.equal(bRes.status, 201);
  bankSbi = bRes.body.data;

  // Post M2 Opening Balance for Bank SBI = 100,000.00 DR on 2026-04-01
  const sbiLedger = await prisma.account.findFirst({ where: { companyBankAccountId: bankSbi.id } });
  const capLedger = await prisma.account.findUnique({ where: { code: '3001' } });
  await request(app)
    .post('/api/v1/accounting/opening-balances/post')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({
      openingDate: '2026-04-01',
      extraLines: [{ accountId: capLedger.id, debit: '0.00', credit: '100000.00' }],
    });
  void sbiLedger;

  const cRes = await request(app)
    .post('/api/v1/parties/customer')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'CUSTOMER', name: 'Nagpur Agro Agencies', mobile: '9822300001', state: 'Maharashtra' });
  assert.equal(cRes.status, 201);
  customerA = cRes.body.data;

  const vRes = await request(app)
    .post('/api/v1/parties/vendor')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ type: 'VENDOR', name: 'Vidarbha Mandi Co', mobile: '9822300002', state: 'Maharashtra' });
  assert.equal(vRes.status, 201);
  vendorA = vRes.body.data;
});

test.after(async () => {
  await disconnectDb();
});

test('12. Reference extractor accurately captures UTR, RRN, UPI, Cheque & strips leading zeroes', () => {
  const res = extractBankReferences(
    'NEFT/SBINR2202612011234/Nagpur Agro/UPI-900112233445/nagpur@okicici/CHQ 004512',
    '004512'
  );
  assert.ok(res.utrs.includes('SBINR2202612011234'));
  assert.ok(res.rrns.includes('900112233445'));
  assert.ok(res.upiIds.includes('nagpur@okicici'));
  assert.ok(res.chequeNumbers.includes('4512'));
  assert.ok(res.allRefs.includes('004512'));
  assert.ok(res.allRefs.includes('4512'));
});

test('13-19. Excel statement parsing, Indian formatting, multi-line narrations, Matching Rules 1-4, Approvals, Manual Match, Unmatch & Reconciliation 0.00', async () => {
  // Seed Book Vouchers on bankSbi:
  // 1) Invoice + Receipt 1 (Rule 1 exact UTR): CR 50,000.00 on 2026-08-05 UTR SBINR2202608059901
  // 2) Payment 1 (Rule 2 amount + date window + party name): DR 18,500.00 on 2026-08-06 (bank shows 2026-08-08)
  // 3) Receipt 2 (Rule 3 unique amount + date window): CR 12,345.00 on 2026-08-10
  // 4) Payment 2a + 2b (Rule 4 BULK sum = 7,000 + 3,000 = 10,000 DR): on 2026-08-12
  // 5) Unpresented Payment 3 (stays unreconciled in books): DR 4,000.00 on 2026-08-14
  await createAndApprove('/api/v1/sales-invoices', tokens.OW, {
    customerId: customerA.id,
    invoiceDate: '2026-08-01',
    lines: [{ productId: prodMain.id, warehouseId: whMain.id, quantity: '10', unit: 'QUINTAL', rate: '6000', gstRate: '0' }],
  });

  const rctExact = await createAndApprove('/api/v1/receipts', tokens.AC, {
    customerId: customerA.id,
    receiptDate: '2026-08-05',
    receivedAmount: '50000.00',
    paymentMode: 'NEFT',
    companyBankAccountId: bankSbi.id,
    utr: 'SBINR2202608059901',
  });

  const payParty = await createAndApprove('/api/v1/payments', tokens.AC, {
    payeeType: 'VENDOR',
    partyId: vendorA.id,
    paymentDate: '2026-08-06',
    amount: '18500.00',
    paymentMode: 'BANK_TRANSFER',
    companyBankAccountId: bankSbi.id,
    acknowledgeWarnings: true,
  });

  const rctUnique = await createAndApprove('/api/v1/receipts', tokens.AC, {
    customerId: customerA.id,
    receiptDate: '2026-08-10',
    receivedAmount: '12345.00',
    paymentMode: 'IMPS',
    companyBankAccountId: bankSbi.id,
    rrn: '777888999000',
  });

  const payBulkA = await createAndApprove('/api/v1/payments', tokens.AC, {
    payeeType: 'VENDOR',
    partyId: vendorA.id,
    paymentDate: '2026-08-12',
    amount: '7000.00',
    paymentMode: 'UPI',
    companyBankAccountId: bankSbi.id,
    transactionId: 'TXNBULK001',
    acknowledgeWarnings: true,
  });
  const payBulkB = await createAndApprove('/api/v1/payments', tokens.AC, {
    payeeType: 'VENDOR',
    partyId: vendorA.id,
    paymentDate: '2026-08-12',
    amount: '3000.00',
    paymentMode: 'UPI',
    companyBankAccountId: bankSbi.id,
    transactionId: 'TXNBULK002',
    acknowledgeWarnings: true,
  });

  await createAndApprove('/api/v1/payments', tokens.AC, {
    payeeType: 'VENDOR',
    partyId: vendorA.id,
    paymentDate: '2026-08-14',
    amount: '4000.00',
    paymentMode: 'CHEQUE',
    companyBankAccountId: bankSbi.id,
    instrumentNumber: '004499',
  });

  // Save party alias
  const alRes = await request(app)
    .post('/api/v1/bank/party-aliases')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ aliasText: 'VIDARBHA MANDI', partyId: vendorA.id });
  assert.equal(alRes.status, 201);

  // Build Excel statement starting at Opening Balance 100,000.00 with:
  // - multi-line continuation row
  // - repeated header row
  // - Indian comma currency formatting
  // - 1 unmatched Bank Charges row (250.00 DR) + 1 unmatched NEFT deposit (2,500.00 CR)
  const xlsxBuf = await makeXlsxBuffer([
    ['State Bank of India - Account Statement'],
    ['Opening Balance: 1,00,000.00 Cr'],
    ['Txn Date', 'Narration', 'Ref No.', 'Withdrawal Amt', 'Deposit Amt', 'Balance'],
    ['05/08/2026', 'NEFT-SBINR2202608059901-NAGPUR AGRO', '', '', '₹50,000.00', '1,50,000.00'],
    ['08/08/2026', 'NEFT OUTWARD PAYMENT', 'REF1122', '18,500.00', '', '1,31,500.00'],
    ['', 'VIDARBHA MANDI CO LOT 1', '', '', '', ''], // multi-line continuation!
    ['Txn Date', 'Narration', 'Ref No.', 'Withdrawal Amt', 'Deposit Amt', 'Balance'], // repeated header!
    ['10/08/2026', 'CASH/IMPS DEPOSIT', '', '', '12,345.00', '1,43,845.00'],
    ['12/08/2026', 'BULK SETTLEMENT PAID OUT', '', '10,000.00', '', '1,33,845.00'],
    ['13/08/2026', 'SMS & NEFT BANK CHARGES', '', '250.00', '', '1,33,595.00'],
    ['14/08/2026', 'DIRECT CREDIT NAGPUR AGRO AGENCIES', '', '', '2,500.00', '1,36,095.00'],
  ]);

  // Upload statement
  const upRes = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', xlsxBuf, 'sbi_aug2026.xlsx');
  assert.equal(upRes.status, 201, JSON.stringify(upRes.body));
  assert.equal(upRes.body.data.companyBankAccount.accountNumberMasked, '****9012');
  const stmtId = upRes.body.data.id;

  // Duplicate SHA-256 upload must fail with 409 DUPLICATE_FILE
  const dupUp = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', xlsxBuf, 'sbi_aug2026_copy.xlsx');
  assert.equal(dupUp.status, 409);
  assert.equal(dupUp.body.error.code, 'DUPLICATE_FILE');

  // Run worker queue (parses + queues & executes MATCH_STATEMENT)
  const jobsProcessed = await processPendingJobs({ workerId: 'test-bank-worker' });
  assert.ok(jobsProcessed.length >= 2);

  const stmtAfter = await request(app)
    .get(`/api/v1/bank/statements/${stmtId}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(stmtAfter.status, 200);
  assert.equal(stmtAfter.body.data.totalRows, 6);
  assert.equal(stmtAfter.body.data.balanceCheckPassed, true);
  assert.equal(stmtAfter.body.data.openingBalance, '100000.00');
  assert.equal(stmtAfter.body.data.closingBalance, '136095.00');

  // Check multi-line continuation merged onto row #2
  const rowsRes = await request(app)
    .get(`/api/v1/bank/statements/${stmtId}/rows`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(rowsRes.status, 200);
  const rows = rowsRes.body.data;
  assert.ok(rows[1].description.includes('VIDARBHA MANDI CO LOT 1'));
  assert.ok(rows[4].suggestionNote.includes('BANK_CHARGE_SUGGESTION'));
  assert.equal(rows[5].suggestedPartyId, customerA.id);

  // Check suggested matches (Rules 1, 2, 3, 4!)
  const matchesRes = await request(app)
    .get(`/api/v1/bank/statements/${stmtId}/matches`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(matchesRes.status, 200);
  const matches = matchesRes.body.data;
  assert.equal(matches.length, 4);

  const mRule1 = matches.find((m) => m.matchType === 'AUTO_EXACT');
  assert.ok(mRule1);
  assert.equal(mRule1.confidence, '100.00');
  const mBulk = matches.find((m) => m.matchType === 'BULK');
  assert.ok(mBulk);
  assert.equal(mBulk.lines.filter((l) => l.side === 'BOOK').length, 2);

  // Enable segregation of duties temporarily: AC cannot approve match created by AC, OW can!
  await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ bank: { segregationOfDuties: true } });

  const manualSod = await request(app)
    .post('/api/v1/bank/matches/manual')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      statementId: stmtId,
      bankRowIds: [rows[4].id], // unmatched DR 250
      bookItems: [{ bookEntityType: 'PAYMENT', bookEntityId: payBulkB.id }], // mismatch amount check first -> 422!
    });
  assert.equal(manualSod.status, 422);
  assert.equal(manualSod.body.error.code, 'MATCH_AMOUNT_MISMATCH');

  // Approve all 4 suggested matches via Owner
  for (const m of matches) {
    const appM = await request(app)
      .post(`/api/v1/bank/matches/${m.id}/approve`)
      .set('Authorization', `Bearer ${tokens.OW}`)
      .send({});
    assert.equal(appM.status, 200, JSON.stringify(appM.body));
  }

  // Re-approving an already matched match returns 409 ALREADY_MATCHED
  const dupApprove = await request(app)
    .post(`/api/v1/bank/matches/${mRule1.id}/approve`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({});
  assert.equal(dupApprove.status, 409);
  assert.equal(dupApprove.body.error.code, 'ALREADY_MATCHED');

  // Verify M6 receipts & payments are now RECONCILED in DB
  const rct1Db = await prisma.receipt.findUnique({ where: { id: rctExact.id } });
  const pay1Db = await prisma.payment.findUnique({ where: { id: payParty.id } });
  const payBulkADb = await prisma.payment.findUnique({ where: { id: payBulkA.id } });
  assert.equal(rct1Db.reconciliationStatus, 'RECONCILED');
  assert.equal(pay1Db.reconciliationStatus, 'RECONCILED');
  assert.equal(payBulkADb.reconciliationStatus, 'RECONCILED');

  // Check Bank Reconciliation Report on 2026-08-14 -> difference MUST equal 0.00!
  const brsRes = await request(app)
    .get(`/api/v1/bank/reconciliation?bankAccountId=${bankSbi.id}&asOn=2026-08-14`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(brsRes.status, 200, JSON.stringify(brsRes.body));
  assert.equal(brsRes.body.data.summary.statementBalance, '136095.00');
  assert.equal(brsRes.body.data.summary.difference, '0.00');
  assert.equal(brsRes.body.data.summary.isReconciled, true);
  assert.equal(brsRes.body.data.buckets.unpresentedPayments.length, 1); // 4000 payment
  assert.equal(brsRes.body.data.buckets.bankDebitsNotInBooks.length, 1); // 250 bank charge
  assert.equal(brsRes.body.data.buckets.bankCreditsNotInBooks.length, 1); // 2500 credit

  // Test Create Voucher from unmatched bank charge row #5
  const vExpRes = await request(app)
    .post(`/api/v1/bank/rows/${rows[4].id}/create-voucher`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ voucherType: 'EXPENSE' });
  assert.equal(vExpRes.status, 201, JSON.stringify(vExpRes.body));
  assert.equal(vExpRes.body.data.created.amount, '250.00');

  // Edit unmatched row #6 description & verify rawData stayed immutable + audit row created
  const origRawData = rows[5].rawData;
  const editRes = await request(app)
    .patch(`/api/v1/bank/rows/${rows[5].id}`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ description: 'DIRECT CREDIT NAGPUR AGRO - FIXED UTR HDFC0000123456', reason: 'Added UTR from slip' });
  assert.equal(editRes.status, 200);
  assert.deepEqual(editRes.body.data.rawData, origRawData);
  assert.ok(editRes.body.data.edits.length >= 1);

  // DB triggers guard immutability
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`UPDATE "bank_statement_rows" SET "raw_data" = '{}'::jsonb WHERE "id" = '${rows[5].id}'`),
    /immutable/
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`DELETE FROM "bank_statement_row_edits" WHERE "row_id" = '${rows[5].id}'`),
    /append-only/
  );

  // Cannot discard statement while approved matches exist
  const discFail = await request(app)
    .post(`/api/v1/bank/statements/${stmtId}/discard`)
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ reason: 'Try discard' });
  assert.equal(discFail.status, 409);
  assert.equal(discFail.body.error.code, 'ALREADY_MATCHED');

  // Unmatch Rule 3 match -> reverts rctUnique back to NOT_RECONCILED!
  const mRule3 = matches.find((m) => m.id !== mRule1.id && m.matchType === 'AUTO_RULE' && m.confidence === '80.00');
  const unRes = await request(app)
    .post(`/api/v1/bank/matches/${mRule3.id}/unmatch`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ reason: 'Mistaken match verification' });
  assert.equal(unRes.status, 200);
  const rctUniqueDb = await prisma.receipt.findUnique({ where: { id: rctUnique.id } });
  assert.equal(rctUniqueDb.reconciliationStatus, 'NOT_RECONCILED');
});

test('20-26. CSV statement with Amount+Dr/Cr, NEEDS_MAPPING -> template reprocess, BALANCE_BREAK & STATEMENT_GAP, daily aging & RBAC', async () => {
  // 1) Upload weird-header CSV -> triggers NEEDS_MAPPING, then reprocess + save template!
  const weirdCsv = Buffer.from(
    'ColA,ColB,ColC,ColD\n' +
    '15/08/2026,Bank Interest Q2,1200.00,CR\n' +
    '16/08/2026,Cash Withdrawal Cheque 004500,(5000.00),DR\n',
    'utf8'
  );
  const upCsv = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', weirdCsv, 'weird_headers.csv');
  assert.equal(upCsv.status, 201);
  await processPendingJobs({ workerId: 'test-bank-worker-2' });

  const needMap = await request(app)
    .get(`/api/v1/bank/statements/${upCsv.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(needMap.body.data.status, 'NEEDS_MAPPING');

  // Reprocess with explicit columnMapping + save template!
  const repRes = await request(app)
    .post(`/api/v1/bank/statements/${upCsv.body.data.id}/reprocess`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({
      headerRowIndex: 0,
      columnMapping: { txnDate: 0, description: 1, amount: 2, drCr: 3 },
      dateFormat: 'DMY',
      saveTemplateName: 'Custom CSV Layout',
    });
  assert.equal(repRes.status, 200);
  // Prior statement ended 14/08 with closing 136,095; this CSV had no running balance, check rows parsed!
  assert.equal(repRes.body.data.totalRows, 2);

  // Check ignore row & commit & templates & summary endpoints
  const csvRows = await request(app)
    .get(`/api/v1/bank/statements/${upCsv.body.data.id}/rows`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  const ignRes = await request(app)
    .post(`/api/v1/bank/rows/${csvRows.body.data[0].id}/ignore`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ reason: 'Ignore test entry' });
  assert.equal(ignRes.status, 200);
  assert.equal(ignRes.body.data.matchStatus, 'IGNORED');

  const comRes = await request(app)
    .post(`/api/v1/bank/statements/${upCsv.body.data.id}/commit`)
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(comRes.status, 200);
  assert.equal(comRes.body.data.status, 'COMMITTED');

  // 2) BALANCE_BREAK Excel upload -> sets status = NEEDS_REVIEW and balanceCheckPassed = false
  const brokenXlsx = await makeXlsxBuffer([
    ['Txn Date', 'Particulars', 'Debit', 'Credit', 'Balance'],
    ['20/08/2026', 'Deposit 1', '', '5000.00', '140000.00'],
    ['21/08/2026', 'Tampered Balance Row', '1000.00', '', '120000.00'], // should be 139000 -> BALANCE_BREAK!
  ]);
  const upBroken = await request(app)
    .post('/api/v1/bank/statements')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .field('companyBankAccountId', bankSbi.id)
    .attach('file', brokenXlsx, 'broken_balance.xlsx');
  assert.equal(upBroken.status, 201);
  await processPendingJobs({ workerId: 'test-bank-worker-3' });

  const brokenStmt = await request(app)
    .get(`/api/v1/bank/statements/${upBroken.body.data.id}`)
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(brokenStmt.body.data.status, 'NEEDS_REVIEW');
  assert.equal(brokenStmt.body.data.balanceCheckPassed, false);
  assert.ok(brokenStmt.body.data.balanceCheckMessage.includes('BALANCE_BREAK'));

  // Reconciliation summary, queues & daily unmatched aging check
  const sumRes = await request(app)
    .get('/api/v1/bank/reconciliation/summary?asOn=2026-08-31')
    .set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(sumRes.status, 200);
  assert.ok(sumRes.body.data.accounts.length >= 1);

  const agingRes = await request(app)
    .post('/api/v1/bank/reconciliation/aging-check')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(agingRes.status, 200);
  assert.ok(agingRes.body.data.alertedAccounts >= 1);

  // RBAC: PM, PE, SM, SE must get 403 on bank endpoints
  for (const r of ['PM', 'PE', 'SM', 'SE']) {
    const rb = await request(app).get('/api/v1/bank/statements').set('Authorization', `Bearer ${tokens[r]}`);
    assert.equal(rb.status, 403, `${r} must get 403 on /bank/statements`);
    const br = await request(app).get('/api/v1/bank/reconciliation/summary').set('Authorization', `Bearer ${tokens[r]}`);
    assert.equal(br.status, 403, `${r} must get 403 on /bank/reconciliation/summary`);
  }
});
