const test = require('node:test');
const assert = require('node:assert/strict');
const { calculatePurchase, calculatePurchaseReturn, computeLineWeightKg } = require('../src/services/purchases/purchaseCalculator');
const { AppError } = require('../src/utils/errors');

test('Calculator converts all four units cleanly and requires bagWeightKg for BAG', () => {
  assert.equal(computeLineWeightKg({ quantity: '12.345', unit: 'KG' }).weightKg.toFixed(3), '12.345');
  assert.equal(computeLineWeightKg({ quantity: '10.5', unit: 'QUINTAL' }).weightKg.toFixed(3), '1050.000');
  assert.equal(computeLineWeightKg({ quantity: '2.125', unit: 'TON' }).weightKg.toFixed(3), '2125.000');
  assert.equal(computeLineWeightKg({ quantity: '25', unit: 'BAG', bagWeightKg: '50' }).weightKg.toFixed(3), '1250.000');

  assert.throws(
    () => computeLineWeightKg({ quantity: '10', unit: 'BAG' }),
    (err) => err instanceof AppError && err.code === 'VALIDATION_ERROR'
  );
});

test('Calculator computes fractional lines, ADD and DEDUCT charges, GST, and round-off to nearest rupee', () => {
  const res = calculatePurchase({
    lines: [
      { productId: 'p1', quantity: '10.125', unit: 'QUINTAL', rate: '2345.55', taxRate: '5' },
      { productId: 'p2', quantity: '15', unit: 'BAG', bagWeightKg: '50.5', rate: '1200.33', taxRate: '0' },
    ],
    charges: [
      { chargeType: 'LOADING', amount: '125.45', direction: 'ADD' },
      { chargeType: 'COMMISSION', amount: '50.10' }, // defaults to ADD
      { chargeType: 'OTHER', amount: '25.00', direction: 'DEDUCT' },
    ],
  });

  // Line 1: 10.125 * 2345.55 = 23748.69375 -> 23748.69; tax = 23748.69 * 0.05 = 1187.4345 -> 1187.43
  // Line 2: 15 * 1200.33 = 18004.95; weightKg = 757.500
  assert.equal(res.lines[0].weightKg, '1012.500');
  assert.equal(res.lines[0].amount, '23748.69');
  assert.equal(res.lines[0].taxAmount, '1187.43');
  assert.equal(res.lines[1].weightKg, '757.500');
  assert.equal(res.lines[1].amount, '18004.95');

  // Subtotal = 23748.69 + 18004.95 = 41753.64; Tax = 1187.43
  // Charges ADD = 175.55; DEDUCT = 25.00
  // Raw = 41753.64 + 1187.43 + 175.55 - 25.00 = 43091.62 -> rounds to 43092.00, roundOff = +0.38
  assert.equal(res.totals.subtotal, '41753.64');
  assert.equal(res.totals.taxTotal, '1187.43');
  assert.equal(res.totals.chargesAdd, '175.55');
  assert.equal(res.totals.chargesDeduct, '25.00');
  assert.equal(res.totals.rawNetPayable, '43091.62');
  assert.equal(res.totals.netPayable, '43092.00');
  assert.equal(res.totals.roundOff, '0.38');
});

test('Calculator rejects mismatched clientTotals with CALCULATION_MISMATCH and field details', () => {
  assert.throws(
    () =>
      calculatePurchase({
        lines: [{ productId: 'p1', quantity: '10', unit: 'QUINTAL', rate: '2500.00' }],
        charges: [{ chargeType: 'LOADING', amount: '100.00', direction: 'ADD' }],
        clientTotals: {
          subtotal: '25000.00',
          netPayable: '25000.00', // wrong: should be 25100.00
        },
      }),
    (err) => {
      assert.equal(err.code, 'CALCULATION_MISMATCH');
      assert.ok(Array.isArray(err.fields) && err.fields.some((f) => f.field === 'clientTotals.netPayable'));
      return true;
    }
  );
});

test('Calculator rejects negative values, zero quantities/rates, excessive decimals, and netPayable <= 0', () => {
  assert.throws(() => calculatePurchase({ lines: [{ productId: 'p1', quantity: '-5', unit: 'KG', rate: '50' }] }), (e) => e.code === 'VALIDATION_ERROR');
  assert.throws(() => calculatePurchase({ lines: [{ productId: 'p1', quantity: '5', unit: 'KG', rate: '0' }] }), (e) => e.code === 'VALIDATION_ERROR');
  assert.throws(() => calculatePurchase({ lines: [{ productId: 'p1', quantity: '5.1234', unit: 'KG', rate: '50' }] }), (e) => e.code === 'VALIDATION_ERROR');
  assert.throws(() => calculatePurchase({ lines: [{ productId: 'p1', quantity: '5', unit: 'KG', rate: '50.123' }] }), (e) => e.code === 'VALIDATION_ERROR');
  assert.throws(
    () =>
      calculatePurchase({
        lines: [{ productId: 'p1', quantity: '1', unit: 'KG', rate: '100' }],
        charges: [{ chargeType: 'OTHER', amount: '150', direction: 'DEDUCT' }],
      }),
    (e) => e.code === 'VALIDATION_ERROR'
  );
});

test('Purchase return calculator computes weights, tax, and round-off', () => {
  const ret = calculatePurchaseReturn([
    { purchaseLineId: 'pl1', productId: 'p1', quantity: '2.500', unit: 'QUINTAL', rate: '2000.15', taxRate: '5' },
  ]);
  // 2.5 * 2000.15 = 5000.375 -> 5000.38; tax = 250.02; raw = 5250.40 -> round 5250.00, roundOff = -0.40
  assert.equal(ret.lines[0].weightKg, '250.000');
  assert.equal(ret.lines[0].amount, '5000.38');
  assert.equal(ret.lines[0].taxAmount, '250.02');
  assert.equal(ret.totals.netAmount, '5250.00');
  assert.equal(ret.totals.roundOff, '-0.40');
});
