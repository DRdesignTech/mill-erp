const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Customer Receipt Posting Rule (pure function, no DB access):
 * Inputs: {
 *   customerId,
 *   bankOrCashAccountId?,
 *   bankOrCashAccountCode?, // default 1001 Cash
 *   amountReceived,
 *   allocatedAmount?        // defaults to amountReceived; remainder credited to Advances from Customers (2050)
 * }
 */
function buildCustomerReceiptPostingLines(receipt) {
  const lines = [];
  const total = roundHalfUp(receipt.amountReceived || 0);
  const allocated = receipt.allocatedAmount !== undefined && receipt.allocatedAmount !== null
    ? roundHalfUp(receipt.allocatedAmount)
    : total;
  const advance = total.minus(allocated).toDecimalPlaces(2);

  addLineIfPositive(lines, {
    accountId: receipt.bankOrCashAccountId,
    accountCode: receipt.bankOrCashAccountId ? undefined : (receipt.bankOrCashAccountCode || SYSTEM_ACCOUNT_CODES.CASH_IN_HAND),
    side: 'DEBIT',
    amount: total,
    narration: 'Receipt from customer',
  });

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS,
    partyId: receipt.customerId,
    side: 'CREDIT',
    amount: allocated,
    narration: 'Against customer invoices',
  });

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.ADVANCES_FROM_CUSTOMERS,
    side: 'CREDIT',
    amount: advance,
    narration: 'Unallocated customer advance',
  });

  return balanceWithRoundOff(lines);
}

module.exports = { buildCustomerReceiptPostingLines };
