const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');

const DEFAULT_CHARGE_ACCOUNT_MAP = {
  TRANSPORTATION: SYSTEM_ACCOUNT_CODES.TRANSPORTATION,
  LOADING: SYSTEM_ACCOUNT_CODES.LOADING_UNLOADING,
  LABOUR: SYSTEM_ACCOUNT_CODES.LABOUR,
  COMMISSION: SYSTEM_ACCOUNT_CODES.COMMISSION,
  OTHER: SYSTEM_ACCOUNT_CODES.OTHER_EXPENSES,
};

const DEFAULT_CHARGE_NARRATION = {
  TRANSPORTATION: 'Purchase transportation',
  LOADING: 'Loading & unloading',
  LABOUR: 'Labour charges',
  COMMISSION: 'Arhatiya / commission',
  OTHER: 'Other purchase charges',
};

/**
 * Approved Purchase Posting Rule (pure function, no DB access):
 * Supports both legacy summary fields (`transportCharges`, etc.) and M3 structured
 * `charges` array (`{ chargeType, direction: 'ADD' | 'DEDUCT', amount, accountCode? }`).
 */
function buildPurchasePostingLines(purchase) {
  const lines = [];

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.PURCHASE,
    side: 'DEBIT',
    amount: purchase.goodsAmount,
    narration: 'Paddy / Grain purchase',
  });

  let chargesAddTotal = toDecimal(0);
  let chargesDeductTotal = toDecimal(0);

  if (Array.isArray(purchase.charges) && purchase.charges.length > 0) {
    for (const chg of purchase.charges) {
      const chargeType = String(chg.chargeType || 'OTHER').toUpperCase();
      const direction = String(chg.direction || 'ADD').toUpperCase();
      const side = direction === 'DEDUCT' ? 'CREDIT' : 'DEBIT';
      const accountCode = chg.accountCode || DEFAULT_CHARGE_ACCOUNT_MAP[chargeType] || SYSTEM_ACCOUNT_CODES.OTHER_EXPENSES;
      const amt = roundHalfUp(chg.amount || 0);
      if (!amt.gt(0)) continue;

      if (direction === 'DEDUCT') {
        chargesDeductTotal = chargesDeductTotal.plus(amt);
      } else {
        chargesAddTotal = chargesAddTotal.plus(amt);
      }

      addLineIfPositive(lines, {
        accountCode,
        side,
        amount: amt,
        narration: chg.narration || `${DEFAULT_CHARGE_NARRATION[chargeType] || chargeType} (${direction})`,
      });
    }
  } else {
    const legacyFields = [
      ['TRANSPORTATION', purchase.transportCharges],
      ['LOADING', purchase.loadingCharges],
      ['LABOUR', purchase.labourCharges],
      ['COMMISSION', purchase.commissionCharges],
      ['OTHER', purchase.otherCharges],
    ];
    for (const [type, val] of legacyFields) {
      const amt = roundHalfUp(val || 0);
      if (amt.gt(0)) {
        chargesAddTotal = chargesAddTotal.plus(amt);
        addLineIfPositive(lines, {
          accountCode: DEFAULT_CHARGE_ACCOUNT_MAP[type],
          side: 'DEBIT',
          amount: amt,
          narration: DEFAULT_CHARGE_NARRATION[type],
        });
      }
    }
  }

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_CGST, side: 'DEBIT', amount: purchase.cgstAmount, narration: 'CGST Input Credit' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_SGST, side: 'DEBIT', amount: purchase.sgstAmount, narration: 'SGST Input Credit' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST, side: 'DEBIT', amount: purchase.igstAmount, narration: 'IGST Input Credit' });

  const computedNet = toDecimal(purchase.goodsAmount || 0)
    .plus(chargesAddTotal)
    .minus(chargesDeductTotal)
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

module.exports = { buildPurchasePostingLines, DEFAULT_CHARGE_ACCOUNT_MAP };
