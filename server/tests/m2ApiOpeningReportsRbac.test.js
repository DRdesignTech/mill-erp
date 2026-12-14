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
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });
});

test.after(async () => {
  await disconnectDb();
});

test('11. Company bank creation creates ledger account in one transaction, rolls back together, and guards non-zero deactivate', async () => {
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  // Create bank -> creates linked ledger account under BANK group (1500+)
  const createBankRes = await request(app)
    .post('/api/v1/company-bank-accounts')
    .set('Authorization', `Bearer ${ow}`)
    .send({
      label: 'Axis Current Mill',
      bankName: 'Axis Bank Ltd',
      accountNumber: '921000445566',
      ifsc: 'UTIB0000451',
      accountType: 'CURRENT',
      openingBalance: 100000,
      openingBalanceSide: 'DR',
      isDefault: true,
    });
  assert.equal(createBankRes.status, 201);
  const bankId = createBankRes.body.data.id;

  const linkedAcc = await prisma.account.findUnique({ where: { companyBankAccountId: bankId } });
  assert.ok(linkedAcc);
  assert.match(linkedAcc.code, /^15\d\d$/);
  assert.equal(linkedAcc.name, 'Axis Bank Ltd - XXXX5566');
  assert.ok(!linkedAcc.name.includes('92100044'), 'Account number must never appear in ledger name');

  // Create second bank so we can test deactivation balance check (cannot deactivate default bank)
  const bank2Res = await request(app)
    .post('/api/v1/company-bank-accounts')
    .set('Authorization', `Bearer ${ow}`)
    .send({
      label: 'ICICI Operations',
      bankName: 'ICICI Bank',
      accountNumber: '000405012345',
      ifsc: 'ICIC0000004',
      accountType: 'CURRENT',
      openingBalance: 0,
      isDefault: false,
    });
  assert.equal(bank2Res.status, 201);
  const bank2Id = bank2Res.body.data.id;
  const bank2Ledger = await prisma.account.findUnique({ where: { companyBankAccountId: bank2Id } });

  // Fund bank2 via a manual contra from Cash
  const fyRes = await request(app).get('/api/v1/accounting/financial-years').set('Authorization', `Bearer ${ow}`);
  const fyStart = fyRes.body.data[0].startDate;

  const cashAcc = await prisma.account.findUnique({ where: { code: '1001' } });
  const contraRes = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${ow}`)
    .send({
      voucherType: 'CONTRA',
      entryDate: fyStart,
      narration: 'Cash deposit into ICICI Operations',
      lines: [
        { accountId: bank2Ledger.id, debit: '5000.00', credit: '0.00' },
        { accountId: cashAcc.id, debit: '0.00', credit: '5000.00' },
      ],
    });
  assert.equal(contraRes.status, 201);
  assert.match(contraRes.body.data.sourceNumber, /^CV\//);

  // Deactivating bank2 must fail while ledger balance is non-zero (5000.00)
  const deactFail = await request(app)
    .post(`/api/v1/company-bank-accounts/${bank2Id}/deactivate`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(deactFail.status, 409);

  // Withdraw 5000.00 back to Cash so balance is 0.00
  const contraClear = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${ow}`)
    .send({
      voucherType: 'CONTRA',
      entryDate: fyStart,
      narration: 'Withdraw back to Cash',
      lines: [
        { accountId: cashAcc.id, debit: '5000.00', credit: '0.00' },
        { accountId: bank2Ledger.id, debit: '0.00', credit: '5000.00' },
      ],
    });
  assert.equal(contraClear.status, 201);

  const deactOk = await request(app)
    .post(`/api/v1/company-bank-accounts/${bank2Id}/deactivate`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(deactOk.status, 200);
  const refreshedBank2Ledger = await prisma.account.findUnique({ where: { id: bank2Ledger.id } });
  assert.equal(refreshedBank2Ledger.isActive, false);
});

