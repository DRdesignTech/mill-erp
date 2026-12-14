const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, disconnectDb, resetAndSeedTestDb } = require('./testHelpers');
const { postEntry, reverseEntry } = require('../src/services/accounting/postingService');
const { resolveAccountByCode } = require('../src/services/accounting/accountResolver');
const { updateLockDate } = require('../src/services/accounting/financialYearService');
const { nextMasterCode } = require('../src/lib/prisma');
const { SYSTEM_ACCOUNT_CODES } = require('../src/utils/defaultChartOfAccounts');

let seedInfo;
let activeFy;
let cashAcc;
let capitalAcc;
let officeAcc;
let debtorsAcc;
let creditorsAcc;
let customerParty;
let vendorParty;

test.before(async () => {
  seedInfo = await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });
  const todayFy = seedInfo.accounting.financialYears[0];
  activeFy = await prisma.financialYear.findUnique({ where: { label: todayFy } });
  cashAcc = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.CASH_IN_HAND);
  capitalAcc = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.CAPITAL);
  officeAcc = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.OFFICE);
  debtorsAcc = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS);
  creditorsAcc = await resolveAccountByCode(null, SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS);

  const custCode = await prisma.$transaction((tx) => nextMasterCode(tx, 'CUS'));
  customerParty = await prisma.party.create({
    data: { code: custCode, type: 'CUSTOMER', name: 'Test Customer M2', mobile: '9822101100', openingBalance: 0 },
  });
  const vndCode = await prisma.$transaction((tx) => nextMasterCode(tx, 'VND'));
  vendorParty = await prisma.party.create({
    data: { code: vndCode, type: 'VENDOR', name: 'Test Vendor M2', mobile: '9822101101', openingBalance: 0 },
  });
});

test.after(async () => {
  await disconnectDb();
});

test('1 & 2. Balanced entry posts; unbalanced, UPDATE, and DELETE fail at DB trigger level', async () => {
  const entryDate = activeFy.startDate.toISOString().slice(0, 10);

  const posted = await prisma.$transaction((tx) =>
    postEntry(tx, {
      postingKey: 'TEST:BALANCED:1',
      entryDate,
      voucherType: 'MANUAL_JOURNAL',
      narration: 'Initial capital receipt',
      lines: [
        { accountCode: '1001', debit: '1000.00', credit: '0.00' },
        { accountCode: '3001', debit: '0.00', credit: '1000.00' },
      ],
    })
  );
  assert.equal(posted.totalAmount, '1000.00');
  assert.equal(posted.lines.length, 2);

  // Service rejects unbalanced entry
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:UNBALANCED:SVC',
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: 'Unbalanced test',
          lines: [
            { accountCode: '1001', debit: '1000.00', credit: '0.00' },
            { accountCode: '3001', debit: '0.00', credit: '999.99' },
          ],
        })
      ),
    (err) => err.code === 'UNBALANCED_ENTRY'
  );

  // Raw SQL unbalanced insert fails at DB commit via deferred constraint trigger
  await assert.rejects(
    () =>
      prisma.$transaction(async (tx) => {
        const [{ id: newEntryId }] = await tx.$queryRaw`
          INSERT INTO "journal_entries" (
            "entry_number", "entry_date", "financial_year_id", "voucher_type",
            "narration", "posting_key", "total_amount"
          )
          VALUES (
            'JRN/RAW/9001', ${activeFy.startDate}::date, ${activeFy.id}::uuid,
            'MANUAL_JOURNAL', 'Raw SQL unbalanced', 'RAW:UNBAL:1', 500.00
          )
          RETURNING "id"
        `;
        await tx.$executeRaw`
          INSERT INTO "journal_lines" ("entry_id", "line_no", "account_id", "debit", "credit")
          VALUES
            (${newEntryId}::uuid, 1, ${cashAcc.id}::uuid, 500.00, 0.00),
            (${newEntryId}::uuid, 2, ${capitalAcc.id}::uuid, 0.00, 499.00)
        `;
      }),
    /UNBALANCED_ENTRY/
  );

  // Raw SQL UPDATE and DELETE fail at database level on both tables
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`UPDATE "journal_entries" SET narration = 'tampered' WHERE id = '${posted.id}'`),
    /immutable/i
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`DELETE FROM "journal_entries" WHERE id = '${posted.id}'`),
    /immutable/i
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`UPDATE "journal_lines" SET debit = 9999 WHERE entry_id = '${posted.id}'`),
    /immutable/i
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`DELETE FROM "journal_lines" WHERE entry_id = '${posted.id}'`),
    /immutable/i
  );
});

