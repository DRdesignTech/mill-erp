const test = require('node:test');
const assert = require('node:assert/strict');
const { Decimal } = require('../src/utils/money');
const { SYSTEM_ACCOUNT_CODES } = require('../src/utils/defaultChartOfAccounts');
const { buildPurchasePostingLines } = require('../src/services/accounting/postingRules/purchasePostingRule');
const { buildPurchaseReturnPostingLines } = require('../src/services/accounting/postingRules/purchaseReturnPostingRule');
const { buildSalesInvoicePostingLines } = require('../src/services/accounting/postingRules/salesInvoicePostingRule');
const { buildSalesReturnPostingLines } = require('../src/services/accounting/postingRules/salesReturnPostingRule');
const { buildCustomerReceiptPostingLines } = require('../src/services/accounting/postingRules/customerReceiptPostingRule');
const { buildVendorPaymentPostingLines } = require('../src/services/accounting/postingRules/vendorPaymentPostingRule');
const { buildExpensePostingLines } = require('../src/services/accounting/postingRules/expensePostingRule');
const {
  buildCreditNotePostingLines,
  buildSalesDebitNotePostingLines,
  buildDebitNotePostingLines,
  buildPurchaseCreditNotePostingLines,
  buildAdjustmentNotePostingLines,
} = require('../src/services/accounting/postingRules/creditDebitNotePostingRule');

function assertBalancedLines(lines, label) {
  assert.ok(lines.length >= 2, `${label}: expected >= 2 lines`);
  let totalDr = new Decimal(0);
  let totalCr = new Decimal(0);
  for (const l of lines) {
    const dr = new Decimal(l.debit);
    const cr = new Decimal(l.credit);
    assert.ok(dr.gte(0) && cr.gte(0));
    assert.ok((dr.isZero() && cr.gt(0)) || (cr.isZero() && dr.gt(0)), `${label}: one side only`);
    totalDr = totalDr.plus(dr);
    totalCr = totalCr.plus(cr);
  }
  assert.equal(totalDr.toFixed(2), totalCr.toFixed(2), `${label}: Debit must equal Credit`);
}

test('Purchase and Purchase Return rules balance with separate expenses, GST, and fractional round-off', () => {
  // Fractional bill rounded to nearest rupee netPayable
  const purLines = buildPurchasePostingLines({
    vendorId: 'vnd-1',
    goodsAmount: '10000.334',      // -> 10000.33
    transportCharges: '500.334',   // -> 500.33
    loadingCharges: '200.125',     // -> 200.13 (half-up)
    labourCharges: '150.00',
    commissionCharges: '100.00',
    otherCharges: '50.00',
    cgstAmount: '250.004',         // -> 250.00
    sgstAmount: '250.004',         // -> 250.00
    netPayable: '11501.00',        // -> 11501.00 (Dr 11500.79 vs Cr 11501.00 -> 0.21 Round Off Loss)
  });
  assertBalancedLines(purLines, 'Purchase');
  const lossLine = purLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.ROUND_OFF_LOSS);
  assert.ok(lossLine);
  assert.equal(lossLine.debit, '0.21');
  assert.equal(purLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.TRANSPORTATION).debit, '500.33');
  assert.equal(purLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.LOADING_UNLOADING).debit, '200.13');
  assert.equal(purLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS).partyId, 'vnd-1');

  const retLines = buildPurchaseReturnPostingLines({
    vendorId: 'vnd-1',
    goodsAmount: '2000.125', // -> 2000.13
    igstAmount: '100.006',   // -> 100.01
    netReturnAmount: '2100.00', // Dr 2100.00 vs Cr 2100.14 -> 0.14 Round Off Loss
  });
  assertBalancedLines(retLines, 'PurchaseReturn');
  assert.equal(retLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.ROUND_OFF_LOSS).debit, '0.14');
});

test('Sales Invoice and Sales Return rules balance with freight recovery, GST Output, and round-off gain', () => {
  const invLines = buildSalesInvoicePostingLines({
    customerId: 'cust-1',
    taxableSalesAmount: '50000.004', // -> 50000.00
    freightAndLoadingCharges: '1200.004',
    cgstAmount: '1250.002',
    sgstAmount: '1250.002',
    grandTotal: '53700.00', // Cr total 53700.00 (exact)
  });
  assertBalancedLines(invLines, 'SalesInvoice');
  assert.equal(invLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS).partyId, 'cust-1');
  assert.equal(invLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.OTHER_INCOME).credit, '1200.00');

  // Round-off gain when grandTotal is 53700.40 while revenue+tax = 53700.35
  const invRoundLines = buildSalesInvoicePostingLines({
    customerId: 'cust-1',
    taxableSalesAmount: '50000.35',
    cgstAmount: '1850.00',
    sgstAmount: '1850.00',
    grandTotal: '53700.40',
  });
  assertBalancedLines(invRoundLines, 'SalesInvoiceRoundGain');
  assert.equal(invRoundLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.ROUND_OFF_GAIN).credit, '0.05');

  const srLines = buildSalesReturnPostingLines({
    customerId: 'cust-1',
    taxableAmount: '1000.00',
    igstAmount: '50.00',
  });
  assertBalancedLines(srLines, 'SalesReturn');
  assert.equal(srLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SALES_RETURNS).debit, '1000.00');
});

