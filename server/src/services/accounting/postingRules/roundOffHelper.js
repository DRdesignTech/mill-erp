const { roundHalfUp, sumMoney, formatMoney, toDecimal } = require('../../../utils/money');
const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');

function addLineIfPositive(lines, { accountId, accountCode, partyId = null, side, amount, narration = null }) {
  const rounded = roundHalfUp(amount || 0);
  if (!rounded.gt(0)) return;
  const line = {
    ...(accountId ? { accountId } : { accountCode }),
    ...(partyId ? { partyId } : {}),
    debit: side === 'DEBIT' ? formatMoney(rounded) : '0.00',
    credit: side === 'CREDIT' ? formatMoney(rounded) : '0.00',
    ...(narration ? { narration } : {}),
  };
  lines.push(line);
}

/**
 * Balances rounded 2-decimal lines by posting any fractional paisa difference
 * to Round Off Gain (4200, CR) or Round Off Loss (6100, DR).
 */
function balanceWithRoundOff(lines, { gainCode = SYSTEM_ACCOUNT_CODES.ROUND_OFF_GAIN, lossCode = SYSTEM_ACCOUNT_CODES.ROUND_OFF_LOSS } = {}) {
  const totalDr = sumMoney(lines.map((l) => toDecimal(l.debit)));
  const totalCr = sumMoney(lines.map((l) => toDecimal(l.credit)));
  const diff = totalDr.minus(totalCr).toDecimalPlaces(2);

  if (diff.gt(0)) {
    lines.push({
      accountCode: gainCode,
      debit: '0.00',
      credit: formatMoney(diff),
      narration: 'Rounding difference (gain)',
    });
  } else if (diff.lt(0)) {
    lines.push({
      accountCode: lossCode,
      debit: formatMoney(diff.abs()),
      credit: '0.00',
      narration: 'Rounding difference (loss)',
    });
  }
  return lines;
}

module.exports = {
  addLineIfPositive,
  balanceWithRoundOff,
};
