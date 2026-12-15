const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Purchase Return Posting Rule (pure function, no DB access):
 * Inputs: { vendorId, goodsAmount, cgstAmount?, sgstAmount?, igstAmount?, netReturnAmount? }
 */
function buildPurchaseReturnPostingLines(purchaseReturn) {
  const lines = [];

  const computed = toDecimal(purchaseReturn.goodsAmount || 0)
    .plus(purchaseReturn.cgstAmount || 0)
    .plus(purchaseReturn.sgstAmount || 0)
    .plus(purchaseReturn.igstAmount || 0);

  const debitAmt = purchaseReturn.netReturnAmount !== undefined && purchaseReturn.netReturnAmount !== null
    ? roundHalfUp(purchaseReturn.netReturnAmount)
    : roundHalfUp(computed);

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS,
    partyId: purchaseReturn.vendorId,
    side: 'DEBIT',
    amount: debitAmt,
    narration: 'Vendor debit on purchase return',
  });

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.PURCHASE_RETURNS, side: 'CREDIT', amount: purchaseReturn.goodsAmount, narration: 'Purchase returns' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_CGST, side: 'CREDIT', amount: purchaseReturn.cgstAmount, narration: 'CGST Input reversed' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_SGST, side: 'CREDIT', amount: purchaseReturn.sgstAmount, narration: 'SGST Input reversed' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST, side: 'CREDIT', amount: purchaseReturn.igstAmount, narration: 'IGST Input reversed' });

  return balanceWithRoundOff(lines);
}

module.exports = { buildPurchaseReturnPostingLines };
