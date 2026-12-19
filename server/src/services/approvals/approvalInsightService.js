const Decimal = require('decimal.js');
const { prisma } = require('../../lib/prisma');
const { getSettings } = require('../settings.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { formatMoney } = require('../../utils/money');

const ALL_APPROVAL_ENTITY_TYPES = [
  'PURCHASE',
  'PURCHASE_RETURN',
  'STOCK_ADJUSTMENT',
  'SALES_INVOICE',
  'SALES_RETURN',
  'CREDIT_NOTE',
  'RECEIPT',
  'PAYMENT',
  'EXPENSE',
];

async function getOverview() {
  const policies = await prisma.approvalPolicy.findMany({
    include: {
      levels: {
        orderBy: { levelNo: 'asc' },
        include: { approverRole: { select: { id: true, code: true, name: true } } },
      },
    },
    orderBy: [{ entityType: 'asc' }, { minAmount: 'asc' }, { priority: 'asc' }],
  });

  const byEntityType = {};
  const gaps = [];

  for (const entityType of ALL_APPROVAL_ENTITY_TYPES) {
    const entityPolicies = policies.filter((p) => p.entityType === entityType);
    const active = entityPolicies.filter((p) => p.isActive);

    byEntityType[entityType] = entityPolicies.map((p) => ({
      id: p.id,
      name: p.name,
      minAmount: formatMoney(p.minAmount),
      maxAmount: p.maxAmount !== null ? formatMoney(p.maxAmount) : null,
      isActive: p.isActive,
      autoApprove: p.autoApprove,
      priority: p.priority,
      version: p.version,
      levels: p.levels.map((l) => ({
        levelNo: l.levelNo,
        approverRoleId: l.approverRoleId,
        approverRoleCode: l.approverRole?.code || null,
        approverRoleName: l.approverRole?.name || null,
        requireDistinctApprover: l.requireDistinctApprover,
      })),
    }));

    if (active.length === 0) {
      gaps.push({
        entityType,
        type: 'MISSING_POLICY',
        message: `No active approval policy configured for ${entityType}.`,
      });
      continue;
    }

    // Check coverage gaps & overlaps across active policies sorted by minAmount
    const sorted = [...active].sort((a, b) => new Decimal(a.minAmount).cmp(new Decimal(b.minAmount)));
    if (new Decimal(sorted[0].minAmount).gt(0)) {
      gaps.push({
        entityType,
        type: 'RANGE_GAP',
        from: '0.00',
        to: formatMoney(sorted[0].minAmount),
        message: `${entityType} has no active policy covering amounts below ${formatMoney(sorted[0].minAmount)}.`,
      });
    }

    let coveredMax = sorted[0].maxAmount !== null ? new Decimal(sorted[0].maxAmount) : null;
    for (let i = 1; i < sorted.length; i += 1) {
      const currMin = new Decimal(sorted[i].minAmount);
      const currMax = sorted[i].maxAmount !== null ? new Decimal(sorted[i].maxAmount) : null;

      if (coveredMax === null) {
        gaps.push({
          entityType,
          type: 'OVERLAP',
          message: `${entityType} has overlapping policy "${sorted[i].name}" after an open-ended range.`,
        });
      } else if (currMin.lte(coveredMax)) {
        gaps.push({
          entityType,
          type: 'OVERLAP',
          from: formatMoney(currMin),
          to: formatMoney(coveredMax),
          message: `${entityType} has overlapping active policies around ${formatMoney(currMin)}.`,
        });
      } else if (currMin.gt(coveredMax.plus('0.01'))) {
        gaps.push({
          entityType,
          type: 'RANGE_GAP',
          from: formatMoney(coveredMax),
          to: formatMoney(currMin),
          message: `${entityType} has an uncovered gap between ${formatMoney(coveredMax)} and ${formatMoney(currMin)}.`,
        });
      }

      if (currMax === null) {
        coveredMax = null;
      } else if (coveredMax !== null && currMax.gt(coveredMax)) {
        coveredMax = currMax;
      }
    }

    if (coveredMax !== null) {
      gaps.push({
        entityType,
        type: 'OPEN_ENDED_MISSING',
        from: formatMoney(coveredMax),
        message: `${entityType} has no active policy covering amounts above ${formatMoney(coveredMax)}.`,
      });
    }
  }

  return {
    entityTypes: ALL_APPROVAL_ENTITY_TYPES,
    policies: byEntityType,
    gaps,
  };
}

function summarizeRequests(requests, nowMs) {
  const byTypeMap = new Map();
  let totalCount = 0;
  let totalAmount = new Decimal(0);
  let oldestRequestedAt = null;

  for (const r of requests) {
    totalCount += 1;
    const amt = new Decimal(r.amountAtSubmit || 0);
    totalAmount = totalAmount.plus(amt);
    if (!oldestRequestedAt || r.requestedAt < oldestRequestedAt) {
      oldestRequestedAt = r.requestedAt;
    }

    const curr = byTypeMap.get(r.entityType) || {
      entityType: r.entityType,
      count: 0,
      totalAmount: new Decimal(0),
      oldestRequestedAt: null,
    };
    curr.count += 1;
    curr.totalAmount = curr.totalAmount.plus(amt);
    if (!curr.oldestRequestedAt || r.requestedAt < curr.oldestRequestedAt) {
      curr.oldestRequestedAt = r.requestedAt;
    }
    byTypeMap.set(r.entityType, curr);
  }

  const byEntityType = [...byTypeMap.values()].map((item) => ({
    entityType: item.entityType,
    count: item.count,
    totalAmount: formatMoney(item.totalAmount),
    oldestRequestedAt: item.oldestRequestedAt ? item.oldestRequestedAt.toISOString() : null,
    oldestWaitingHours: item.oldestRequestedAt
      ? Math.max(0, Math.floor((nowMs - item.oldestRequestedAt.getTime()) / (60 * 60 * 1000)))
      : 0,
  }));

  return {
    totalCount,
    totalAmount: formatMoney(totalAmount),
    oldestRequestedAt: oldestRequestedAt ? oldestRequestedAt.toISOString() : null,
    oldestWaitingHours: oldestRequestedAt
      ? Math.max(0, Math.floor((nowMs - oldestRequestedAt.getTime()) / (60 * 60 * 1000)))
      : 0,
    byEntityType,
  };
}

async function getPendingSummary(user) {
  const nowMs = Date.now();
  const isOwner = user.roleCode === 'OW';

  const pendingRequests = await prisma.approvalRequest.findMany({
    where: { status: 'PENDING' },
    include: {
      steps: {
        where: { status: 'PENDING' },
        select: { levelNo: true, approverRoleId: true },
      },
    },
  });

  // Items caller can act on right now (matching their roleId on currentLevelNo, or Owner override)
  const myItems = pendingRequests.filter((r) => {
    const activeStep = r.steps.find((s) => s.levelNo === r.currentLevelNo);
    if (!activeStep) return false;
    return isOwner || activeStep.approverRoleId === user.roleId;
  });

  const result = {
    mine: summarizeRequests(myItems, nowMs),
  };

  if (isOwner) {
    result.company = summarizeRequests(pendingRequests, nowMs);
  }

  return result;
}

/**
 * Hourly idempotent reminder & escalation job.
 * Emits APPROVAL_REMINDER once per reminderHours interval per level,
 * and APPROVAL_ESCALATED once after escalateHours.
 * Never approves or alters any business document.
 */
async function runApprovalReminders() {
  const settings = await getSettings();
  const reminderHours = Number(settings.approval?.reminderHours || 24);
  const escalateHours = Number(settings.approval?.escalateHours || 72);
  const nowMs = Date.now();

  const pending = await prisma.approvalRequest.findMany({
    where: { status: 'PENDING' },
    include: {
      steps: {
        orderBy: { levelNo: 'asc' },
        include: { approverRole: { select: { id: true, code: true } } },
      },
    },
  });

  let remindersSent = 0;
  let escalationsSent = 0;

  for (const req of pending) {
    const levelNo = req.currentLevelNo || 1;
    const activeStep = req.steps.find((s) => s.levelNo === levelNo && s.status === 'PENDING');
    if (!activeStep) continue;

    // Waiting time at current level (from previous step action if any, else requestedAt)
    const prevStep = req.steps.find((s) => s.levelNo === levelNo - 1);
    const waitingSince = prevStep?.actedAt || req.requestedAt;
    const hoursWaiting = Math.floor((nowMs - waitingSince.getTime()) / (60 * 60 * 1000));

    if (hoursWaiting >= reminderHours) {
      const intervalIndex = Math.floor(hoursWaiting / reminderHours);
      try {
        await prisma.$transaction(async (tx) => {
          await tx.approvalReminderLog.create({
            data: {
              requestId: req.id,
              levelNo,
              kind: 'REMINDER',
              intervalIndex,
            },
          });
          await emitDomainEvent(tx, {
            type: DOMAIN_EVENT_TYPES.APPROVAL_REMINDER,
            entityType: req.entityType,
            entityId: req.entityId,
            payload: {
              requestId: req.id,
              entityType: req.entityType,
              entityNumber: `${req.entityType} #${req.entityId.slice(0, 8)}`,
              levelNo,
              approverRoleId: activeStep.approverRoleId,
              approverRoleCode: activeStep.approverRole?.code || null,
              hoursWaiting,
              amount: formatMoney(req.amountAtSubmit),
            },
          });
        });
        remindersSent += 1;
      } catch (err) {
        // Unique constraint collision means already sent for this interval (safe idempotent)
        if (err?.code !== 'P2002') throw err;
      }
    }

    if (hoursWaiting >= escalateHours) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.approvalReminderLog.create({
            data: {
              requestId: req.id,
              levelNo,
              kind: 'ESCALATED',
              intervalIndex: 1,
            },
          });
          await emitDomainEvent(tx, {
            type: DOMAIN_EVENT_TYPES.APPROVAL_ESCALATED,
            entityType: req.entityType,
            entityId: req.entityId,
            payload: {
              requestId: req.id,
              entityType: req.entityType,
              entityNumber: `${req.entityType} #${req.entityId.slice(0, 8)}`,
              levelNo,
              hoursWaiting,
              amount: formatMoney(req.amountAtSubmit),
            },
          });
        });
        escalationsSent += 1;
      } catch (err) {
        if (err?.code !== 'P2002') throw err;
      }
    }
  }

  return { checked: pending.length, remindersSent, escalationsSent };
}

module.exports = {
  ALL_APPROVAL_ENTITY_TYPES,
  getOverview,
  getPendingSummary,
  runApprovalReminders,
};