test('3. Line side CHECK constraint and control-account party triggers reject invalid lines', async () => {
  const entryDate = activeFy.startDate.toISOString().slice(0, 10);

  // Both sides > 0 rejected by service & DB CHECK
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:BOTH_SIDES',
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: 'Both sides',
          lines: [
            { accountCode: '1001', debit: '10.00', credit: '10.00' },
            { accountCode: '3001', debit: '0.00', credit: '10.00' },
          ],
        })
      ),
    (err) => err.code === 'VALIDATION_ERROR'
  );

  await assert.rejects(
    () =>
      prisma.$executeRaw`
        INSERT INTO "journal_lines" ("entry_id", "line_no", "account_id", "debit", "credit")
        VALUES (${'00000000-0000-0000-0000-000000000001'}::uuid, 1, ${cashAcc.id}::uuid, 10.00, 10.00)
      `,
    /journal_lines_side_check/
  );

  // Neither side > 0 rejected by DB CHECK
  await assert.rejects(
    () =>
      prisma.$executeRaw`
        INSERT INTO "journal_lines" ("entry_id", "line_no", "account_id", "debit", "credit")
        VALUES (${'00000000-0000-0000-0000-000000000001'}::uuid, 1, ${cashAcc.id}::uuid, 0.00, 0.00)
      `,
    /journal_lines_side_check/
  );

  // Control account without partyId rejected by service & DB trigger
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:NO_PARTY',
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: 'Missing party on Debtors',
          lines: [
            { accountCode: '1100', debit: '100.00', credit: '0.00' },
            { accountCode: '4001', debit: '0.00', credit: '100.00' },
          ],
        })
      ),
    (err) => err.code === 'PARTY_REQUIRED'
  );

  await assert.rejects(
    () =>
      prisma.$transaction(async (tx) => {
        const [{ id: newId }] = await tx.$queryRaw`
          INSERT INTO "journal_entries" (
            "entry_number", "entry_date", "financial_year_id", "voucher_type",
            "narration", "posting_key", "total_amount"
          ) VALUES (
            'JRN/RAW/9002', ${activeFy.startDate}::date, ${activeFy.id}::uuid,
            'MANUAL_JOURNAL', 'Raw control check', 'RAW:NOPARTY', 100.00
          ) RETURNING "id"
        `;
        await tx.$executeRaw`
          INSERT INTO "journal_lines" ("entry_id", "line_no", "account_id", "debit", "credit")
          VALUES (${newId}::uuid, 1, ${debtorsAcc.id}::uuid, 100.00, 0.00)
        `;
      }),
    /PARTY_REQUIRED/
  );

  // Normal account with partyId rejected by service & DB trigger
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:PARTY_ON_CASH',
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: 'Disallowed party on Cash',
          lines: [
            { accountCode: '1001', partyId: customerParty.id, debit: '100.00', credit: '0.00' },
            { accountCode: '3001', debit: '0.00', credit: '100.00' },
          ],
        })
      ),
    (err) => err.code === 'PARTY_NOT_ALLOWED'
  );

  await assert.rejects(
    () =>
      prisma.$transaction(async (tx) => {
        const [{ id: newId }] = await tx.$queryRaw`
          INSERT INTO "journal_entries" (
            "entry_number", "entry_date", "financial_year_id", "voucher_type",
            "narration", "posting_key", "total_amount"
          ) VALUES (
            'JRN/RAW/9003', ${activeFy.startDate}::date, ${activeFy.id}::uuid,
            'MANUAL_JOURNAL', 'Raw normal party check', 'RAW:PARTYDIS', 100.00
          ) RETURNING "id"
        `;
        await tx.$executeRaw`
          INSERT INTO "journal_lines" ("entry_id", "line_no", "account_id", "party_id", "debit", "credit")
          VALUES (${newId}::uuid, 1, ${cashAcc.id}::uuid, ${vendorParty.id}::uuid, 100.00, 0.00)
        `;
      }),
    /PARTY_NOT_ALLOWED/
  );
});

