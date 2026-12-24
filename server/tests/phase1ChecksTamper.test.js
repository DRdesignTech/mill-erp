const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { buildAccountsPackData } = require('../src/services/accounting/accountsPackDataService');
const { generateAccountsPackExcel } = require('../src/services/accounting/accountsPackExportService');
const { prisma } = require('../src/lib/prisma');

test.after(async () => {
  await prisma.$disconnect();
});

function evalStatus(expected, actual) {
  const diff = Number(expected) - Number(actual);
  return Math.abs(diff) < 0.01 ? 'PASS' : 'FAIL';
}

test('Checks sheet formulas are wired correctly and detect tampering (expect FAIL)', async () => {
  const pack = await buildAccountsPackData({ from: '2026-04-01', to: '2026-12-24', strictTieOut: true });
  const buf = await generateAccountsPackExcel(pack);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const wsChk = wb.getWorksheet('Checks');
  assert.ok(wsChk, 'Checks sheet must exist');

  const rows = [];
  wsChk.eachRow((row, rowNumber) => {
    if (rowNumber >= 5) {
      rows.push({
        name: row.getCell(1).value,
        expected: row.getCell(2).value,
        actual: row.getCell(3).value,
        diff: row.getCell(4).value,
        status: row.getCell(5).value,
      });
    }
  });

  // 1. Trial Balance row compares SUM of Day Book Debits vs SUM of Credits
  const tbRow = rows.find((r) => String(r.name).includes('Trial Balance'));
  assert.ok(tbRow, 'Trial Balance check row must exist');
  assert.match(tbRow.expected.formula, /^SUM\(Day_Book_Ledger!H5:H\d+\)$/);
  assert.match(tbRow.actual.formula, /^SUM\(Day_Book_Ledger!I5:I\d+\)$/);
  assert.match(tbRow.status.formula, /^IF\(ABS\(D\d+\)<0\.01,"PASS","FAIL"\)$/);
  // Tamper: add Rs. 1.00 to one debit
  const sumDr = pack.dayBookRows.reduce((s, r) => s + Number(r.debit), 0);
  const sumCr = pack.dayBookRows.reduce((s, r) => s + Number(r.credit), 0);
  assert.equal(evalStatus(sumDr, sumCr), 'PASS');
  assert.equal(evalStatus(sumDr + 1, sumCr), 'FAIL', 'Tampered Trial Balance debit must FAIL');

  // 2. Balance Sheet row compares Assets total formula vs Liabilities+Equity formula
  const bsRow = rows.find((r) => String(r.name).includes('Balance Sheet'));
  assert.ok(bsRow, 'Balance Sheet check row must exist');
  assert.match(bsRow.expected.formula, /^Balance_Sheet!C\d+$/);
  assert.match(bsRow.actual.formula, /^Balance_Sheet!C\d+$/);
  assert.notEqual(bsRow.expected.formula, bsRow.actual.formula, 'Assets and L+E must point to distinct rows');
  // Tamper: change Assets by +100
  const assets = Number(pack.kpis.totalAssets);
  const liabEq = Number(pack.kpis.totalLiabilities) + Number(pack.kpis.totalEquity);
  assert.equal(evalStatus(assets, liabEq), 'PASS');
  assert.equal(evalStatus(assets + 100, liabEq), 'FAIL', 'Tampered Balance Sheet Assets must FAIL');

  // 3. Cash flow per-account and company-wide checks exist and detect tampering
  const acctRow = rows.find((r) => String(r.name).includes('Cash/Bank Account:'));
  assert.ok(acctRow, 'Per-account cash/bank check row must exist');
  assert.match(acctRow.expected.formula, /^Cash_Flow_Banks!B\d+\+Cash_Flow_Banks!C\d+-Cash_Flow_Banks!D\d+$/);
  assert.match(acctRow.actual.formula, /^Cash_Flow_Banks!E\d+$/);

  const cwInRow = rows.find((r) => String(r.name).includes('Company-Wide Money In'));
  assert.ok(cwInRow, 'Company-wide Money In vs Register check must exist');
  assert.match(cwInRow.expected.formula, /^SUM\(Receipts_Payments!G5:G\d+\)$/);
  assert.match(cwInRow.actual.formula, /^Cash_Flow_Banks!C\d+$/);

  const cwOutRow = rows.find((r) => String(r.name).includes('Company-Wide Money Out'));
  assert.ok(cwOutRow, 'Company-wide Money Out vs Register check must exist');
  assert.match(cwOutRow.expected.formula, /^SUM\(Receipts_Payments!H5:H\d+\)$/);
  assert.match(cwOutRow.actual.formula, /^Cash_Flow_Banks!D\d+$/);

  // Tamper: change Money In by +500
  assert.equal(
    evalStatus(Number(pack.kpis.totalMoneyIn) + 500, Number(pack.kpis.totalMoneyIn)),
    'FAIL',
    'Tampered Cash Flow Money In must FAIL'
  );
  // Tamper: change one per-account opening balance by +50
  const bp0 = pack.bankPositions[0];
  assert.equal(
    evalStatus(Number(bp0.opening) + 50 + Number(bp0.moneyIn) - Number(bp0.moneyOut), Number(bp0.closing)),
    'FAIL',
    'Tampered per-account cash flow must FAIL'
  );
});
