const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateGstin,
  amountInWordsIndia,
  calculateSalesDocument,
} = require('../src/services/sales/gstCalculator');

test('amountInWordsIndia formats zero, whole rupees, lakhs, crores, and paise accurately', () => {
  const cases = [
    ['0.00', 'Rupees Zero Only'],
    ['1.00', 'Rupees One Only'],
    ['1000.50', 'Rupees One Thousand and Fifty Paise Only'],
    ['125450.00', 'Rupees One Lakh Twenty Five Thousand Four Hundred Fifty Only'],
    ['9999999.99', 'Rupees Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine and Ninety Nine Paise Only'],
    ['12345678.45', 'Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Forty Five Paise Only'],
  ];

  for (const [amt, expected] of cases) {
    assert.equal(amountInWordsIndia(amt), expected, `Failed for amount ${amt}`);
  }
});

test('validateGstin enforces format & state code and warns on check-character mismatch', () => {
  const ok = validateGstin('27AABCD1234E1Z5');
  assert.equal(ok.valid, true);
  assert.equal(ok.stateCode, '27');

  const badFormat = validateGstin('NOT_A_GSTIN');
  assert.equal(badFormat.valid, false);

  const badState = validateGstin('99AABCD1234E1Z5');
  assert.equal(badState.valid, false);

  // Flip check character on an otherwise valid format/state GSTIN -> valid: true with warning
  const wrongCheck = validateGstin('27AABCD1234E1Z9');
  assert.equal(wrongCheck.valid, true);
  assert.equal(wrongCheck.checksumValid, false);
  assert.equal(wrongCheck.warnings.length, 1);
  assert.equal(wrongCheck.warnings[0].code, 'GSTIN_CHECKSUM_WARNING');
});

test('calculateSalesDocument handles INTRA vs INTER, mixed rates, discounts, per-line rounding, and round-off', () => {
  // INTRA state (MH 27 -> MH 27) with discount + mixed rates (0% paddy + 5% basmati rice) + freight (not taxable)
  const intra = calculateSalesDocument(
    {
      customerGstin: '27AAACR5055K1Z2',
      transportCharges: '450.00',
      loadingCharges: '150.00',
      lines: [
        {
          productId: 'p1',
          quantity: '10.000',
          unit: 'QUINTAL',
          rate: '2400.00',
          discountPercent: '0',
          gstRate: '0',
        },
        {
          productId: 'p2',
          quantity: '3.333',
          unit: 'QUINTAL',
          rate: '5123.45',
          discountAmount: '100.00',
          gstRate: '5',
        },
      ],
    },
    { gstScheme: 'REGULAR', companyStateCode: '27', chargesTaxable: false, roundGrandTotalToRupee: true }
  );

  assert.equal(intra.supplyType, 'INTRA');
  assert.equal(intra.documentTitle, 'TAX_INVOICE');
  // Line 2: 3.333 * 5123.45 = 17076.45885 -> 17076.46; less 100.00 -> taxable 16976.46
  // CGST 2.5% = 424.4115 -> 424.41; SGST 2.5% = 424.41; igst = 0.00
  assert.equal(intra.lines[1].taxableAmount, '16976.46');
  assert.equal(intra.lines[1].cgstAmount, '424.41');
  assert.equal(intra.lines[1].sgstAmount, '424.41');
  assert.equal(intra.lines[1].igstAmount, '0.00');
  assert.equal(intra.chargesTotal, '600.00');
  // Pre-round: 24000.00 + 16976.46 + 848.82 + 600.00 = 42425.28 -> rounded 42425.00, roundOff = -0.28
  assert.equal(intra.grandTotal, '42425.00');
  assert.equal(intra.roundOff, '-0.28');

  // INTER state (TS 36 customer vs MH 27 company) + chargesTaxable: true
  const inter = calculateSalesDocument(
    {
      customerStateCode: '36',
      transportCharges: '1000.00',
      lines: [
        {
          productId: 'p2',
          quantity: '2.000',
          unit: 'QUINTAL',
          rate: '5000.00',
          gstRate: '5',
        },
      ],
    },
    { gstScheme: 'REGULAR', companyStateCode: '27', chargesTaxable: true, roundGrandTotalToRupee: true }
  );

  assert.equal(inter.supplyType, 'INTER');
  // Taxable goods 10000 -> IGST 500 + charges 1000 -> IGST 50 => total IGST 550.00
  assert.equal(inter.cgstTotal, '0.00');
  assert.equal(inter.sgstTotal, '0.00');
  assert.equal(inter.igstTotal, '550.00');
  assert.equal(inter.grandTotal, '11550.00');
});

test('calculateSalesDocument handles COMPOSITION/UNREGISTERED Bill of Supply & rejects CALCULATION_MISMATCH', () => {
  const bos = calculateSalesDocument(
    {
      customerStateCode: '36',
      lines: [{ productId: 'p1', quantity: '5', unit: 'QUINTAL', rate: '4000', gstRate: '18' }],
    },
    { gstScheme: 'COMPOSITION', companyStateCode: '27' }
  );
  assert.equal(bos.documentTitle, 'BILL_OF_SUPPLY');
  assert.equal(bos.taxTotal, '0.00');
  assert.equal(bos.grandTotal, '20000.00');

  assert.throws(
    () =>
      calculateSalesDocument(
        {
          customerStateCode: '27',
          lines: [{ productId: 'p1', quantity: '5', unit: 'QUINTAL', rate: '4000', gstRate: '5' }],
          clientTotals: { grandTotal: '21500.00' },
        },
        { gstScheme: 'REGULAR', companyStateCode: '27' }
      ),
    (err) => err.code === 'CALCULATION_MISMATCH'
  );
});
