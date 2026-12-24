const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAccountsPackData } = require('../src/services/accounting/accountsPackDataService');
const { generateAccountsPackExcel, generateAccountsPackPdf } = require('../src/services/accounting/accountsPackExportService');
const { prisma } = require('../src/lib/prisma');

const FROM = '2026-04-01';
const TO = '2026-12-24';

test.after(async () => {
  await prisma.$disconnect();
});

test('Phase 1 acceptance tie-out as of 24-12-2026', async () => {
  const pack = await buildAccountsPackData({ from: FROM, to: TO, strictTieOut: true });
  const k = pack.kpis;

  // Core Balance Sheet & Control Ledger ties
  assert.equal(k.totalCustomerDue, '485500.00', 'Receivables must equal 4,85,500.00');
  assert.equal(k.totalVendorDue, '9610639.00', 'Vendor payables must equal 96,10,639.00');
  assert.equal(k.gstPayable, '71370.00', 'GST payable must equal 71,370.00');
  assert.equal(k.totalSalesReceived, '1264570.00', 'Customer money received incl. manual JVs must equal 12,64,570.00');

  // Assets = receivables + stock + positive bank
  assert.equal(k.positiveBank, '311500.00', 'Positive bank must equal 3,11,500.00');
  assert.equal(k.stockValue, '200000.00', 'Stock must equal 2,00,000.00');
  assert.equal(k.totalAssets, '997000.00', 'Assets must equal 9,97,000.00');

  // Liabilities = vendors + GST + negative cash/bank
  assert.equal(k.negativeCashBank, '7573407.00', 'Negative cash/bank must equal 75,73,407.00');
  assert.equal(k.totalLiabilities, '17255416.00', 'Liabilities must equal 1,72,55,416.00');

  // Equity & Accounting Identity
  assert.equal(k.capitalInvestment, '250000.00', 'Capital account (3001) must equal 2,50,000.00');
  assert.equal(k.openingBalanceEquity, '235000.00', 'Opening balance equity (3999) must equal 2,35,000.00');
  assert.equal(k.totalEquity, '-16258416.00', 'Equity must equal -1,62,58,416.00');
  assert.equal(pack.bs.isBalanced, true, 'Balance sheet must be balanced');
  assert.equal(pack.bs.difference, '0.00', 'Balance sheet difference must be 0.00');

  // Negative Cash & Bank split with exact required labels
  const negAccounts = pack.bs.liabilities.negativeCashAndBank.accounts;
  assert.ok(
    negAccounts.some((a) => a.name === 'Cash in Hand (negative - check entries)' && a.balance === '1886200.00'),
    'Negative Cash in Hand label must match exactly and not be called overdraft'
  );
  assert.ok(
    negAccounts.some((a) => a.name.includes('XXXX5678') && a.name.includes('negative balance / overdraft') && a.balance === '5687207.00'),
    'Negative HDFC XXXX5678 label must appear under Liabilities'
  );

  // Company-wide Cash Flow (excluding contra & netted reversal pairs)
  assert.equal(k.openingCashAndBank, '300000.00', 'Opening cash + bank must equal 3,00,000.00');
  assert.equal(k.totalMoneyIn, '1264570.00', 'Company-wide Money In must equal 12,64,570.00');
  assert.equal(k.totalMoneyOut, '8826477.00', 'Company-wide Money Out must equal 88,26,477.00');
  assert.equal(k.netCashFlow, '-7561907.00', 'Net Cash Flow must equal -75,61,907.00');
  assert.equal(k.totalCashAndBank, '-7261907.00', 'Closing cash + bank must equal -72,61,907.00');

  // Zero-activity inactive bank 1500 hidden from summary
  assert.equal(
    pack.bankPositions.some((b) => b.code === '1500'),
    false,
    'Inactive zero-movement bank 1500 must be hidden from summary'
  );

  // Profit marked Provisional
  assert.equal(pack.meta.profitIsProvisional, true, 'Profit must be marked provisional when stock is not valued');

  // Item 1: Ledger-based FIFO aging ties (1100 & 2001)
  assert.equal(pack.arAgingTotal, '485500.00', 'Customer aging total must equal 4,85,500.00');
  assert.equal(pack.apAgingTotal, '9610639.00', 'Vendor aging total must equal 96,10,639.00');
  assert.equal(pack.apAging.d90p, '15000.00', 'Vendor 90+ days aging must equal 15,000.00');
  assert.equal(pack.apAging.notDue, '9595639.00', 'Vendor Not Due aging must equal 95,95,639.00');

  // Item 2: P&L excludes GST (exact figures)
  assert.equal(pack.pnlSummary.salesExclGst, '1477500.00', 'Sales excl. GST must equal 14,77,500.00');
  assert.equal(pack.pnlSummary.freightRecovered, '201200.00', 'Freight recovered must equal 2,01,200.00');
  assert.equal(pack.pnlSummary.totalRevenue, '1678700.00', 'Total revenue must equal 16,78,700.00');
  assert.equal(pack.pnlSummary.netPurchases, '18164960.00', 'Net purchases must equal 1,81,64,960.00');
  assert.equal(pack.pnlSummary.purchaseCharges, '257156.00', 'Charges must equal 2,57,156.00');
  assert.equal(pack.pnlSummary.netProfitLoss, '-16743416.00', 'Net P&L must equal -1,67,43,416.00');

  // Item 3: Independent tie-out checks (no duplicate Trial Balance row, includes Aging & P&L)
  assert.equal(pack.checks.length, 10, 'Must have exactly 10 unique tie-out checks');
  assert.equal(pack.checks.filter((c) => c.name.includes('Trial Balance')).length, 1, 'No duplicate Trial Balance row');
  for (const ch of pack.checks) {
    assert.equal(ch.pass, true, `Tie-out check failed: ${ch.name} (expected ${ch.expected}, actual ${ch.actual})`);
  }

  // Verify PDF & Excel generate cleanly with zero blank PDF pages
  const pdfBuf = await generateAccountsPackPdf(pack);
  const xlsxBuf = await generateAccountsPackExcel(pack);
  assert.ok(pdfBuf.length > 5000, 'PDF buffer must be non-empty');
  assert.ok(Buffer.from(xlsxBuf).length > 5000, 'Excel buffer must be non-empty');
  const pageCount = (pdfBuf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  assert.equal(pageCount, 4, `Expected exactly 4 PDF pages, got ${pageCount}`);
});
