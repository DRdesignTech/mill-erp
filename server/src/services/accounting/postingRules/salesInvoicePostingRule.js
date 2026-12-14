const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Sales Invoice Posting Rule (pure function, no DB access):
 * Inputs: {
 *   customerId,
 *   taxableSalesAmount,
 *   freightAndLoadingCharges?,
 *   cgstAmount?,
 *   sgstAmount?,
 *   igstAmount?,
 *   grandTotal?
 * }
 */
function buildSalesInvoicePostingLines(invoice) {
  const lines = [];

  const computed = toDecimal(invoice.taxableSalesAmount || 0)
    .plus(invoice.freightAndLoadingCharges || 0)
    .plus(invoice.cgstAmount || 0)
    .plus(invoice.sgstAmount || 0)
    .plus(invoice.igstAmount || 0);

  const debitAmt = invoice.grandTotal !== undefined && invoice.grandTotal !== null
    ? roundHalfUp(invoice.grandTotal)
    : roundHalfUp(computed);

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS,
    partyId: invoice.customerId,
    side: 'DEBIT',
    amount: debitAmt,
    narration: 'Receivable from customer',
  });

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.SALES, side: 'CREDIT', amount: invoice.taxableSalesAmount, narration: 'Sales revenue' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.OTHER_INCOME, side: 'CREDIT', amount: invoice.freightAndLoadingCharges, narration: 'Freight & loading recovered' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_CGST, side: 'CREDIT', amount: invoice.cgstAmount, narration: 'CGST Output' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_SGST, side: 'CREDIT', amount: invoice.sgstAmount, narration: 'SGST Output' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_IGST, side: 'CREDIT', amount: invoice.igstAmount, narration: 'IGST Output' });

  return balanceWithRoundOff(lines);
}

module.exports = { buildSalesInvoicePostingLines };
