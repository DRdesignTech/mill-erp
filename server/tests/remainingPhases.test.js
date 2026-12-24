const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getCaReviewChecklist,
  getMillIntelligence,
  generateTallyXmlExport,
  answerAccountingQuestion,
} = require('../src/services/accounting/millIntelligenceService');
const { prisma } = require('../src/lib/prisma');

test.after(async () => {
  await prisma.$disconnect();
});

test('Phase 2B-2 CA review flags INV/0001, 0002, 0007, duplicate purchases, and OB Equity', async () => {
  const ca = await getCaReviewChecklist({ asOn: '2026-12-24' });
  const invNums = ca.flaggedInvoices.map((i) => i.invoiceNumber);
  assert.ok(invNums.includes('INV/26-27/0001'), 'INV/26-27/0001 must be flagged for CA review');
  assert.ok(invNums.includes('INV/26-27/0002'), 'INV/26-27/0002 must be flagged for CA review');
  assert.ok(invNums.includes('INV/26-27/0007'), 'INV/26-27/0007 must be flagged for CA review');
  assert.ok(ca.duplicatePurchaseGroups.length >= 1, 'Duplicate purchase groups must be detected');
  assert.equal(ca.openingBalanceEquityToReclassify, '235000.00');
});

test('Phase 3 & 5 Mill Intelligence computes landed costs, margins, rate trends, and 30d cash forecast', async () => {
  const intel = await getMillIntelligence({ asOn: '2026-12-24' });
  assert.ok(intel.landedCosts.length >= 7);
  assert.ok(intel.rateTrends.length >= 7);
  assert.ok(intel.marginByItem.length >= 1);
  assert.ok(intel.marginByCustomer.length >= 1);
  assert.equal(intel.cashForecast30d.currentNetCashAndBank, '-7261907.00');
});

test('Phase 4 Tally XML export produces valid Tally Prime ENVELOPE XML', async () => {
  const xml = await generateTallyXmlExport({ from: '2026-04-01', to: '2026-12-24' });
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<ENVELOPE>'));
  assert.ok(xml.includes('<VOUCHER'));
  assert.ok(xml.includes('</ENVELOPE>'));
});

test('Phase 6 read-only Ask assistant answers questions with vouchers and never posts', async () => {
  const r1 = await answerAccountingQuestion('whom should I pay this week?', { asOn: '2026-12-24' });
  assert.equal(r1.readOnly, true);
  assert.ok(Array.isArray(r1.vouchers));

  const r2 = await answerAccountingQuestion('show CA review and GST flags', { asOn: '2026-12-24' });
  assert.equal(r2.readOnly, true);
  assert.ok(r2.vouchers.flaggedInvoices.length >= 3);
});
