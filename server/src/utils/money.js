const Decimal = require('decimal.js');

Decimal.set({ precision: 24, rounding: Decimal.ROUND_HALF_UP });

function toDecimal(value) {
  if (value === null || value === undefined || value === '') return new Decimal(0);
  if (Decimal.isDecimal(value)) return value;
  return new Decimal(String(value).trim());
}

function formatMoney(value) {
  return toDecimal(value).toDecimalPlaces(2).toFixed(2);
}

function parseMoneyStrict(value, { allowZero = false, maxPlaces = 2 } = {}) {
  if (value === null || value === undefined || value === '') {
    if (allowZero) return new Decimal(0);
    return null;
  }
  const str = typeof value === 'string' ? value.trim() : String(value);
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return null;
  }
  const d = new Decimal(str);
  if (!d.isFinite() || d.isNegative()) return null;
  if (!allowZero && d.isZero()) return null;
  if (d.decimalPlaces() > maxPlaces) return null;
  return d.toDecimalPlaces(2);
}

function addMoney(a, b) {
  return toDecimal(a).plus(toDecimal(b)).toDecimalPlaces(2);
}

function subMoney(a, b) {
  return toDecimal(a).minus(toDecimal(b)).toDecimalPlaces(2);
}

function multiplyMoney(qty, rate) {
  return toDecimal(qty).times(toDecimal(rate)).toDecimalPlaces(2);
}

function roundHalfUp(value) {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

function sumMoney(values) {
  let total = new Decimal(0);
  for (const v of values) {
    total = total.plus(toDecimal(v));
  }
  return total.toDecimalPlaces(2);
}

function compareMoney(a, b) {
  return toDecimal(a).comparedTo(toDecimal(b));
}

function isZeroMoney(value) {
  return toDecimal(value).isZero();
}

/**
 * Formats a signed Dr-positive Decimal (where > 0 is DR, < 0 is CR)
 * into { amount, side, signed }.
 */
function formatSignedBalance(signedDrDecimal, zeroDefaultSide = 'DR') {
  const val = toDecimal(signedDrDecimal).toDecimalPlaces(2);
  if (val.isZero()) {
    return {
      amount: '0.00',
      side: zeroDefaultSide,
      signed: '0.00',
    };
  }
  if (val.gt(0)) {
    const amt = formatMoney(val);
    return { amount: amt, side: 'DR', signed: amt };
  }
  const absAmt = formatMoney(val.abs());
  return {
    amount: absAmt,
    side: 'CR',
    signed: `-${absAmt}`,
  };
}

/**
 * Normalizes { amount, side } relative to account's normalSide ('DEBIT' | 'CREDIT').
 */
function formatBalanceByNormalSide(totalDebit, totalCredit, normalSide = 'DEBIT') {
  const dr = toDecimal(totalDebit);
  const cr = toDecimal(totalCredit);
  const signedDr = dr.minus(cr).toDecimalPlaces(2);
  const defaultSide = normalSide === 'CREDIT' ? 'CR' : 'DR';
  return formatSignedBalance(signedDr, defaultSide);
}

module.exports = {
  Decimal,
  toDecimal,
  formatMoney,
  parseMoneyStrict,
  addMoney,
  subMoney,
  multiplyMoney,
  roundHalfUp,
  sumMoney,
  compareMoney,
  isZeroMoney,
  formatSignedBalance,
  formatBalanceByNormalSide,
};
