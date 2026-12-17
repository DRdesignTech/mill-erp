const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { prisma, disconnectDb, resetAndSeedTestDb } = require('./testHelpers');
const { seedOwnerScript } = require('../prisma/seedOwner');
const { getIstYearTwoDigits } = require('../src/utils/dates');

async function clearUsersOnly() {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('ALTER TABLE "journal_lines" DISABLE TRIGGER trg_journal_lines_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "journal_entries" DISABLE TRIGGER trg_journal_entries_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "approval_actions" DISABLE TRIGGER trg_approval_actions_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "purchase_import_row_edits" DISABLE TRIGGER trg_purchase_import_row_edits_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "stock_movements" DISABLE TRIGGER trg_stock_movements_no_truncate;');
    await tx.$executeRawUnsafe('ALTER TABLE "pickup_status_history" DISABLE TRIGGER trg_pickup_status_history_no_truncate;');
    try {
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE "stock_alerts", "stock_thresholds", "stock_document_lines", "stock_documents", "pickup_status_history", "pickup_lines", "pickups", "stock_balances", "stock_movements", "purchase_import_row_edits", "purchase_import_rows", "purchase_import_groups", "purchase_import_files", "purchase_import_batches", "import_mapping_templates", "vendor_aliases", "product_aliases", "approval_actions", "approval_steps", "approval_requests", "purchase_return_lines", "purchase_returns", "purchase_charges", "purchase_lines", "purchases", "journal_lines", "journal_entries", "activity_log", "refresh_tokens", "password_reset_tokens", "users", "user_code_counters"
        RESTART IDENTITY CASCADE;
      `);
    } finally {
      await tx.$executeRawUnsafe('ALTER TABLE "pickup_status_history" ENABLE TRIGGER trg_pickup_status_history_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "stock_movements" ENABLE TRIGGER trg_stock_movements_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "purchase_import_row_edits" ENABLE TRIGGER trg_purchase_import_row_edits_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "approval_actions" ENABLE TRIGGER trg_approval_actions_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "journal_lines" ENABLE TRIGGER trg_journal_lines_no_truncate;');
      await tx.$executeRawUnsafe('ALTER TABLE "journal_entries" ENABLE TRIGGER trg_journal_entries_no_truncate;');
    }
  });
}

test.before(async () => {
  await resetAndSeedTestDb();
});

test.after(async () => {
  await disconnectDb();
});

test('seedOwnerScript validates missing or invalid env credentials', async () => {
  await clearUsersOnly();

  await assert.rejects(
    () => seedOwnerScript({ ownerEmail: '', ownerPassword: 'Password#123' }),
    /OWNER_EMAIL must be set/
  );

  await assert.rejects(
    () => seedOwnerScript({ ownerEmail: 'owner@demo.in', ownerPassword: 'short' }),
    /OWNER_PASSWORD must be set/
  );

  await assert.rejects(
    () => seedOwnerScript({ ownerEmail: 'owner@demo.in', ownerPassword: 'owner@demo.in' }),
    /cannot be the same as OWNER_EMAIL/
  );
});

test('seedOwnerScript creates Owner from env and detects existing Owner & credential matches on re-run', async () => {
  await clearUsersOnly();
  const yy = getIstYearTwoDigits(new Date());

  // 1. Fresh creation
  const created = await seedOwnerScript({
    ownerName: 'Seeded Mill Owner',
    ownerEmail: 'owner@demo.in',
    ownerPassword: 'OwnerPass#123',
    ownerMobile: '9822000001',
  });
  assert.equal(created.created, true);
  assert.equal(created.status, 'created');
  assert.equal(created.userCode, `JME${yy}OAAA000`);
  assert.equal(created.email, 'owner@demo.in');

  // 2. Re-run with matching credentials
  const matched = await seedOwnerScript({
    ownerEmail: 'OWNER@DEMO.IN',
    ownerPassword: 'OwnerPass#123',
  });
  assert.equal(matched.created, false);
  assert.equal(matched.status, 'already_exists');
  assert.equal(matched.emailMatches, true);
  assert.equal(matched.passwordMatches, true);
  assert.equal(matched.userCode, `JME${yy}OAAA000`);

  // 3. Re-run with same email but different password -> preserves existing password
  const diffPass = await seedOwnerScript({
    ownerEmail: 'owner@demo.in',
    ownerPassword: 'DifferentPass#999',
  });
  assert.equal(diffPass.created, false);
  assert.equal(diffPass.status, 'already_exists');
  assert.equal(diffPass.emailMatches, true);
  assert.equal(diffPass.passwordMatches, false);

  const storedOwner = await prisma.user.findUnique({ where: { email: 'owner@demo.in' } });
  assert.equal(await bcrypt.compare('OwnerPass#123', storedOwner.passwordHash), true);

  // 4. Re-run with different email -> preserves single existing Owner
  const diffEmail = await seedOwnerScript({
    ownerEmail: 'second.owner@demo.in',
    ownerPassword: 'OwnerPass#123',
  });
  assert.equal(diffEmail.created, false);
  assert.equal(diffEmail.status, 'already_exists');
  assert.equal(diffEmail.emailMatches, false);
  assert.equal(diffEmail.passwordMatches, false);
});

test('seedOwnerScript rejects when OWNER_EMAIL is already taken by a non-Owner user', async () => {
  await clearUsersOnly();
  const acRole = await prisma.role.findUnique({ where: { code: 'AC' } });
  const hash = await bcrypt.hash('Accountant#123', 4);

  await prisma.user.create({
    data: {
      userCode: 'JME26AAAA000',
      name: 'Existing Accountant',
      email: 'taken@demo.in',
      mobile: '9822000010',
      passwordHash: hash,
      roleId: acRole.id,
    },
  });

  await assert.rejects(
    () =>
      seedOwnerScript({
        ownerEmail: 'taken@demo.in',
        ownerPassword: 'OwnerPass#123',
      }),
    /already assigned to user/
  );
});
