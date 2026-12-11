const Decimal = require('decimal.js');

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

function toDecimal(value) {
  if (value === null || value === undefined || value === '') return new Decimal(0);
  return new Decimal(value);
}

function formatMoney(value) {
  return toDecimal(value).toDecimalPlaces(2).toFixed(2);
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

module.exports = {
  Decimal,
  toDecimal,
  formatMoney,
  addMoney,
  subMoney,
  multiplyMoney,
};
