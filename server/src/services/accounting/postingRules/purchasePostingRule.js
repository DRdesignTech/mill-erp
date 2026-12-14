const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Approved Purchase Posting Rule (pure function, no DB access):
 * Inputs: {
 *   vendorId,           // required UUID
 *   goodsAmount,        // decimal string/value
 *   transportCharges?,  // separate bill charge -> 5100
 *   loadingCharges?,    // separate bill charge -> 5110
 *   labourCharges?,     // separate bill charge -> 5120
 *   commissionCharges?, // separate bill charge -> 5130
 *   otherCharges?,      // separate bill charge -> 6006
 *   cgstAmount?,        // GST Input CGST -> 1301
 *   sgstAmount?,        // GST Input SGST -> 1302
 *   igstAmount?,        // GST Input IGST -> 1303
 *   netPayable?         // optional bill total; if omitted, derived from sum
 * }
 */
function buildPurchasePostingLines(purchase) {
  const lines = [];

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.PURCHASE, side: 'DEBIT', amount: purchase.goodsAmount, narration: 'Paddy / Grain purchase' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.TRANSPORTATION, side: 'DEBIT', amount: purchase.transportCharges, narration: 'Purchase transportation' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.LOADING_UNLOADING, side: 'DEBIT', amount: purchase.loadingCharges, narration: 'Loading & unloading' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.LABOUR, side: 'DEBIT', amount: purchase.labourCharges, narration: 'Labour charges' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.COMMISSION, side: 'DEBIT', amount: purchase.commissionCharges, narration: 'Arhatiya / commission' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.OTHER_EXPENSES, side: 'DEBIT', amount: purchase.otherCharges, narration: 'Other purchase charges' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_CGST, side: 'DEBIT', amount: purchase.cgstAmount, narration: 'CGST Input Credit' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_SGST, side: 'DEBIT', amount: purchase.sgstAmount, narration: 'SGST Input Credit' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST, side: 'DEBIT', amount: purchase.igstAmount, narration: 'IGST Input Credit' });

  const computedNet = toDecimal(purchase.goodsAmount || 0)
    .plus(purchase.transportCharges || 0)
    .plus(purchase.loadingCharges || 0)
    .plus(purchase.labourCharges || 0)
    .plus(purchase.commissionCharges || 0)
    .plus(purchase.otherCharges || 0)
    .plus(purchase.cgstAmount || 0)
    .plus(purchase.sgstAmount || 0)
    .plus(purchase.igstAmount || 0);

  const payable = purchase.netPayable !== undefined && purchase.netPayable !== null
    ? roundHalfUp(purchase.netPayable)
    : roundHalfUp(computedNet);

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS,
    partyId: purchase.vendorId,
    side: 'CREDIT',
    amount: payable,
    narration: 'Net payable to vendor',
  });

  return balanceWithRoundOff(lines);
}

module.exports = { buildPurchasePostingLines };
