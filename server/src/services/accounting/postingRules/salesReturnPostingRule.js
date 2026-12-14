const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Sales Return Posting Rule (pure function, no DB access):
 * Inputs: { customerId, taxableAmount, freightAndLoadingCharges?, cgstAmount?, sgstAmount?, igstAmount?, netReturnTotal? }
 */
function buildSalesReturnPostingLines(salesReturn) {
  const lines = [];

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.SALES_RETURNS, side: 'DEBIT', amount: salesReturn.taxableAmount, narration: 'Sales returns' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.OTHER_INCOME, side: 'DEBIT', amount: salesReturn.freightAndLoadingCharges, narration: 'Freight & loading reversed' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_CGST, side: 'DEBIT', amount: salesReturn.cgstAmount, narration: 'CGST Output reversed' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_SGST, side: 'DEBIT', amount: salesReturn.sgstAmount, narration: 'SGST Output reversed' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_IGST, side: 'DEBIT', amount: salesReturn.igstAmount, narration: 'IGST Output reversed' });

  const computed = toDecimal(salesReturn.taxableAmount || 0)
    .plus(salesReturn.freightAndLoadingCharges || 0)
    .plus(salesReturn.cgstAmount || 0)
    .plus(salesReturn.sgstAmount || 0)
    .plus(salesReturn.igstAmount || 0);

  const creditAmt = salesReturn.netReturnTotal !== undefined && salesReturn.netReturnTotal !== null
    ? roundHalfUp(salesReturn.netReturnTotal)
    : roundHalfUp(computed);

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS,
    partyId: salesReturn.customerId,
    side: 'CREDIT',
    amount: creditAmt,
    narration: 'Customer credit on sales return',
  });

  return balanceWithRoundOff(lines);
}

module.exports = { buildSalesReturnPostingLines };
