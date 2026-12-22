const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { toDecimal, formatMoney } = require('../../utils/money');
const { logActivity } = require('../activity.service');

const POLICY_INCLUDE = {
  levels: {
    orderBy: { levelNo: 'asc' },
    include: {
      approverRole: { select: { id: true, code: true, name: true } },
    },
  },
};

function serializePolicy(policy) {
  if (!policy) return null;
  return {
    id: policy.id,
    entityType: policy.entityType,
    name: policy.name,
    minAmount: formatMoney(policy.minAmount),
    maxAmount: policy.maxAmount !== null && policy.maxAmount !== undefined ? formatMoney(policy.maxAmount) : null,
    isActive: policy.isActive,
    autoApprove: Boolean(policy.autoApprove),
    priority: policy.priority,
    version: policy.version,
    levels: (policy.levels || []).map((lvl) => ({
      id: lvl.id,
      levelNo: lvl.levelNo,
      approverRoleId: lvl.approverRoleId,
      approverRoleCode: lvl.approverRole?.code || null,
      approverRoleName: lvl.approverRole?.name || null,
      requireDistinctApprover: lvl.requireDistinctApprover,
    })),
    createdAt: policy.createdAt,
    updatedAt: policy.updatedAt,
  };
}

async function resolvePolicyLevels(tx, levels, autoApprove = false) {
  if (autoApprove) {
    if (Array.isArray(levels) && levels.length > 0) {
      throw new AppError('VALIDATION_ERROR', 'Auto-approve policies must not define approval levels', [
        { field: 'levels', message: 'Omit or pass empty levels when autoApprove is true' },
      ]);
    }
    return [];
  }

  if (!Array.isArray(levels) || levels.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one approval level is required', [
      { field: 'levels', message: 'Provide at least 1 approval level' },
    ]);
  }

  const allRoles = await tx.role.findMany({ select: { id: true, code: true, name: true } });
  const byId = new Map(allRoles.map((r) => [r.id, r]));
  const byCode = new Map(allRoles.map((r) => [r.code.toUpperCase(), r]));

  const resolved = [];
  const seenLevels = new Set();

  for (let i = 0; i < levels.length; i += 1) {
    const raw = levels[i];
    const levelNo = raw.levelNo !== undefined ? Number(raw.levelNo) : i + 1;
    if (seenLevels.has(levelNo)) {
      throw new AppError('VALIDATION_ERROR', `Duplicate levelNo ${levelNo}`, [
        { field: `levels.${i}.levelNo`, message: 'Duplicate levelNo' },
      ]);
    }
    seenLevels.add(levelNo);

    const role = raw.approverRoleId
      ? byId.get(raw.approverRoleId)
      : raw.approverRoleCode
        ? byCode.get(String(raw.approverRoleCode).toUpperCase())
        : null;

    if (!role) {
      throw new AppError('VALIDATION_ERROR', `Level ${levelNo}: invalid approverRole`, [
        { field: `levels.${i}.approverRoleId`, message: 'Valid approver role ID or code required' },
      ]);
    }

    resolved.push({
      levelNo,
      approverRoleId: role.id,
      requireDistinctApprover: raw.requireDistinctApprover !== undefined ? Boolean(raw.requireDistinctApprover) : true,
    });
  }

  resolved.sort((a, b) => a.levelNo - b.levelNo);
  resolved.forEach((lvl, idx) => {
    if (lvl.levelNo !== idx + 1) {
      throw new AppError('VALIDATION_ERROR', 'Approval level numbers must be sequential starting at 1', [
        { field: 'levels', message: 'Levels must be numbered 1, 2, 3...' },
      ]);
    }
  });

  return resolved;
}

