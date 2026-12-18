const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Customer Receipt Posting Rule (pure function, no DB access):
 * M6 On-Account Decision: full receipt amount credits Sundry Debtors (1100) with partyId,
 * rather than splitting unallocated remainders to 2050.
 *
 * Inputs: {
 *   customerId,
 *   bankOrCashAccountId?,
 *   bankOrCashAccountCode?, // default 1001 Cash
 *   amountReceived,
 * }
 */
function buildCustomerReceiptPostingLines(receipt) {
  const lines = [];
  const total = roundHalfUp(receipt.amountReceived || 0);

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
    amount: total,
    narration: 'Customer receipt on account',
  });

  return balanceWithRoundOff(lines);
}

module.exports = { buildCustomerReceiptPostingLines };
