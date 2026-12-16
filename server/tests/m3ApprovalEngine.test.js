const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { prisma, disconnectDb, resetAndSeedTestDb } = require('./testHelpers');
const { AppError } = require('../src/utils/errors');
const {
  createPolicy,
  updatePolicy,
  deactivatePolicy,
} = require('../src/services/approvals/approvalPolicyService');
const {
  registerApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
} = require('../src/services/approvals/approvalService');

let users = {};
let roles = {};

test.before(async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, seedSampleMasters: false });
  const allUsers = await prisma.user.findMany({ include: { role: true } });
  users = Object.fromEntries(allUsers.map((u) => [u.role.code, u]));
  const allRoles = await prisma.role.findMany();
  roles = Object.fromEntries(allRoles.map((r) => [r.code, r]));
});

test.after(async () => {
  await disconnectDb();
});

test('Policy range matching, overlap validation, and NO_APPROVAL_POLICY error', async () => {
  // Overlapping range on TEST_ENTITY
  await createPolicy(
    {
      entityType: 'TEST_ENTITY',
      name: 'Test Tier 1',
      minAmount: '0.00',
      maxAmount: '10000.00',
      priority: 1,
      levels: [{ levelNo: 1, approverRoleId: roles.PM.id, requireDistinctApprover: true }],
    },
    { actorUserId: users.OW.id }
  );

  await assert.rejects(
    () =>
      createPolicy(
        {
          entityType: 'TEST_ENTITY',
          name: 'Overlapping Tier',
          minAmount: '5000.00',
          maxAmount: '20000.00',
          priority: 2,
          levels: [{ levelNo: 1, approverRoleId: roles.AC.id }],
        },
        { actorUserId: users.OW.id }
      ),
    (err) => err instanceof AppError && err.code === 'CONFLICT'
  );

  // Gap above 10000 -> NO_APPROVAL_POLICY
  const fakeId = randomUUID();
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        submitForApproval(tx, {
          entityType: 'TEST_ENTITY',
          entityId: fakeId,
          amount: '15000.00',
          requestedById: users.PE.id,
        })
      ),
    (err) => err instanceof AppError && err.code === 'NO_APPROVAL_POLICY'
  );

  // Tier 2 (10000.01 .. 50000.00) with 2 levels (PM -> AC)
  const tier2 = await createPolicy(
    {
      entityType: 'TEST_ENTITY',
      name: 'Test Tier 2',
      minAmount: '10000.01',
      maxAmount: '50000.00',
      priority: 2,
      levels: [
        { levelNo: 1, approverRoleCode: 'PM', requireDistinctApprover: true },
        { levelNo: 2, approverRoleCode: 'AC', requireDistinctApprover: true },
      ],
    },
    { actorUserId: users.OW.id }
  );
  assert.equal(tier2.levels.length, 2);

  // Update and deactivate works without error
  const updated = await updatePolicy(
    tier2.id,
    { name: 'Test Tier 2 Updated', version: tier2.version },
    { actorUserId: users.OW.id }
  );
  assert.equal(updated.name, 'Test Tier 2 Updated');

  // Re-create Tier 2 active for later tests or leave updated active; test deactivate on a dummy policy
  const temp = await createPolicy(
    {
      entityType: 'TEST_ENTITY_TEMP',
      name: 'Temp',
      minAmount: '0.00',
      maxAmount: null,
      levels: [{ levelNo: 1, approverRoleCode: 'PM' }],
    },
    { actorUserId: users.OW.id }
  );
  const deact = await deactivatePolicy(temp.id, { actorUserId: users.OW.id });
  assert.equal(deact.isActive, false);
});