async function assertNoRangeOverlap(tx, { entityType, minAmount, maxAmount, excludeId = null }) {
  const minD = toDecimal(minAmount);
  const maxD = maxAmount !== null && maxAmount !== undefined ? toDecimal(maxAmount) : null;

  if (minD.isNegative()) {
    throw new AppError('VALIDATION_ERROR', 'minAmount cannot be negative', [
      { field: 'minAmount', message: 'Must be >= 0' },
    ]);
  }
  if (maxD !== null && !maxD.gt(minD)) {
    throw new AppError('VALIDATION_ERROR', 'maxAmount must be strictly greater than minAmount', [
      { field: 'maxAmount', message: 'Must be > minAmount' },
    ]);
  }

  const others = await tx.approvalPolicy.findMany({
    where: {
      entityType,
      isActive: true,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });

  for (const other of others) {
    const oMin = toDecimal(other.minAmount);
    const oMax = other.maxAmount !== null && other.maxAmount !== undefined ? toDecimal(other.maxAmount) : null;

    // Two intervals [minD, maxD] and [oMin, oMax] overlap iff minD <= oMax && oMin <= maxD
    const minLessEqOtherMax = oMax === null || minD.lte(oMax);
    const otherMinLessEqMax = maxD === null || oMin.lte(maxD);

    if (minLessEqOtherMax && otherMinLessEqMax) {
      throw new AppError(
        'CONFLICT',
        `Amount range overlaps with active policy "${other.name}" (${formatMoney(oMin)} to ${oMax ? formatMoney(oMax) : 'unlimited'})`,
        [{ field: 'minAmount', message: 'Range overlaps an existing active policy for this entityType' }]
      );
    }
  }
}

async function listPolicies({ entityType = null, isActive = null } = {}) {
  const where = {};
  if (entityType) where.entityType = entityType;
  if (isActive !== null && isActive !== undefined) {
    where.isActive = isActive === true || isActive === 'true';
  }

  const rows = await prisma.approvalPolicy.findMany({
    where,
    include: POLICY_INCLUDE,
    orderBy: [{ entityType: 'asc' }, { priority: 'asc' }, { minAmount: 'asc' }],
  });
  return rows.map(serializePolicy);
}

async function createPolicy(data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const autoApprove = Boolean(data.autoApprove);
    const resolvedLevels = await resolvePolicyLevels(tx, data.levels, autoApprove);
    const isActive = data.isActive !== undefined ? Boolean(data.isActive) : true;
    const maxAmt = data.maxAmount !== undefined && data.maxAmount !== null && data.maxAmount !== ''
      ? formatMoney(data.maxAmount)
      : null;

    if (isActive) {
      await assertNoRangeOverlap(tx, {
        entityType: data.entityType,
        minAmount: data.minAmount,
        maxAmount: maxAmt,
      });
    }

    const created = await tx.approvalPolicy.create({
      data: {
        entityType: data.entityType,
        name: data.name.trim(),
        minAmount: formatMoney(data.minAmount),
        maxAmount: maxAmt,
        isActive,
        autoApprove,
        priority: data.priority ?? 100,
        createdById: actorUserId,
        updatedById: actorUserId,
        levels: {
          create: resolvedLevels,
        },
      },
      include: POLICY_INCLUDE,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'APPROVAL_POLICY_CREATED',
      entityType: 'approval_policy',
      entityId: created.id,
      after: serializePolicy(created),
      ip,
      requestId,
    });

    return serializePolicy(created);
  });
}

