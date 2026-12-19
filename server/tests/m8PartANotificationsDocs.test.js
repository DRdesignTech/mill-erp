const test = require('node:test');
const assert = require('node:assert/strict');
const { renderTemplate, escapePlainText } = require('../src/services/notifications/templateEngine');
const { DEFAULT_NOTIFICATION_RULES } = require('../src/services/notifications/notificationRulesSeed');
const { renderVoucherPdfBuffer, formatMoneyINR } = require('../src/services/finance/voucherPdfService');
const { DEFAULT_ROLE_PERMISSIONS } = require('../src/configs/constants');

test('M8 templateEngine interpolates whitelisted keys and strips sensitive keys', () => {
  const rendered = renderTemplate(
    'Purchase {{voucherNumber}} for {{vendorName}} ({{amount}}) acct={{accountNumber}} bal={{bankBalance}} pwd={{password}}',
    {
      voucherNumber: 'PUR/26-27/0001',
      vendorName: '<b>Balaji Grain</b>',
      amount: '12500.00',
      accountNumber: '123456789012',
      bankBalance: '9999999.00',
      password: 'supersecretpassword',
    }
  );
  assert.match(rendered, /PUR\/26-27\/0001/);
  assert.match(rendered, /&lt;b&gt;Balaji Grain&lt;\/b&gt;/);
  assert.match(rendered, /12500\.00/);
  assert.doesNotMatch(rendered, /123456789012/);
  assert.doesNotMatch(rendered, /9999999/);
  assert.doesNotMatch(rendered, /supersecretpassword/);
});

test('M8 templateEngine truncates hostile long strings safely', () => {
  const longText = 'X'.repeat(500);
  const out = escapePlainText(longText, 100);
  assert.equal(out.length, 100);
  assert.ok(out.endsWith('...'));
});

test('M8 notification rules cover core SOW events with valid categories and severities', () => {
  const validCategories = new Set(['IMPORT', 'APPROVAL', 'PURCHASE', 'PICKUP', 'STOCK', 'PAYMENT', 'SALES', 'BANK', 'SYSTEM']);
  const validSeverities = new Set(['INFO', 'WARNING', 'CRITICAL']);
  assert.ok(DEFAULT_NOTIFICATION_RULES.length >= 25);

  const seen = new Set();
  for (const rule of DEFAULT_NOTIFICATION_RULES) {
    assert.ok(rule.eventType, 'eventType must be defined');
    assert.ok(!seen.has(rule.eventType), `Duplicate rule for ${rule.eventType}`);
    seen.add(rule.eventType);
    assert.ok(validCategories.has(rule.category), `Invalid category ${rule.category}`);
    assert.ok(validSeverities.has(rule.severity), `Invalid severity ${rule.severity}`);
    assert.ok(rule.titleTemplate.length > 0);
    assert.ok(rule.bodyTemplate.length > 0);
  }
});

test('M8 voucherPdfService formats Indian rupees safely with Rs. prefix', () => {
  assert.equal(formatMoneyINR('123456.50'), 'Rs. 1,23,456.50');
  assert.equal(formatMoneyINR('10000000.00'), 'Rs. 1,00,00,000.00');
  assert.equal(formatMoneyINR('0'), 'Rs. 0.00');
});

test('M8 voucherPdfService generates valid PDF buffer for approved, draft, and cancelled vouchers', async () => {
  const sample = {
    title: 'RECEIPT VOUCHER',
    voucherNumber: 'RCT/26-27/0001',
    voucherDate: '2026-12-19',
    partyLabel: 'Received From',
    partyName: 'Deccan Traders',
    amount: '125400.00',
    paymentMode: 'NEFT',
    bankLabel: 'HDFC Current (..4321)',
    utr: 'HDFCR5202612190001',
    allocations: [{ label: 'Invoice INV/26-27/0005', amount: '125400.00' }],
    balanceAfter: '0.00',
    remarks: 'Full payment',
    attachmentCount: 2,
    companyProfile: {
      companyName: 'Julfkar Rice & Pulses Mill',
      legalName: 'Julfkar Agro Milling Industries Pvt. Ltd.',
      gstin: '27AABCD1234E1Z5',
      address: 'Gondia, Maharashtra',
      signatureName: 'Authorised Signatory',
    },
  };

  const approvedBuf = await renderVoucherPdfBuffer(sample);
  assert.equal(approvedBuf.slice(0, 5).toString('utf8'), '%PDF-');
  assert.ok(approvedBuf.length > 500);

  const draftBuf = await renderVoucherPdfBuffer({ ...sample, watermarkText: 'DRAFT' });
  assert.equal(draftBuf.slice(0, 5).toString('utf8'), '%PDF-');

  const cancelledBuf = await renderVoucherPdfBuffer({ ...sample, watermarkText: 'CANCELLED' });
  assert.equal(cancelledBuf.slice(0, 5).toString('utf8'), '%PDF-');
});

test('M8 Part A permission matrix assigns new keys cleanly by role', () => {
  assert.ok(DEFAULT_ROLE_PERMISSIONS.OW.includes('notifications.rules.manage'));
  assert.ok(DEFAULT_ROLE_PERMISSIONS.OW.includes('documents.summary.view'));
  assert.ok(DEFAULT_ROLE_PERMISSIONS.AC.includes('approvals.policy.view'));
  assert.ok(!DEFAULT_ROLE_PERMISSIONS.PM.includes('notifications.rules.manage'));
  assert.ok(!DEFAULT_ROLE_PERMISSIONS.SE.includes('approvals.policy.view'));
  assert.ok(!DEFAULT_ROLE_PERMISSIONS.SE.includes('bank.statements.view'));
  for (const role of ['OW', 'AC', 'PM', 'PE', 'SM', 'SE']) {
    assert.ok(DEFAULT_ROLE_PERMISSIONS[role].includes('notifications.view'));
    assert.ok(DEFAULT_ROLE_PERMISSIONS[role].includes('documents.view'));
  }
});