test('4 & 5. postingKey idempotency, conflict, 20 parallel identical keys & 20 parallel distinct keys', async () => {
  const entryDate = activeFy.startDate.toISOString().slice(0, 10);
  const sharedPayload = {
    postingKey: 'PARALLEL:IDEMPOTENT:KEY',
    entryDate,
    voucherType: 'MANUAL_JOURNAL',
    narration: 'Parallel idempotency check',
    lines: [
      { accountCode: '6005', debit: '250.00', credit: '0.00' },
      { accountCode: '1001', debit: '0.00', credit: '250.00' },
    ],
  };

  // Fire 20 parallel calls with one postingKey
  const parallelSame = await Promise.all(
    Array.from({ length: 20 }, () => prisma.$transaction((tx) => postEntry(tx, sharedPayload)))
  );
  const uniqueIds = new Set(parallelSame.map((r) => r.id));
  assert.equal(uniqueIds.size, 1);

  // Different lines with same key gives POSTING_KEY_CONFLICT
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          ...sharedPayload,
          lines: [
            { accountCode: '6005', debit: '300.00', credit: '0.00' },
            { accountCode: '1001', debit: '0.00', credit: '300.00' },
          ],
        })
      ),
    (err) => err.code === 'POSTING_KEY_CONFLICT'
  );

  // Fire 20 parallel posts with distinct keys -> unique gap-free entry numbers
  const beforeSeqRows = await prisma.journalEntry.count();
  const distinctResults = await Promise.all(
    Array.from({ length: 20 }, (_, idx) =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: `PARALLEL:DISTINCT:${idx}`,
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: `Parallel batch entry #${idx}`,
          lines: [
            { accountCode: '6005', debit: '10.00', credit: '0.00' },
            { accountCode: '1001', debit: '0.00', credit: '10.00' },
          ],
        })
      )
    )
  );
  const nums = distinctResults.map((r) => r.entryNumber);
  assert.equal(new Set(nums).size, 20);
  const seqInts = nums.map((n) => Number.parseInt(n.split('/').pop(), 10)).sort((a, b) => a - b);
  for (let i = 1; i < seqInts.length; i++) {
    assert.equal(seqInts[i], seqInts[i - 1] + 1, 'Entry numbers must be gap-free');
  }
  assert.equal(await prisma.journalEntry.count(), beforeSeqRows + 20);
});

