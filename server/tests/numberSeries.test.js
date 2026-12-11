const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, disconnectDb, nextVoucherNumber, resetAndSeedTestDb } = require('./testHelpers');

test.before(async () => {
  await resetAndSeedTestDb();
});

test.after(async () => {
  await disconnectDb();
});

test('50 parallel next_voucher_number calls yield 50 unique, gap-free voucher numbers', async () => {
  await resetAndSeedTestDb();
  const targetDate = new Date('2026-12-11T06:00:00Z'); // FY 26-27

  const calls = Array.from({ length: 50 }, () =>
    prisma.$transaction((tx) => nextVoucherNumber(tx, 'INV', targetDate, 4))
  );

  const numbers = (await Promise.all(calls)).sort();
  assert.equal(new Set(numbers).size, 50);

  for (let i = 0; i < 50; i++) {
    assert.equal(numbers[i], `INV/26-27/${String(i + 1).padStart(4, '0')}`);
  }
});

test('new financial year automatically restarts voucher numbering at 0001', async () => {
  await resetAndSeedTestDb();
  const fy26 = await prisma.$transaction((tx) =>
    nextVoucherNumber(tx, 'PUR', new Date('2027-03-31T10:00:00Z'), 4)
  );
  const fy27First = await prisma.$transaction((tx) =>
    nextVoucherNumber(tx, 'PUR', new Date('2027-04-01T10:00:00Z'), 4)
  );
  const fy27Second = await prisma.$transaction((tx) =>
    nextVoucherNumber(tx, 'PUR', new Date('2027-04-02T10:00:00Z'), 4)
  );

  assert.equal(fy26, 'PUR/26-27/0001');
  assert.equal(fy27First, 'PUR/27-28/0001');
  assert.equal(fy27Second, 'PUR/27-28/0002');
});
