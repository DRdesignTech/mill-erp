const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Vendor Payment Posting Rule (pure function, no DB access):
 * Inputs: {
 *   vendorId,
 *   bankOrCashAccountId?,
 *   bankOrCashAccountCode?, // default 1001 Cash
 *   amountPaid,
 *   allocatedAmount?        // defaults to amountPaid; remainder debited to Advances to Vendors (1150)
 * }
 */
function buildVendorPaymentPostingLines(payment) {
  const lines = [];
  const total = roundHalfUp(payment.amountPaid || 0);
  const allocated = payment.allocatedAmount !== undefined && payment.allocatedAmount !== null
    ? roundHalfUp(payment.allocatedAmount)
    : total;
  const advance = total.minus(allocated).toDecimalPlaces(2);

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS,
    partyId: payment.vendorId,
    side: 'DEBIT',
    amount: allocated,
    narration: 'Against vendor bills',
  });

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.ADVANCES_TO_VENDORS,
    side: 'DEBIT',
    amount: advance,
    narration: 'Advance paid to vendor',
  });

  addLineIfPositive(lines, {
    accountId: payment.bankOrCashAccountId,
    accountCode: payment.bankOrCashAccountId ? undefined : (payment.bankOrCashAccountCode || SYSTEM_ACCOUNT_CODES.CASH_IN_HAND),
    side: 'CREDIT',
    amount: total,
    narration: 'Payment disbursed',
  });

  return balanceWithRoundOff(lines);
}

module.exports = { buildVendorPaymentPostingLines };
