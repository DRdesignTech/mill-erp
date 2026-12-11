const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { prisma, disconnectDb, resetAndSeedTestDb } = require('./testHelpers');
const {
  MAX_SEQUENCE,
  encodeSequence,
  decodeSequence,
  formatUserCode,
  parseUserCode,
  generateUserCode,
} = require('../src/utils/userCode');
const { getIstYearTwoDigits } = require('../src/utils/dates');

test.before(async () => {
  await resetAndSeedTestDb();
});

test.after(async () => {
  await disconnectDb();
});

test('encodeSequence and decodeSequence handle boundary and rollover values', () => {
  assert.equal(encodeSequence(0), 'AAA000');
  assert.equal(encodeSequence(999), 'AAA999');
  assert.equal(encodeSequence(1000), 'AAB000');
  assert.equal(encodeSequence(25999), 'AAZ999');
  assert.equal(encodeSequence(26000), 'ABA000');
  assert.equal(encodeSequence(MAX_SEQUENCE), 'ZZZ999');

  for (const n of [0, 1, 999, 1000, 25999, 26000, MAX_SEQUENCE]) {
    assert.equal(decodeSequence(encodeSequence(n)), n);
  }

  assert.throws(() => encodeSequence(-1), /out of allowed bounds/);
  assert.throws(() => encodeSequence(MAX_SEQUENCE + 1), /out of allowed bounds/);
});

test('formatUserCode and parseUserCode match ^JME\\d{2}[A-Z][A-Z]{3}\\d{3}$', () => {
  const code = formatUserCode({ prefix: 'JME', year: '26', roleLetter: 'O', n: 0 });
  assert.equal(code, 'JME26OAAA000');
  assert.match(code, /^JME\d{2}[A-Z][A-Z]{3}\d{3}$/);

  const parsed = parseUserCode(code);
  assert.deepEqual(parsed, {
    prefix: 'JME',
    year: '26',
    roleLetter: 'O',
    sequenceSegment: 'AAA000',
    n: 0,
  });
  assert.equal(parseUserCode('BADCODE'), null);
});

test('seeded Owner receives JME{YY}OAAA000 and re-seeding is idempotent', async () => {
  const yy = getIstYearTwoDigits(new Date());
  const owners = await prisma.user.findMany({ where: { role: { code: 'OW' } } });
  assert.equal(owners.length, 1);
  assert.equal(owners[0].userCode, `JME${yy}OAAA000`);

  const summary2 = await resetAndSeedTestDb();
  assert.equal(summary2.ownerUserCode, `JME${yy}OAAA000`);
});

test('50 parallel user creations for one role yield 50 unique consecutive userCodes', async () => {
  await resetAndSeedTestDb();
  const yy = getIstYearTwoDigits(new Date());
  const peRole = await prisma.role.findUnique({ where: { code: 'PE' } });
  const hash = await bcrypt.hash('SecretPass#123', 4);

  const creations = Array.from({ length: 50 }, (_, idx) =>
    prisma.$transaction(async (tx) => {
      const userCode = await generateUserCode(tx, 'PE', new Date('2026-12-11T06:00:00Z'));
      return tx.user.create({
        data: {
          userCode,
          name: `Parallel Exec ${idx}`,
          email: `parallel.exec.${idx}@demo.in`,
          mobile: `982210${String(idx).padStart(4, '0')}`,
          passwordHash: hash,
          roleId: peRole.id,
        },
      });
    })
  );

  const created = await Promise.all(creations);
  const codes = created.map((u) => u.userCode).sort();
  assert.equal(new Set(codes).size, 50);
  for (let i = 0; i < 50; i++) {
    assert.equal(codes[i], `JME${yy}EAAA${String(i).padStart(3, '0')}`);
    assert.match(codes[i], /^JME\d{2}[A-Z][A-Z]{3}\d{3}$/);
  }
});

test('failed user insert rolls back counter and does not skip a userCode', async () => {
  await resetAndSeedTestDb();
  const acRole = await prisma.role.findUnique({ where: { code: 'AC' } });
  const hash = await bcrypt.hash('SecretPass#123', 4);
  const yy = getIstYearTwoDigits(new Date());

  // Force a unique email collision AFTER calling generateUserCode
  await assert.rejects(async () => {
    await prisma.$transaction(async (tx) => {
      const userCode = await generateUserCode(tx, 'AC', new Date());
      assert.equal(userCode, `JME${yy}AAAA000`);
      await tx.user.create({
        data: {
          userCode,
          name: 'Collision User',
          email: 'owner@demo.in', // duplicates seeded owner
          mobile: '9822999999',
          passwordHash: hash,
          roleId: acRole.id,
        },
      });
    });
  });

  // Next successful creation MUST still get AAA000 (not AAA001)
  const created = await prisma.$transaction(async (tx) => {
    const userCode = await generateUserCode(tx, 'AC', new Date());
    return tx.user.create({
      data: {
        userCode,
        name: 'First Accountant',
        email: 'first.acc@demo.in',
        mobile: '9822999998',
        passwordHash: hash,
        roleId: acRole.id,
      },
    });
  });

  assert.equal(created.userCode, `JME${yy}AAAA000`);
});

test('new year restarts sequence at AAA000 and role letters map accurately', async () => {
  await resetAndSeedTestDb();
  const nextYearDate = new Date('2027-02-01T10:00:00Z');
  const codeSE = await prisma.$transaction((tx) => generateUserCode(tx, 'SE', nextYearDate));
  const codePM = await prisma.$transaction((tx) => generateUserCode(tx, 'PM', nextYearDate));
  const codeSM = await prisma.$transaction((tx) => generateUserCode(tx, 'SM', nextYearDate));

  assert.equal(codeSE, 'JME27LAAA000');
  assert.equal(codePM, 'JME27PAAA000');
  assert.equal(codeSM, 'JME27SAAA000');
});

test('counter overflow past ZZZ999 fails without wrapping around', async () => {
  await resetAndSeedTestDb();
  await prisma.userCodeCounter.upsert({
    where: { yearCode_roleLetter: { yearCode: '29', roleLetter: 'A' } },
    update: { lastValue: MAX_SEQUENCE },
    create: { yearCode: '29', roleLetter: 'A', lastValue: MAX_SEQUENCE },
  });

  await assert.rejects(async () => {
    await prisma.$transaction((tx) => generateUserCode(tx, 'AC', new Date('2029-05-01T00:00:00Z')));
  }, /out of allowed bounds/);
});
