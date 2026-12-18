const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Payment Voucher Posting Rule (pure function, no DB access):
 * M6 On-Account Decision: full payment debits the party's control account (2001 Sundry Creditors
 * for vendor payments; 1100 Sundry Debtors for customer refunds) rather than splitting advances to 1150.
 *
 * Inputs: {
 *   payeeType?,             // 'VENDOR' (default) | 'CUSTOMER'
 *   payeeId?,
 *   vendorId?,
 *   customerId?,
 *   bankOrCashAccountId?,
 *   bankOrCashAccountCode?, // default 1001 Cash
 *   amountPaid,
 * }
 */
function buildVendorPaymentPostingLines(payment) {
  const lines = [];
  const total = roundHalfUp(payment.amountPaid || 0);
  const isCustomerRefund = String(payment.payeeType || '').toUpperCase() === 'CUSTOMER';
  const partyId = payment.payeeId || (isCustomerRefund ? payment.customerId : payment.vendorId);

  addLineIfPositive(lines, {
    accountCode: isCustomerRefund ? SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS : SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS,
    partyId,
    side: 'DEBIT',
    amount: total,
    narration: isCustomerRefund ? 'Excess credit refund to customer' : 'Vendor payment on account',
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