test('6, 7 & 8. Reversal concurrency/guards, lock date, FY bounds, and Decimal precision', async () => {
  const entryDate = activeFy.startDate.toISOString().slice(0, 10);

  // Decimal 0.1 + 0.2 safety
  const decEntry = await prisma.$transaction((tx) =>
    postEntry(tx, {
      postingKey: 'TEST:DECIMAL:SUM',
      entryDate,
      voucherType: 'MANUAL_JOURNAL',
      narration: 'Decimal precision test',
      lines: [
        { accountCode: '6005', debit: '0.10', credit: '0.00' },
        { accountCode: '6001', debit: '0.20', credit: '0.00' },
        { accountCode: '1001', debit: '0.00', credit: '0.30' },
      ],
    })
  );
  assert.equal(decEntry.totalAmount, '0.30');

  // 3-decimal input rejected
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:3DEC',
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: '3 decimal rejection',
          lines: [
            { accountCode: '6005', debit: '10.123', credit: '0.00' },
            { accountCode: '1001', debit: '0.00', credit: '10.123' },
          ],
        })
      ),
    (err) => err.code === 'VALIDATION_ERROR'
  );

  // Reversal (also test 2 parallel reversals create exactly one)
  const target = await prisma.$transaction((tx) =>
    postEntry(tx, {
      postingKey: 'TEST:REV_TARGET',
      entryDate,
      voucherType: 'MANUAL_JOURNAL',
      narration: 'Entry to be reversed',
      lines: [
        { accountCode: '1100', partyId: customerParty.id, debit: '500.00', credit: '0.00' },
        { accountCode: '4001', debit: '0.00', credit: '500.00' },
      ],
    })
  );

  const parallelRev = await Promise.allSettled([
    prisma.$transaction((tx) => reverseEntry(tx, { entryId: target.id, reversalDate: entryDate, reason: 'Duplicate check' })),
    prisma.$transaction((tx) => reverseEntry(tx, { entryId: target.id, reversalDate: entryDate, reason: 'Duplicate check' })),
  ]);
  const fulfilledRev = parallelRev.filter((r) => r.status === 'fulfilled');
  const rejectedRev = parallelRev.filter((r) => r.status === 'rejected');
  assert.equal(fulfilledRev.length, 1);
  assert.equal(rejectedRev.length, 1);
  assert.equal(rejectedRev[0].reason.code, 'ALREADY_REVERSED');

  const reversalEntry = fulfilledRev[0].value;
  assert.equal(reversalEntry.voucherType, 'REVERSAL');
  assert.equal(reversalEntry.reversesEntryId, target.id);
  assert.equal(reversalEntry.lines[0].credit, '500.00');
  assert.equal(reversalEntry.lines[1].debit, '500.00');

  // Cannot reverse a reversal
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        reverseEntry(tx, { entryId: reversalEntry.id, reversalDate: entryDate, reason: 'Nested rev' })
      ),
    (err) => err.code === 'ALREADY_REVERSED'
  );

  // Outside FY fails with NO_FINANCIAL_YEAR
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:NO_FY',
          entryDate: '2010-05-01',
          voucherType: 'MANUAL_JOURNAL',
          narration: 'Past FY',
          lines: [
            { accountCode: '6005', debit: '10.00', credit: '0.00' },
            { accountCode: '1001', debit: '0.00', credit: '10.00' },
          ],
        })
      ),
    (err) => err.code === 'NO_FINANCIAL_YEAR'
  );

  // Set lockDate to entryDate -> posting AND reversing on entryDate are blocked with PERIOD_LOCKED
  await updateLockDate({ lockDate: entryDate }, { actorUserId: null });

  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        postEntry(tx, {
          postingKey: 'TEST:LOCKED',
          entryDate,
          voucherType: 'MANUAL_JOURNAL',
          narration: 'Locked date post',
          lines: [
            { accountCode: '6005', debit: '10.00', credit: '0.00' },
            { accountCode: '1001', debit: '0.00', credit: '10.00' },
          ],
        })
      ),
    (err) => err.code === 'PERIOD_LOCKED'
  );

  const anotherEntry = await prisma.$transaction((tx) =>
    postEntry(tx, {
      postingKey: 'TEST:AFTER_LOCK',
      entryDate: new Date(activeFy.startDate.getTime() + 5 * 86400000).toISOString().slice(0, 10),
      voucherType: 'MANUAL_JOURNAL',
      narration: 'After lock date',
      lines: [
        { accountCode: '6005', debit: '20.00', credit: '0.00' },
        { accountCode: '1001', debit: '0.00', credit: '20.00' },
      ],
    })
  );

  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        reverseEntry(tx, { entryId: anotherEntry.id, reversalDate: entryDate, reason: 'Attempt reverse on locked date' })
      ),
    (err) => err.code === 'PERIOD_LOCKED'
  );

  // Keep references used cleanly
  assert.ok(officeAcc && creditorsAcc);
});