test('Receipts, Payments (M6 on-account), Expenses (paid/unpaid), and all 4 Credit/Debit Note types balance', () => {
  const rctLines = buildCustomerReceiptPostingLines({
    customerId: 'cust-1',
    bankOrCashAccountId: 'bank-ledger-1',
    amountReceived: '25000.00',
  });
  assertBalancedLines(rctLines, 'CustomerReceipt');
  assert.equal(rctLines.length, 2);
  assert.equal(rctLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS).credit, '25000.00');
  assert.equal(rctLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS).partyId, 'cust-1');

  const payLines = buildVendorPaymentPostingLines({
    payeeType: 'VENDOR',
    vendorId: 'vnd-1',
    bankOrCashAccountCode: SYSTEM_ACCOUNT_CODES.CASH_IN_HAND,
    amountPaid: '15000.00',
  });
  assertBalancedLines(payLines, 'VendorPayment');
  assert.equal(payLines.length, 2);
  assert.equal(payLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS).debit, '15000.00');
  assert.equal(payLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS).partyId, 'vnd-1');

  const refundLines = buildVendorPaymentPostingLines({
    payeeType: 'CUSTOMER',
    payeeId: 'cust-1',
    bankOrCashAccountCode: SYSTEM_ACCOUNT_CODES.CASH_IN_HAND,
    amountPaid: '2500.00',
  });
  assertBalancedLines(refundLines, 'CustomerRefund');
  assert.equal(refundLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS).debit, '2500.00');
  assert.equal(refundLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS).partyId, 'cust-1');

  const expUnpaid = buildExpensePostingLines({
    expenseAccountCode: SYSTEM_ACCOUNT_CODES.ELECTRICITY,
    amount: '4200.504',
    isPaid: false,
  });
  assertBalancedLines(expUnpaid, 'ExpenseUnpaid');
  assert.equal(expUnpaid.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.OTHER_PAYABLES).credit, '4200.50');

  const cnLines = buildCreditNotePostingLines({ customerId: 'cust-1', taxableAmount: '500.00', cgstAmount: '12.50', sgstAmount: '12.50' });
  assertBalancedLines(cnLines, 'SalesCreditNote');

  const sdnLines = buildSalesDebitNotePostingLines({ customerId: 'cust-1', taxableAmount: '400.00', igstAmount: '20.00' });
  assertBalancedLines(sdnLines, 'SalesDebitNote');
  assert.equal(sdnLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS).debit, '420.00');

  const dnLines = buildDebitNotePostingLines({ vendorId: 'vnd-1', goodsAmount: '300.00', igstAmount: '15.00' });
  assertBalancedLines(dnLines, 'PurchaseDebitNote');

  const pcnLines = buildPurchaseCreditNotePostingLines({ vendorId: 'vnd-1', goodsAmount: '600.00', cgstAmount: '15.00', sgstAmount: '15.00' });
  assertBalancedLines(pcnLines, 'PurchaseCreditNote');
  assert.equal(pcnLines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS).credit, '630.00');

  const viaDispatch = buildAdjustmentNotePostingLines({ noteType: 'PURCHASE_DEBIT', partyId: 'vnd-1', taxableAmount: '100.00', igstAmount: '5.00' });
  assertBalancedLines(viaDispatch, 'AdjustmentDispatch');
});

test('Purchase rule supports M3 structured ADD and DEDUCT charges with custom account codes', () => {
  const lines = buildPurchasePostingLines({
    vendorId: 'vnd-1',
    goodsAmount: '10000.00',
    charges: [
      { chargeType: 'LOADING', direction: 'ADD', amount: '200.00', accountCode: '5110' },
      { chargeType: 'COMMISSION', direction: 'DEDUCT', amount: '150.25', accountCode: '5130' },
    ],
    cgstAmount: '250.00',
    sgstAmount: '250.00',
    netPayable: '10550.00', // 10000 + 200 - 150.25 + 500 = 10549.75 -> 10550.00 (0.25 Round Off Loss Dr)
  });
  assertBalancedLines(lines, 'PurchaseStructuredAddDeduct');
  assert.equal(lines.find((l) => l.accountCode === '5110').debit, '200.00');
  assert.equal(lines.find((l) => l.accountCode === '5130').credit, '150.25');
  assert.equal(lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS).credit, '10550.00');
  assert.equal(lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.ROUND_OFF_LOSS).debit, '0.25');
});
