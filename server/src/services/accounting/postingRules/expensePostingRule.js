const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

/**
 * Expense Posting Rule (pure function, no DB access):
 * Inputs: {
 *   expenseAccountId?,
 *   expenseAccountCode?, // default 6006 Other Expenses
 *   amount,
 *   cgstAmount?,
 *   sgstAmount?,
 *   igstAmount?,
 *   isPaid?,             // true -> bank/cash; false -> 2200 Other Payables
 *   bankOrCashAccountId?,
 *   bankOrCashAccountCode?,
 *   totalPayable?
 * }
 */
function buildExpensePostingLines(expense) {
  const lines = [];

  addLineIfPositive(lines, {
    accountId: expense.expenseAccountId,
    accountCode: expense.expenseAccountId ? undefined : (expense.expenseAccountCode || SYSTEM_ACCOUNT_CODES.OTHER_EXPENSES),
    side: 'DEBIT',
    amount: expense.amount,
    narration: expense.narration || 'Operating expense',
  });

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_CGST, side: 'DEBIT', amount: expense.cgstAmount, narration: 'CGST Input Credit' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_SGST, side: 'DEBIT', amount: expense.sgstAmount, narration: 'SGST Input Credit' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST, side: 'DEBIT', amount: expense.igstAmount, narration: 'IGST Input Credit' });

  const computed = toDecimal(expense.amount || 0)
    .plus(expense.cgstAmount || 0)
    .plus(expense.sgstAmount || 0)
    .plus(expense.igstAmount || 0);

  const creditAmt = expense.totalPayable !== undefined && expense.totalPayable !== null
    ? roundHalfUp(expense.totalPayable)
    : roundHalfUp(computed);

  const isPaid = expense.isPaid !== false;
  addLineIfPositive(lines, {
    accountId: isPaid ? expense.bankOrCashAccountId : undefined,
    accountCode: isPaid
      ? (expense.bankOrCashAccountId ? undefined : (expense.bankOrCashAccountCode || SYSTEM_ACCOUNT_CODES.CASH_IN_HAND))
      : SYSTEM_ACCOUNT_CODES.OTHER_PAYABLES,
    side: 'CREDIT',
    amount: creditAmt,
    narration: isPaid ? 'Expense paid' : 'Expense payable',
  });

  return balanceWithRoundOff(lines);
}

module.exports = { buildExpensePostingLines };