async function updatePolicy(id, data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.approvalPolicy.findUnique({
      where: { id },
      include: POLICY_INCLUDE,
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Approval policy not found');
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('VERSION_CONFLICT', 'Approval policy was modified concurrently. Please refresh.');
    }

    const nextMin = data.minAmount !== undefined ? formatMoney(data.minAmount) : formatMoney(existing.minAmount);
    let nextMax = existing.maxAmount !== null ? formatMoney(existing.maxAmount) : null;
    if (data.maxAmount !== undefined) {
      nextMax = data.maxAmount !== null && data.maxAmount !== '' ? formatMoney(data.maxAmount) : null;
    }
    const nextIsActive = data.isActive !== undefined ? Boolean(data.isActive) : existing.isActive;
    const nextAutoApprove = data.autoApprove !== undefined ? Boolean(data.autoApprove) : Boolean(existing.autoApprove);

    if (nextIsActive) {
      await assertNoRangeOverlap(tx, {
        entityType: existing.entityType,
        minAmount: nextMin,
        maxAmount: nextMax,
        excludeId: existing.id,
      });
    }

    let resolvedLevels = null;
    if (data.levels !== undefined || nextAutoApprove !== Boolean(existing.autoApprove)) {
      resolvedLevels = await resolvePolicyLevels(
        tx,
        data.levels !== undefined ? data.levels : existing.levels,
        nextAutoApprove
      );
      await tx.approvalPolicyLevel.deleteMany({ where: { policyId: id } });
    }

    const updated = await tx.approvalPolicy.update({
      where: { id },
      data: {
        name: data.name !== undefined ? data.name.trim() : existing.name,
        minAmount: nextMin,
        maxAmount: nextMax,
        isActive: nextIsActive,
        autoApprove: nextAutoApprove,
        priority: data.priority !== undefined ? data.priority : existing.priority,
        version: { increment: 1 },
        updatedById: actorUserId,
        ...(resolvedLevels ? { levels: { create: resolvedLevels } } : {}),
      },
      include: POLICY_INCLUDE,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'APPROVAL_POLICY_UPDATED',
      entityType: 'approval_policy',
      entityId: updated.id,
      before: serializePolicy(existing),
      after: serializePolicy(updated),
      ip,
      requestId,
    });

    return serializePolicy(updated);
  });
}

async function deactivatePolicy(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.approvalPolicy.findUnique({
      where: { id },
      include: POLICY_INCLUDE,
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Approval policy not found');
    }

    const updated = await tx.approvalPolicy.update({
      where: { id },
      data: {
        isActive: false,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: POLICY_INCLUDE,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'APPROVAL_POLICY_DEACTIVATED',
      entityType: 'approval_policy',
      entityId: updated.id,
      before: serializePolicy(existing),
      after: serializePolicy(updated),
      ip,
      requestId,
    });

    return serializePolicy(updated);
  });
}

async function deletePolicy(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.approvalPolicy.findUnique({
      where: { id },
      include: POLICY_INCLUDE,
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Approval policy not found');
    }

    const usedCount = await tx.approvalRequest.count({ where: { policyId: id } });
    if (usedCount > 0) {
      throw new AppError(
        'CONFLICT',
        `This rule has already been used by ${usedCount} past approval(s) and cannot be deleted from the database. Turn it off instead.`
      );
    }

    await tx.approvalPolicyLevel.deleteMany({ where: { policyId: id } });
    await tx.approvalPolicy.delete({ where: { id } });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'APPROVAL_POLICY_DELETED',
      entityType: 'approval_policy',
      entityId: id,
      before: serializePolicy(existing),
      after: null,
      ip,
      requestId,
    });

    return { id, deleted: true };
  });
}

async function findMatchingPolicy(tx, entityType, amount) {
  const amtStr = formatMoney(amount);
  const policies = await tx.approvalPolicy.findMany({
    where: {
      entityType,
      isActive: true,
      minAmount: { lte: amtStr },
      OR: [
        { maxAmount: null },
        { maxAmount: { gte: amtStr } },
      ],
    },
    include: POLICY_INCLUDE,
    orderBy: [{ priority: 'asc' }, { minAmount: 'asc' }],
  });

  if (policies.length === 0) {
    throw new AppError(
      'NO_APPROVAL_POLICY',
      `No active approval policy matches ${entityType} amount ₹${amtStr}`,
      [{ field: 'amount', message: `No approval policy covers amount ${amtStr}` }]
    );
  }

  return policies[0];
}

module.exports = {
  listPolicies,
  createPolicy,
  updatePolicy,
  deactivatePolicy,
  deletePolicy,
  findMatchingPolicy,
  serializePolicy,
};