test('Generic approval engine: maker-checker (incl. Owner), distinct approver, owner override, return round 2, rollback, and concurrent lock', async () => {
  const callbacks = { approved: 0, returned: 0, rejected: 0 };
  let failOnApprove = false;

  registerApprovalHandler('TEST_ENTITY', {
    approvePermission: 'purchases.approve',
    onApproved: async (tx, { entityId }) => {
      callbacks.approved += 1;
      if (failOnApprove) {
        // Write a row inside tx to verify full tx rollback
        await tx.domainEvent.create({
          data: { type: 'SHOULD_ROLLBACK', entityType: 'TEST_ENTITY', entityId, payload: {} },
        });
        throw new AppError('PERIOD_LOCKED', 'Simulated period locked rollback');
      }
      return { finalized: true };
    },
    onReturned: async () => {
      callbacks.returned += 1;
    },
    onRejected: async () => {
      callbacks.rejected += 1;
    },
  });

  // 1. Even Owner cannot approve their own submitted document
  const ownerEntityId = randomUUID();
  await prisma.$transaction((tx) =>
    submitForApproval(tx, {
      entityType: 'TEST_ENTITY',
      entityId: ownerEntityId,
      amount: '5000.00',
      requestedById: users.OW.id,
    })
  );

  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        actOnApproval(tx, {
          entityType: 'TEST_ENTITY',
          entityId: ownerEntityId,
          action: 'APPROVE',
          actorUserId: users.OW.id,
        })
      ),
    (err) => err instanceof AppError && err.code === 'MAKER_CHECKER_VIOLATION'
  );

  // 2. PE submits Tier 2 (20,000 -> PM then AC)
  const docId = randomUUID();
  await prisma.$transaction((tx) =>
    submitForApproval(tx, {
      entityType: 'TEST_ENTITY',
      entityId: docId,
      amount: '20000.00',
      requestedById: users.PE.id,
    })
  );

  // Wrong role (AC cannot approve level 1 owned by PM)
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        actOnApproval(tx, {
          entityType: 'TEST_ENTITY',
          entityId: docId,
          action: 'APPROVE',
          actorUserId: users.AC.id,
        })
      ),
    (err) => err instanceof AppError && err.code === 'FORBIDDEN'
  );

  // Return requires comment
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        actOnApproval(tx, {
          entityType: 'TEST_ENTITY',
          entityId: docId,
          action: 'RETURN',
          actorUserId: users.PM.id,
          comment: 'no',
        })
      ),
    (err) => err instanceof AppError && err.code === 'VALIDATION_ERROR'
  );

  // PM returns -> Round 1 becomes RETURNED
  const retRes = await prisma.$transaction((tx) =>
    actOnApproval(tx, {
      entityType: 'TEST_ENTITY',
      entityId: docId,
      action: 'RETURN',
      actorUserId: users.PM.id,
      comment: 'Fix bill date before resubmission',
    })
  );
  assert.equal(retRes.outcome, 'RETURNED');
  assert.equal(callbacks.returned, 1);

  // PE resubmits -> Round 2
  const r2 = await prisma.$transaction((tx) =>
    submitForApproval(tx, {
      entityType: 'TEST_ENTITY',
      entityId: docId,
      amount: '25000.00',
      requestedById: users.PE.id,
    })
  );
  assert.equal(r2.roundNo, 2);

  // Concurrent approval of Level 1 by PM and OW (Owner override): exactly ONE succeeds!
  const [res1, res2] = await Promise.allSettled([
    prisma.$transaction((tx) =>
      actOnApproval(tx, {
        entityType: 'TEST_ENTITY',
        entityId: docId,
        action: 'APPROVE',
        actorUserId: users.PM.id,
      })
    ),
    prisma.$transaction((tx) =>
      actOnApproval(tx, {
        entityType: 'TEST_ENTITY',
        entityId: docId,
        action: 'APPROVE',
        actorUserId: users.OW.id,
      })
    ),
  ]);
  const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
  const rejected = [res1, res2].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, 'APPROVAL_ALREADY_ACTED');

  // If OW won level 1 (override), test distinct approver by having OW also attempt level 2 (must fail!)
  const winnerActorId = fulfilled[0] === res1 ? users.PM.id : users.OW.id;
  if (winnerActorId === users.OW.id) {
    await assert.rejects(
      () =>
        prisma.$transaction((tx) =>
          actOnApproval(tx, {
            entityType: 'TEST_ENTITY',
            entityId: docId,
            action: 'APPROVE',
            actorUserId: users.OW.id,
          })
        ),
      (err) => err instanceof AppError && err.code === 'MAKER_CHECKER_VIOLATION'
    );
  }

  // Simulate onApproved rollback when level 2 throws PERIOD_LOCKED
  failOnApprove = true;
  const level2Actor = users.AC.id;
  await assert.rejects(
    () =>
      prisma.$transaction((tx) =>
        actOnApproval(tx, {
          entityType: 'TEST_ENTITY',
          entityId: docId,
          action: 'APPROVE',
          actorUserId: level2Actor,
        })
      ),
    (err) => err instanceof AppError && err.code === 'PERIOD_LOCKED'
  );

  // Verify rollback left NO SHOULD_ROLLBACK event and round 2 is still PENDING
  const rollbackEvents = await prisma.domainEvent.findMany({ where: { type: 'SHOULD_ROLLBACK' } });
  assert.equal(rollbackEvents.length, 0);

  // Now allow level 2 approval to succeed (using OW override if AC wasn't prior, or AC)
  failOnApprove = false;
  const finalRes = await prisma.$transaction((tx) =>
    actOnApproval(tx, {
      entityType: 'TEST_ENTITY',
      entityId: docId,
      action: 'APPROVE',
      actorUserId: users.OW.id !== winnerActorId ? users.OW.id : users.AC.id,
      comment: 'Verified all lines',
    })
  );
  assert.equal(finalRes.outcome, 'APPROVED');

  // Append-only trigger prevents UPDATE/DELETE on approval_actions
  const history = await getApprovalHistoryForEntity('TEST_ENTITY', docId);
  assert.equal(history.length, 2);
  const firstActionId = history[0].actions[0].id;
  await assert.rejects(() =>
    prisma.$executeRaw`UPDATE "approval_actions" SET "comment" = 'tampered' WHERE "id" = ${firstActionId}::uuid`
  );
  await assert.rejects(() =>
    prisma.$executeRaw`DELETE FROM "approval_actions" WHERE "id" = ${firstActionId}::uuid`
  );
});