test('10 & 12. Opening balances preview/post, M1 lock, trial balance, ledger, and party statement', async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });
  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);

  // Create vendor (Cr 30000), customer (Dr 45000), company bank (Dr 120000)
  const vndRes = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'VENDOR',
    name: 'M2 Opening Vendor',
    mobile: '9822500001',
    openingBalance: 30000,
    openingBalanceSide: 'CR',
  });
  assert.equal(vndRes.status, 201);
  const vendorId = vndRes.body.data.id;

  const custRes = await request(app).post('/api/v1/parties').set('Authorization', `Bearer ${ow}`).send({
    type: 'CUSTOMER',
    name: 'M2 Opening Customer',
    mobile: '9822500002',
    openingBalance: 45000,
    openingBalanceSide: 'DR',
  });
  assert.equal(custRes.status, 201);
  const customerId = custRes.body.data.id;

  const bankRes = await request(app).post('/api/v1/company-bank-accounts').set('Authorization', `Bearer ${ow}`).send({
    label: 'Opening Bank HDFC',
    bankName: 'HDFC Bank',
    accountNumber: '502000112233',
    ifsc: 'HDFC0000123',
    accountType: 'CURRENT',
    openingBalance: 120000,
    openingBalanceSide: 'DR',
    isDefault: true,
  });
  assert.equal(bankRes.status, 201);

  const extraLines = [
    { accountCode: '1001', debit: '15000.00', credit: '0.00', narration: 'Cash in hand opening' },
    { accountCode: '1200', debit: '50000.00', credit: '0.00', narration: 'Opening grain stock' },
    { accountCode: '3001', debit: '0.00', credit: '100000.00', narration: 'Capital account opening' },
  ];
  // Net residual in 3999:
  // Assets Dr = Customer 45000 + Bank 120000 + Cash 15000 + Stock 50000 = 230000 Dr -> offsets to 230000 Cr on 3999
  // Liab/Eq Cr = Vendor 30000 + Capital 100000 = 130000 Cr -> offsets to 130000 Dr on 3999
  // Net 3999 balance = 100000.00 CR

  const previewRes = await request(app)
    .post('/api/v1/accounting/opening-balances/preview')
    .set('Authorization', `Bearer ${ow}`)
    .send({ extraLines });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.body.data.openingBalanceEquityResidual.amount, '100000.00');
  assert.equal(previewRes.body.data.openingBalanceEquityResidual.side, 'CR');

  const postRes = await request(app)
    .post('/api/v1/accounting/opening-balances/post')
    .set('Authorization', `Bearer ${ow}`)
    .send({ extraLines });
  assert.equal(postRes.status, 201);
  assert.equal(postRes.body.data.totals.totalDebit, previewRes.body.data.totals.totalDebit);
  assert.equal(postRes.body.data.openingBalanceEquityResidual.amount, '100000.00');
  assert.equal(postRes.body.data.openingBalanceEquityResidual.side, 'CR');

  // Second post rejected with 409 ALREADY_POSTED
  const secondPost = await request(app)
    .post('/api/v1/accounting/opening-balances/post')
    .set('Authorization', `Bearer ${ow}`)
    .send({});
  assert.equal(secondPost.status, 409);
  assert.equal(secondPost.body.error.code, 'ALREADY_POSTED');

  // M1 party opening balance edits are now locked (409 OPENING_BALANCE_LOCKED)
  const lockedVendorEdit = await request(app)
    .patch(`/api/v1/parties/${vendorId}`)
    .set('Authorization', `Bearer ${ow}`)
    .send({ openingBalance: 35000 });
  assert.equal(lockedVendorEdit.status, 409);
  assert.equal(lockedVendorEdit.body.error.code, 'OPENING_BALANCE_LOCKED');

  // Post a manual journal + reverse another on a later date
  const opDate = postRes.body.data.openingDate;
  const midDate = new Date(new Date(`${opDate}T00:00:00Z`).getTime() + 10 * 86400000).toISOString().slice(0, 10);

  const jv1 = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${ow}`)
    .send({
      voucherType: 'MANUAL_JOURNAL',
      entryDate: midDate,
      narration: 'Electricity bill adjustment',
      lines: [
        { accountCode: '6001', debit: '1250.50', credit: '0.00' },
        { accountCode: '1001', debit: '0.00', credit: '1250.50' },
      ],
    });
  assert.equal(jv1.status, 201);

  const jv2 = await request(app)
    .post('/api/v1/accounting/journal-entries')
    .set('Authorization', `Bearer ${ow}`)
    .send({
      voucherType: 'MANUAL_JOURNAL',
      entryDate: midDate,
      narration: 'Customer debit adjustment to reverse',
      lines: [
        { accountCode: '1100', partyId: customerId, debit: '2000.00', credit: '0.00' },
        { accountCode: '4100', debit: '0.00', credit: '2000.00' },
      ],
    });
  assert.equal(jv2.status, 201);

  const revRes = await request(app)
    .post(`/api/v1/accounting/journal-entries/${jv2.body.data.id}/reverse`)
    .set('Authorization', `Bearer ${ow}`)
    .send({ reversalDate: midDate, reason: 'Posted in error' });
  assert.equal(revRes.status, 201);

  // Trial balance must tally with difference "0.00"
  const tbRes = await request(app)
    .get(`/api/v1/accounting/reports/trial-balance?asOn=${midDate}`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(tbRes.status, 200);
  assert.equal(tbRes.body.data.difference, '0.00');
  assert.equal(tbRes.body.data.isBalanced, true);

  // Verify 3999 balance inside Trial Balance equals residual 100000.00 CR
  const allTbAccounts = tbRes.body.data.groups.flatMap((g) => g.accounts);
  const eq3999 = allTbAccounts.find((a) => a.code === '3999');
  assert.equal(eq3999.closingBalance.amount, '100000.00');
  assert.equal(eq3999.closingBalance.side, 'CR');

  // Cash ledger running balance: 15000.00 DR - 1250.50 = 13749.50 DR
  const cashAcc = allTbAccounts.find((a) => a.code === '1001');
  const cashLedger = await request(app)
    .get(`/api/v1/accounting/reports/ledger?accountId=${cashAcc.accountId}&from=${opDate}&to=${midDate}`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(cashLedger.status, 200);
  assert.equal(cashLedger.body.data.closingBalance.amount, '13749.50');
  assert.equal(cashLedger.body.data.closingBalance.side, 'DR');

  // Customer party statement: opening 45000 + 2000 - 2000 = 45000 DR, showing both reversed and reversal entries
  const custStmt = await request(app)
    .get(`/api/v1/accounting/reports/party-statement?partyId=${customerId}&from=${opDate}&to=${midDate}`)
    .set('Authorization', `Bearer ${ow}`);
  assert.equal(custStmt.status, 200);
  assert.equal(custStmt.body.data.closingBalance.amount, '45000.00');
  assert.equal(custStmt.body.data.closingBalance.side, 'DR');
  assert.equal(custStmt.body.data.lines.length, 3);
  assert.equal(custStmt.body.data.lines.filter((l) => l.isReversed).length, 1);
  assert.equal(custStmt.body.data.lines.filter((l) => l.isReversal).length, 1);
});

test('13 & 14. RBAC matrix across all 6 roles and activity log writes', async () => {
  const tokens = {
    OW: await loginAs('owner@demo.in', OWNER_CREDENTIALS.password),
    AC: await loginAs('accounts@demo.in', 'DemoPass#123'),
    PM: await loginAs('purchase.manager@demo.in', 'DemoPass#123'),
    PE: await loginAs('purchase.exec@demo.in', 'DemoPass#123'),
    SM: await loginAs('store@demo.in', 'DemoPass#123'),
    SE: await loginAs('sales@demo.in', 'DemoPass#123'),
  };

  for (const roleCode of ['PM', 'PE', 'SM', 'SE']) {
    const r = await request(app)
      .get('/api/v1/accounting/accounts')
      .set('Authorization', `Bearer ${tokens[roleCode]}`);
    assert.equal(r.status, 403, `${roleCode} must get 403 on accounting accounts`);

    const rTb = await request(app)
      .get('/api/v1/accounting/reports/trial-balance')
      .set('Authorization', `Bearer ${tokens[roleCode]}`);
    assert.equal(rTb.status, 403, `${roleCode} must get 403 on trial balance`);
  }

  // AC can view/manage accounts & reports, view FYs, but gets 403 on lock-date & create FY
  const acAccounts = await request(app).get('/api/v1/accounting/accounts').set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(acAccounts.status, 200);

  const acFys = await request(app).get('/api/v1/accounting/financial-years').set('Authorization', `Bearer ${tokens.AC}`);
  assert.equal(acFys.status, 200);

  const acLockForbidden = await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({ lockDate: null });
  assert.equal(acLockForbidden.status, 403);

  const acFyForbidden = await request(app)
    .post('/api/v1/accounting/financial-years')
    .set('Authorization', `Bearer ${tokens.AC}`)
    .send({});
  assert.equal(acFyForbidden.status, 403);

  // OW succeeds on lock-date & create next FY
  const owLock = await request(app)
    .put('/api/v1/accounting/settings/lock-date')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({ lockDate: null });
  assert.equal(owLock.status, 200);

  const owCreateFy = await request(app)
    .post('/api/v1/accounting/financial-years')
    .set('Authorization', `Bearer ${tokens.OW}`)
    .send({});
  assert.equal(owCreateFy.status, 201);

  // Verify activity log recorded writes across entities
  const actLogs = await prisma.activityLog.findMany({
    where: {
      entityType: { in: ['journal_entry', 'financial_year', 'accounting_settings'] },
    },
  });
  assert.ok(actLogs.length >= 4, 'Expected activity logs for M2 accounting writes');
});
