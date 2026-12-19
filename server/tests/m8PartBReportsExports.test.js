const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const {
  formatIndianNumber,
  formatIndianCurrency,
  sanitizeSpreadsheetCell,
  csvEscapeCell,
  buildSafeFileName,
  validateDateRange,
} = require('../src/services/reports/formatters');
const { REPORT_DEFINITIONS, getReportDefinition } = require('../src/services/reports/reportRegistry');
const { generateCsvBuffer, generateXlsxBuffer, generatePdfBuffer } = require('../src/services/reports/exportService');
const { ROLE_WIDGETS } = require('../src/services/metrics/dashboardService');

test('M8 Indian number formatting and currency prefix', () => {
  assert.equal(formatIndianNumber('123456.50', 2), '1,23,456.50');
  assert.equal(formatIndianNumber('10000000', 2), '1,00,00,000.00');
  assert.equal(formatIndianCurrency('5000'), 'Rs. 5,000.00');
});

test('M8 formula injection guard prefixes hostile values with apostrophe', () => {
  assert.equal(sanitizeSpreadsheetCell('=HYPERLINK("http://evil")'), "'=HYPERLINK(\"http://evil\")");
  assert.equal(sanitizeSpreadsheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSpreadsheetCell('-cmd'), "'-cmd");
  assert.equal(sanitizeSpreadsheetCell('@SUM(A1:A5)'), "'@SUM(A1:A5)");
  assert.equal(sanitizeSpreadsheetCell('Normal Vendor'), 'Normal Vendor');
  assert.equal(sanitizeSpreadsheetCell(123.45), 123.45);
  assert.ok(csvEscapeCell('=1+1').startsWith("'=1+1"));
});

test('M8 safe filename generation strips disallowed characters', () => {
  const fn = buildSafeFileName('purchase/../../evil', '2026-04-01', '2026-12-19', 'xlsx');
  assert.match(fn, /^[a-zA-Z0-9.-]+\.xlsx$/);
  assert.doesNotMatch(fn, /\.\./);
});

test('M8 validateDateRange rejects inverted and oversized ranges', () => {
  assert.doesNotThrow(() => validateDateRange('2026-04-01', '2026-12-19', 800));
  assert.throws(() => validateDateRange('2026-12-19', '2026-04-01', 800), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validateDateRange('2020-01-01', '2026-12-19', 800), { code: 'REPORT_RANGE_TOO_LARGE' });
});

test('M8 report registry contains all 14 SOW reports including live production report', async () => {
  const sowKeys = [
    'purchase', 'sales', 'vendor-ledger', 'customer-ledger',
    'pickup', 'transportation', 'stock', 'production',
    'payment', 'receipt', 'expense', 'outstanding',
    'bank-reconciliation', 'profit-and-loss',
  ];
  const allKeys = new Set(REPORT_DEFINITIONS.map((r) => r.key));
  for (const k of sowKeys) {
    assert.ok(allKeys.has(k), `Missing SOW report key: ${k}`);
  }

  const prod = getReportDefinition('production');
  assert.ok(prod.columns.length >= 6);
  assert.equal(prod.requiredPermission, 'reports.production.view');
});

test('M8 CSV, XLSX, and PDF exports generate valid files with formula-injection protection', async () => {
  const mockReport = {
    title: 'Sample Purchase Report',
    columns: [
      { key: 'voucherNumber', label: 'Voucher #', type: 'text', align: 'left', exportWidth: 16 },
      { key: 'vendorName', label: 'Vendor', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'netPayable', label: 'Net Payable', type: 'money', align: 'right', exportWidth: 16 },
    ],
  };
  const mockRows = [
    { voucherNumber: 'PUR/26-27/0001', vendorName: '=HYPERLINK("http://x")', netPayable: '123456.50' },
    { voucherNumber: 'PUR/26-27/0002', vendorName: 'Balaji Grain', netPayable: '25000.00' },
  ];
  const mockTotals = { netPayable: '148456.50' };

  // CSV: UTF-8 BOM + escaped hostile text
  const csvBuf = await generateCsvBuffer({ report: mockReport, rows: mockRows });
  const csvText = csvBuf.toString('utf8');
  assert.ok(csvText.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  assert.ok(csvText.includes("'=HYPERLINK"), 'CSV must neutralize formula injection');

  // XLSX: valid workbook readable by ExcelJS with real number & neutralized string
  const xlsxBuf = await generateXlsxBuffer({
    report: mockReport,
    rows: mockRows,
    totals: mockTotals,
    filters: { from: '2026-04-01', to: '2026-12-19' },
    user: { name: 'Mill Owner' },
    companyProfile: { companyName: 'Julfkar Rice & Pulses Mill' },
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf);
  const ws = wb.worksheets[0];
  assert.ok(ws, 'XLSX must contain a worksheet');
  assert.equal(ws.getRow(7).getCell(2).value, '\'=HYPERLINK("http://x")');
  assert.equal(ws.getRow(7).getCell(3).value, 123456.5);

  // PDF: valid %PDF- buffer
  const pdfBuf = await generatePdfBuffer({
    report: mockReport,
    rows: mockRows,
    totals: mockTotals,
    filters: { from: '2026-04-01', to: '2026-12-19' },
    user: { name: 'Mill Owner' },
    companyProfile: { companyName: 'Julfkar Rice & Pulses Mill', gstin: '27AABCD1234E1Z5' },
  });
  assert.equal(pdfBuf.slice(0, 5).toString('utf8'), '%PDF-');
  assert.ok(pdfBuf.length > 500);
});

test('M8 dashboard widget matrix enforces role scoping', () => {
  assert.ok(ROLE_WIDGETS.OW.includes('unreconciledBankItems'));
  assert.ok(ROLE_WIDGETS.AC.includes('unreconciledBankItems'));
  assert.ok(!ROLE_WIDGETS.AC.includes('importsNeedingReview'));
  assert.ok(!ROLE_WIDGETS.PE.includes('customerOutstanding'));
  assert.ok(!ROLE_WIDGETS.SE.includes('vendorOutstanding'));
  assert.ok(!ROLE_WIDGETS.SM.includes('totalSales'));
});
