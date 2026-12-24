const { prisma, pool } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatMoney } = require('../../utils/money');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent } = require('../domainEvent.service');
const { getPermissionsForRole } = require('../../middlewares/requirePermission');
const { findMatchingPolicy } = require('./approvalPolicyService');

const entityHandlers = new Map();
const postApprovalHooks = new Map();

/**
 * Registers callbacks and permission/summary resolvers for an entityType
 * (e.g. 'PURCHASE', 'PURCHASE_RETURN', 'STOCK_ADJUSTMENT', and future M6 entities).
 */
function registerApprovalHandler(entityType, handler) {
  entityHandlers.set(entityType, handler);
}

/**
 * Registers additional in-transaction listeners executed right after handler.onApproved succeeds.
 */
function registerPostApprovalHook(entityType, fn) {
  if (typeof fn !== 'function') return;
  if (!postApprovalHooks.has(entityType)) {
    postApprovalHooks.set(entityType, []);
  }
  postApprovalHooks.get(entityType).push(fn);
}

function getApprovalHandler(entityType) {
  return entityHandlers.get(entityType) || {};
}

const REQUEST_INCLUDE = {
  policy: { select: { id: true, name: true, minAmount: true, maxAmount: true } },
  requestedBy: { select: { id: true, userCode: true, name: true } },
  steps: {
    orderBy: { levelNo: 'asc' },
    include: {
      approverRole: { select: { id: true, code: true, name: true } },
      actedBy: { select: { id: true, userCode: true, name: true } },
    },
  },
  actions: {
    orderBy: { createdAt: 'asc' },
    include: {
      actor: { select: { id: true, userCode: true, name: true } },
    },
  },
};

function serializeApprovalRequest(reqRow) {
  if (!reqRow) return null;
  return {
    id: reqRow.id,
    entityType: reqRow.entityType,
    entityId: reqRow.entityId,
    policyId: reqRow.policyId,
    policyName: reqRow.policy?.name || null,
    roundNo: reqRow.roundNo,
    amountAtSubmit: formatMoney(reqRow.amountAtSubmit),
    status: reqRow.status,
    currentLevelNo: reqRow.currentLevelNo,
    requestedById: reqRow.requestedById,
    requestedBy: reqRow.requestedBy || null,
    requestedAt: reqRow.requestedAt,
    completedAt: reqRow.completedAt,
    steps: (reqRow.steps || []).map((s) => ({
      id: s.id,
      levelNo: s.levelNo,
      approverRoleId: s.approverRoleId,
      approverRoleCode: s.approverRole?.code || null,
      approverRoleName: s.approverRole?.name || null,
      requireDistinctApprover: s.requireDistinctApprover,
      status: s.status,
      actedById: s.actedById,
      actedBy: s.actedBy || null,
      actedAt: s.actedAt,
      comment: s.comment,
      isOwnerOverride: s.isOwnerOverride,
    })),
    actions: (reqRow.actions || []).map((a) => ({
      id: a.id,
      stepId: a.stepId,
      action: a.action,
      actorId: a.actorId,
      actor: a.actor || null,
      comment: a.comment,
      isOwnerOverride: a.isOwnerOverride,
      createdAt: a.createdAt,
    })),
  };
}

async function isOwnerOverrideEnabled(tx) {
  const row = await tx.appSetting.findUnique({ where: { key: 'approval' } });
  if (row && row.value && typeof row.value.ownerCanOverride === 'boolean') {
    return row.value.ownerCanOverride;
  }
  return true;
}

async function isSuperAdminOnlyMode(tx) {
  const row = await tx.appSetting.findUnique({ where: { key: 'operations' } });
  return Boolean(row?.value?.superAdminOnlyMode);
}

/**
 * Generic submit entry point inside caller transaction.
 */
async function submitForApproval(
  tx,
  {
    entityType,
    entityId,
    amount,
    requestedById,
    voucherNumber = null,
    eventPrefix = null,
    extraEventPayload = {},
    comment = null,
  },
  context = {}
) {
  const existingPending = await tx.approvalRequest.findFirst({
    where: { entityType, entityId, status: 'PENDING' },
  });
  if (existingPending) {
    throw new AppError('INVALID_STATE_TRANSITION', `${entityType} already has a pending approval request`);
  }

  const superAdminOnly = await isSuperAdminOnlyMode(tx);
  let requesterIsOwner = false;
  if (superAdminOnly && requestedById) {
    const requester = await tx.user.findUnique({
      where: { id: requestedById },
      select: { role: { select: { code: true } } },
    });
    requesterIsOwner = requester?.role?.code === 'OW';
  }

  let policy = null;
  if (!requesterIsOwner) {
    try {
      policy = await findMatchingPolicy(tx, entityType, amount);
    } catch (err) {
      if (err.code !== 'NO_APPROVAL_POLICY') throw err;
    }
  }

  // No active approval policy matches this amount OR Super Admin Only mode (self-approved by OW) -> auto-approve directly
  if (!policy) {
    const autoComment = requesterIsOwner
      ? 'Auto-approved (Super Admin Only mode)'
      : 'Auto-approved (no active approval rule configured)';
    const handler = getApprovalHandler(entityType);
    let callbackResult = null;
    if (typeof handler.onApproved === 'function') {
      callbackResult = await handler.onApproved(
        tx,
        {
          entityId,
          request: null,
          actorUserId: requestedById,
          comment: autoComment,
          isOwnerOverride: requesterIsOwner,
          isAutoApproved: true,
        },
        context
      );
    }

    const hooks = postApprovalHooks.get(entityType) || [];
    for (const hook of hooks) {
      await hook(
        tx,
        {
          entityId,
          request: null,
          actorUserId: requestedById,
          comment: autoComment,
          isOwnerOverride: requesterIsOwner,
          isAutoApproved: true,
          callbackResult,
        },
        context
      );
    }

    await logActivity(tx, {
      userId: requestedById,
      action: 'APPROVAL_AUTO_APPROVED',
      entityType: entityType.toLowerCase(),
      entityId,
      after: {
        policyId: null,
        policyName: null,
        reason: requesterIsOwner ? 'SUPER_ADMIN_ONLY_MODE' : 'NO_APPROVAL_POLICY',
        comment: autoComment,
      },
      ip: context.ip || null,
      requestId: context.requestId || null,
    });

    if (eventPrefix) {
      await emitDomainEvent(tx, {
        type: `${eventPrefix}_SUBMITTED`,
        entityType,
        entityId,
        payload: {
          requestId: null,
          voucherNumber: callbackResult?.voucherNumber || callbackResult?.receiptNumber || callbackResult?.invoiceNumber || voucherNumber,
          amount: formatMoney(amount),
          requestedById,
          autoApproved: true,
          ...extraEventPayload,
        },
      });
      await emitDomainEvent(tx, {
        type: `${eventPrefix}_APPROVED`,
        entityType,
        entityId,
        payload: {
          requestId: null,
          voucherNumber: callbackResult?.voucherNumber || callbackResult?.receiptNumber || callbackResult?.invoiceNumber || voucherNumber,
          amount: formatMoney(amount),
          approvedById: null,
          autoApproved: true,
          ...extraEventPayload,
        },
      });
    }

    return {
      id: null,
      entityType,
      entityId,
      policyId: null,
      policyName: null,
      status: 'APPROVED',
      amountAtSubmit: formatMoney(amount),
      currentLevelNo: null,
      requestedById,
      completedAt: new Date(),
      steps: [],
      actions: [],
      autoApproved: true,
      callbackResult,
    };
  }

  const isAutoApprove = Boolean(policy.autoApprove) && (!policy.levels || policy.levels.length === 0);
  if (!isAutoApprove && (!policy.levels || policy.levels.length === 0)) {
    throw new AppError('NO_APPROVAL_POLICY', `Matched policy "${policy.name}" has no approval levels`);
  }

  const lastRound = await tx.approvalRequest.findFirst({
    where: { entityType, entityId },
    orderBy: { roundNo: 'desc' },
    select: { roundNo: true },
  });
  const roundNo = (lastRound?.roundNo || 0) + 1;
  const now = new Date();

  const request = await tx.approvalRequest.create({
    data: {
      entityType,
      entityId,
      policyId: policy.id,
      roundNo,
      amountAtSubmit: formatMoney(amount),
      status: isAutoApprove ? 'APPROVED' : 'PENDING',
      currentLevelNo: isAutoApprove ? null : policy.levels[0].levelNo,
      requestedById,
      ...(isAutoApprove ? { completedAt: now } : {}),
      ...(!isAutoApprove
        ? {
            steps: {
              create: policy.levels.map((lvl, idx) => ({
                levelNo: lvl.levelNo,
                approverRoleId: lvl.approverRoleId,
                requireDistinctApprover: lvl.requireDistinctApprover,
                status: idx === 0 ? 'PENDING' : 'WAITING',
              })),
            },
          }
        : {}),
    },
    include: REQUEST_INCLUDE,
  });

  await tx.approvalAction.create({
    data: {
      requestId: request.id,
      stepId: request.steps[0]?.id || null,
      action: 'SUBMIT',
      actorId: requestedById,
      comment: comment || `Submitted round ${roundNo}`,
    },
  });

  await logActivity(tx, {
    userId: requestedById,
    action: 'APPROVAL_SUBMITTED',
    entityType: entityType.toLowerCase(),
    entityId,
    after: {
      requestId: request.id,
      roundNo,
      policyId: policy.id,
      policyName: policy.name,
      autoApprove: isAutoApprove,
      amountAtSubmit: formatMoney(amount),
    },
    ip: context.ip || null,
    requestId: context.requestId || null,
  });

  if (eventPrefix) {
    await emitDomainEvent(tx, {
      type: `${eventPrefix}_SUBMITTED`,
      entityType,
      entityId,
      payload: {
        requestId: request.id,
        roundNo,
        voucherNumber,
        amount: formatMoney(amount),
        requestedById,
        autoApproved: isAutoApprove,
        ...extraEventPayload,
      },
    });
  }

  if (isAutoApprove) {
    const autoComment = `Auto-approved per policy "${policy.name}"`;
    await tx.approvalAction.create({
      data: {
        requestId: request.id,
        stepId: null,
        action: 'AUTO_APPROVED',
        actorId: null,
        comment: autoComment,
      },
    });

    const handler = getApprovalHandler(entityType);
    let callbackResult = null;
    if (typeof handler.onApproved === 'function') {
      callbackResult = await handler.onApproved(
        tx,
        {
          entityId,
          request,
          actorUserId: requestedById,
          comment: autoComment,
          isOwnerOverride: false,
          isAutoApproved: true,
        },
        context
      );
    }

    const hooks = postApprovalHooks.get(entityType) || [];
    for (const hook of hooks) {
      await hook(
        tx,
        {
          entityId,
          request,
          actorUserId: requestedById,
          comment: autoComment,
          isOwnerOverride: false,
          isAutoApproved: true,
          callbackResult,
        },
        context
      );
    }

    await logActivity(tx, {
      userId: requestedById,
      action: 'APPROVAL_AUTO_APPROVED',
      entityType: entityType.toLowerCase(),
      entityId,
      after: {
        requestId: request.id,
        roundNo,
        policyId: policy.id,
        policyName: policy.name,
        comment: autoComment,
      },
      ip: context.ip || null,
      requestId: context.requestId || null,
    });

    if (eventPrefix) {
      await emitDomainEvent(tx, {
        type: `${eventPrefix}_APPROVED`,
        entityType,
        entityId,
        payload: {
          requestId: request.id,
          roundNo,
          voucherNumber: callbackResult?.voucherNumber || callbackResult?.receiptNumber || callbackResult?.invoiceNumber || voucherNumber,
          amount: formatMoney(amount),
          approvedById: null,
          autoApproved: true,
          ...extraEventPayload,
        },
      });
    }

    const completedReq = await tx.approvalRequest.findUnique({
      where: { id: request.id },
      include: REQUEST_INCLUDE,
    });
    return {
      ...serializeApprovalRequest(completedReq),
      autoApproved: true,
      callbackResult,
    };
  }

  if (eventPrefix) {
    const firstStep = request.steps[0];
    if (firstStep) {
      await emitDomainEvent(tx, {
        type: `${eventPrefix}_APPROVAL_PENDING`,
        entityType,
        entityId,
        payload: {
          requestId: request.id,
          roundNo,
          levelNo: firstStep.levelNo,
          approverRoleId: firstStep.approverRoleId,
          approverRoleCode: firstStep.approverRole?.code || null,
          voucherNumber,
          amount: formatMoney(amount),
          ...extraEventPayload,
        },
      });
    }
  }

  return serializeApprovalRequest(request);
}

/**
 * Generic APPROVE / REJECT / RETURN handler inside caller transaction with row-level FOR UPDATE locking.
 */
async function actOnApproval(
  tx,
  {
    entityType,
    entityId,
    action,
    actorUserId,
    comment = null,
    entityCreatorId = null,
    voucherNumber = null,
    eventPrefix = null,
    extraEventPayload = {},
  },
  context = {}
) {
  const normalizedAction = String(action || '').toUpperCase();
  if (!['APPROVE', 'REJECT', 'RETURN'].includes(normalizedAction)) {
    throw new AppError('VALIDATION_ERROR', `Invalid approval action "${action}"`);
  }

  const trimmedComment = typeof comment === 'string' ? comment.trim() : '';
  if ((normalizedAction === 'REJECT' || normalizedAction === 'RETURN') && trimmedComment.length < 3) {
    throw new AppError(
      'VALIDATION_ERROR',
      `A comment (minimum 3 characters) is required when ${normalizedAction.toLowerCase()}ing`,
      [{ field: 'comment', message: 'Comment (min 3 chars) is required' }]
    );
  }

  // Lock the active pending approval request directly in one round-trip to serialize concurrent actors
  const lockedReqRows = await tx.$queryRaw`
    SELECT "id", "status", "current_level_no"
    FROM "approval_requests"
    WHERE "entity_type" = ${entityType}
      AND "entity_id" = ${entityId}::uuid
      AND "status" = 'PENDING'
    FOR UPDATE
  `;

  if (!lockedReqRows || lockedReqRows.length === 0) {
    throw new AppError('APPROVAL_ALREADY_ACTED', `No active pending approval request for this ${entityType}`);
  }

  const requestId = lockedReqRows[0].id;
  const targetLevelNo = lockedReqRows[0].current_level_no;
  const expectedLevel = context.expectedLevelNo ?? targetLevelNo;
  if (targetLevelNo !== expectedLevel) {
    throw new AppError(
      'APPROVAL_ALREADY_ACTED',
      `Approval level ${expectedLevel} has already been acted on`
    );
  }

  const request = await tx.approvalRequest.findUnique({
    where: { id: requestId },
    include: REQUEST_INCLUDE,
  });
  const currentStep = request.steps.find((s) => s.levelNo === request.currentLevelNo);
  if (!currentStep || currentStep.status !== 'PENDING') {
    throw new AppError('APPROVAL_ALREADY_ACTED', 'Approval step is no longer pending');
  }

  // 1. Check actor & Super Admin Only mode (when ON, OW may self-approve)
  const superAdminOnly = await isSuperAdminOnlyMode(tx);
  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    include: { role: { select: { id: true, code: true, name: true } } },
  });
  if (!actor || !actor.isActive) {
    throw new AppError('UNAUTHENTICATED', 'Actor account is inactive or not found');
  }
  const canSelfApprove = superAdminOnly && actor.role.code === 'OW';
  const isSelfApprovalAction =
    actorUserId === request.requestedById ||
    (entityCreatorId && actorUserId === entityCreatorId);

  // Maker-Checker rule (bypassed only for OW when Super Admin Only mode is enabled, ALWAYS logged)
  if (!canSelfApprove && isSelfApprovalAction) {
    throw new AppError(
      'MAKER_CHECKER_VIOLATION',
      'Maker-checker violation: creator or submitter cannot act on their own document approval'
    );
  }
  if (canSelfApprove && isSelfApprovalAction && normalizedAction === 'APPROVE') {
    await logActivity(tx, {
      userId: actorUserId,
      action: 'SELF_APPROVAL_SUPER_ADMIN_MODE',
      entityType: entityType.toLowerCase(),
      entityId: String(entityId),
      after: { requestId: request.id, levelNo: currentStep.levelNo, note: 'Allowed under Super Admin Only mode and recorded in immutable audit log' },
      ip: context.ip || null,
      requestId: context.requestId || null,
    });
  }

  // 2. Role + permission + Owner override check
  const handler = getApprovalHandler(entityType);
  if (handler.approvePermission && !canSelfApprove) {
    const actorPerms = await getPermissionsForRole(actor.roleId);
    if (!actorPerms.has(handler.approvePermission)) {
      throw new AppError('FORBIDDEN', `Missing required permission: ${handler.approvePermission}`);
    }
  }

  let isOwnerOverride = false;
  if (actor.roleId !== currentStep.approverRoleId) {
    const allowOverride = await isOwnerOverrideEnabled(tx);
    if (actor.role.code === 'OW' && allowOverride) {
      isOwnerOverride = true;
    } else {
      throw new AppError(
        'FORBIDDEN',
        `Level ${currentStep.levelNo} requires role ${currentStep.approverRole?.code || currentStep.approverRoleId} to act`
      );
    }
  }

  // 3. Distinct approver check across previously approved steps of the same request
  if (normalizedAction === 'APPROVE' && currentStep.requireDistinctApprover) {
    const alreadyApprovedByActor = request.steps.some(
      (s) => s.status === 'APPROVED' && s.actedById === actorUserId
    );
    if (alreadyApprovedByActor) {
      throw new AppError(
        'MAKER_CHECKER_VIOLATION',
        'Distinct approver rule: the same user cannot approve multiple levels of one request'
      );
    }
  }

  const now = new Date();
  const actionComment = isOwnerOverride
    ? (trimmedComment ? `[Owner override] ${trimmedComment}` : 'Owner override')
    : (trimmedComment || null);

  const stepStatus = normalizedAction === 'APPROVE'
    ? 'APPROVED'
    : normalizedAction === 'REJECT'
      ? 'REJECTED'
      : 'RETURNED';

  await tx.approvalStep.update({
    where: { id: currentStep.id },
    data: {
      status: stepStatus,
      actedById: actorUserId,
      actedAt: now,
      comment: actionComment,
      isOwnerOverride,
    },
  });

  await tx.approvalAction.create({
    data: {
      requestId: request.id,
      stepId: currentStep.id,
      action: normalizedAction,
      actorId: actorUserId,
      comment: actionComment,
      isOwnerOverride,
    },
  });

  if (normalizedAction === 'REJECT' || normalizedAction === 'RETURN') {
    await tx.approvalStep.updateMany({
      where: {
        requestId: request.id,
        status: 'WAITING',
      },
      data: { status: 'SKIPPED' },
    });

    const finalReqStatus = normalizedAction === 'REJECT' ? 'REJECTED' : 'RETURNED';
    await tx.approvalRequest.update({
      where: { id: request.id },
      data: {
        status: finalReqStatus,
        completedAt: now,
        version: { increment: 1 },
      },
    });

    const cb = normalizedAction === 'REJECT' ? handler.onRejected : handler.onReturned;
    if (typeof cb === 'function') {
      await cb(
        tx,
        { entityId, request, actorUserId, comment: actionComment, isOwnerOverride },
        context
      );
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: normalizedAction === 'REJECT' ? 'APPROVAL_REJECTED' : 'APPROVAL_RETURNED',
      entityType: entityType.toLowerCase(),
      entityId,
      after: { requestId: request.id, levelNo: currentStep.levelNo, comment: actionComment },
      ip: context.ip || null,
      requestId: context.requestId || null,
    });

    if (eventPrefix) {
      await emitDomainEvent(tx, {
        type: normalizedAction === 'REJECT' ? `${eventPrefix}_REJECTED` : `${eventPrefix}_RETURNED_FOR_CHANGES`,
        entityType,
        entityId,
        payload: {
          requestId: request.id,
          roundNo: request.roundNo,
          levelNo: currentStep.levelNo,
          voucherNumber,
          actorUserId,
          comment: actionComment,
          ...extraEventPayload,
        },
      });
    }

    const updatedReq = await tx.approvalRequest.findUnique({ where: { id: request.id }, include: REQUEST_INCLUDE });
    return {
      outcome: finalReqStatus,
      approvalRequest: serializeApprovalRequest(updatedReq),
      callbackResult: null,
    };
  }

  // APPROVE flow: advance to next WAITING step or finalize!
  const nextStep = request.steps.find((s) => s.levelNo > currentStep.levelNo && s.status === 'WAITING');

  if (nextStep) {
    await tx.approvalStep.update({
      where: { id: nextStep.id },
      data: { status: 'PENDING' },
    });

    await tx.approvalRequest.update({
      where: { id: request.id },
      data: {
        currentLevelNo: nextStep.levelNo,
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'APPROVAL_LEVEL_APPROVED',
      entityType: entityType.toLowerCase(),
      entityId,
      after: {
        requestId: request.id,
        approvedLevel: currentStep.levelNo,
        nextLevel: nextStep.levelNo,
        isOwnerOverride,
      },
      ip: context.ip || null,
      requestId: context.requestId || null,
    });

    if (eventPrefix) {
      await emitDomainEvent(tx, {
        type: `${eventPrefix}_APPROVAL_PENDING`,
        entityType,
        entityId,
        payload: {
          requestId: request.id,
          roundNo: request.roundNo,
          levelNo: nextStep.levelNo,
          approverRoleId: nextStep.approverRoleId,
          approverRoleCode: nextStep.approverRole?.code || null,
          voucherNumber,
          amount: formatMoney(request.amountAtSubmit),
          ...extraEventPayload,
        },
      });
    }

    const updatedReq = await tx.approvalRequest.findUnique({ where: { id: request.id }, include: REQUEST_INCLUDE });
    return {
      outcome: 'ADVANCED',
      approvalRequest: serializeApprovalRequest(updatedReq),
      callbackResult: null,
    };
  }

  // Final level approved: complete request and invoke entity onApproved callback inside the same tx!
  await tx.approvalRequest.update({
    where: { id: request.id },
    data: {
      status: 'APPROVED',
      completedAt: now,
      version: { increment: 1 },
    },
  });

  let callbackResult = null;
  if (typeof handler.onApproved === 'function') {
    callbackResult = await handler.onApproved(
      tx,
      { entityId, request, actorUserId, comment: actionComment, isOwnerOverride },
      context
    );
  }

  const hooks = postApprovalHooks.get(entityType) || [];
  for (const hook of hooks) {
    await hook(
      tx,
      { entityId, request, actorUserId, comment: actionComment, isOwnerOverride, callbackResult },
      context
    );
  }

  await logActivity(tx, {
    userId: actorUserId,
    action: 'APPROVAL_FINAL_APPROVED',
    entityType: entityType.toLowerCase(),
    entityId,
    after: {
      requestId: request.id,
      roundNo: request.roundNo,
      finalLevel: currentStep.levelNo,
      isOwnerOverride,
      comment: actionComment,
    },
    ip: context.ip || null,
    requestId: context.requestId || null,
  });

  if (eventPrefix) {
    await emitDomainEvent(tx, {
      type: `${eventPrefix}_APPROVED`,
      entityType,
      entityId,
      payload: {
        requestId: request.id,
        roundNo: request.roundNo,
        voucherNumber,
        amount: formatMoney(request.amountAtSubmit),
        approvedById: actorUserId,
        isOwnerOverride,
        ...extraEventPayload,
      },
    });
  }

  const updatedReq = await tx.approvalRequest.findUnique({ where: { id: request.id }, include: REQUEST_INCLUDE });
  return {
    outcome: 'APPROVED',
    approvalRequest: serializeApprovalRequest(updatedReq),
    callbackResult,
  };
}

async function getApprovalHistoryForEntity(entityType, entityId, client = prisma) {
  if (client === prisma) {
    const res = await pool.query(
      `
      SELECT
        ar.id,
        ar.entity_type AS "entityType",
        ar.entity_id AS "entityId",
        ar.policy_id AS "policyId",
        ap.name AS "policyName",
        ar.round_no AS "roundNo",
        ar.amount_at_submit AS "amountAtSubmit",
        ar.status,
        ar.current_level_no AS "currentLevelNo",
        ar.requested_by_id AS "requestedById",
        CASE WHEN ru.id IS NOT NULL THEN json_build_object('id', ru.id, 'userCode', ru.user_code, 'name', ru.name) ELSE NULL END AS "requestedBy",
        ar.requested_at AS "requestedAt",
        ar.completed_at AS "completedAt",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', s.id,
              'levelNo', s.level_no,
              'approverRoleId', s.approver_role_id,
              'approverRoleCode', rl.code,
              'approverRoleName', rl.name,
              'requireDistinctApprover', s.require_distinct_approver,
              'status', s.status,
              'actedById', s.acted_by_id,
              'actedBy', CASE WHEN au.id IS NOT NULL THEN json_build_object('id', au.id, 'userCode', au.user_code, 'name', au.name) ELSE NULL END,
              'actedAt', s.acted_at,
              'comment', s.comment,
              'isOwnerOverride', s.is_owner_override
            ) ORDER BY s.level_no ASC
          )
          FROM approval_steps s
          LEFT JOIN roles rl ON rl.id = s.approver_role_id
          LEFT JOIN users au ON au.id = s.acted_by_id
          WHERE s.request_id = ar.id
        ), '[]'::json) AS steps,
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', aa.id,
              'stepId', aa.step_id,
              'action', aa.action,
              'actorId', aa.actor_id,
              'actor', CASE WHEN acu.id IS NOT NULL THEN json_build_object('id', acu.id, 'userCode', acu.user_code, 'name', acu.name) ELSE NULL END,
              'comment', aa.comment,
              'isOwnerOverride', aa.is_owner_override,
              'createdAt', aa.created_at
            ) ORDER BY aa.created_at ASC
          )
          FROM approval_actions aa
          LEFT JOIN users acu ON acu.id = aa.actor_id
          WHERE aa.request_id = ar.id
        ), '[]'::json) AS actions
      FROM approval_requests ar
      LEFT JOIN approval_policies ap ON ap.id = ar.policy_id
      LEFT JOIN users ru ON ru.id = ar.requested_by_id
      WHERE ar.entity_type = $1 AND ar.entity_id = $2::uuid
      ORDER BY ar.round_no ASC
      `,
      [entityType, entityId]
    );
    return res.rows.map((r) => ({
      ...r,
      amountAtSubmit: formatMoney(r.amountAtSubmit),
    }));
  }

  const requests = await client.approvalRequest.findMany({
    where: { entityType, entityId },
    include: REQUEST_INCLUDE,
    orderBy: { roundNo: 'asc' },
  });
  return requests.map(serializeApprovalRequest);
}

/**
 * Computes all actionable pending items for `callerUserId`, checking role/override,
 * permission, maker-checker, and distinct-approver rules.
 */
async function findActionablePendingSteps({ callerUserId, entityType = null }) {
  const actor = await prisma.user.findUnique({
    where: { id: callerUserId },
    include: { role: { select: { id: true, code: true, name: true } } },
  });
  if (!actor || !actor.isActive) return [];

  const actorPerms = await getPermissionsForRole(actor.roleId);
  const allowOverride = await isOwnerOverrideEnabled(prisma);
  const isOwnerWithOverride = actor.role.code === 'OW' && allowOverride;

  const pendingSteps = await prisma.approvalStep.findMany({
    where: {
      status: 'PENDING',
      ...(isOwnerWithOverride ? {} : { approverRoleId: actor.roleId }),
      request: {
        status: 'PENDING',
        requestedById: { not: callerUserId },
        ...(entityType ? { entityType } : {}),
      },
    },
    include: {
      approverRole: { select: { id: true, code: true, name: true } },
      request: {
        include: {
          requestedBy: { select: { id: true, userCode: true, name: true } },
          steps: { select: { status: true, actedById: true, levelNo: true } },
          policy: { select: { name: true } },
        },
      },
    },
    orderBy: [{ request: { requestedAt: 'asc' } }],
  });

  // Group by entityType to batch-fetch entity summaries cleanly without N+1 queries
  const byType = new Map();
  for (const step of pendingSteps) {
    const et = step.request.entityType;
    const handler = getApprovalHandler(et);
    if (handler.approvePermission && !actorPerms.has(handler.approvePermission)) {
      continue;
    }
    if (step.requireDistinctApprover) {
      const actedPrior = step.request.steps.some(
        (s) => s.status === 'APPROVED' && s.actedById === callerUserId
      );
      if (actedPrior) continue;
    }
    if (!byType.has(et)) byType.set(et, []);
    byType.get(et).push(step);
  }

  const items = [];
  for (const [et, steps] of byType.entries()) {
    const handler = getApprovalHandler(et);
    const entityIds = steps.map((s) => s.request.entityId);
    const summariesMap = typeof handler.getSummariesMap === 'function'
      ? await handler.getSummariesMap(entityIds)
      : new Map();

    for (const step of steps) {
      const summary = summariesMap.get(step.request.entityId) || null;
      if (summary?.createdById && summary.createdById === callerUserId) {
        continue;
      }
      items.push({
        requestId: step.requestId,
        stepId: step.id,
        entityType: et,
        entityId: step.request.entityId,
        roundNo: step.request.roundNo,
        levelNo: step.levelNo,
        totalLevels: step.request.steps.length,
        approverRoleCode: step.approverRole?.code || null,
        approverRoleName: step.approverRole?.name || null,
        isOwnerOverrideEligible: step.approverRoleId !== actor.roleId && isOwnerWithOverride,
        policyName: step.request.policy?.name || null,
        amountAtSubmit: formatMoney(step.request.amountAtSubmit),
        waitingSince: step.request.requestedAt,
        requestedBy: step.request.requestedBy || null,
        voucherNumber: summary?.voucherNumber || null,
        documentDate: summary?.documentDate || null,
        vendorId: summary?.vendorId || null,
        vendorName: summary?.vendorName || null,
        summary: summary || null,
      });
    }
  }

  return items;
}

async function getApprovalInbox(callerUserId, query = {}) {
  const { page, pageSize } = parsePagination(query);
  const all = await findActionablePendingSteps({
    callerUserId,
    entityType: query.entityType || null,
  });

  const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';
  const filtered = q
    ? all.filter((item) =>
        `${item.voucherNumber || ''} ${item.vendorName || ''} ${item.entityType}`.toLowerCase().includes(q)
      )
    : all;

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    meta: { page, pageSize, total },
  };
}

async function getApprovalInboxCount(callerUserId, query = {}) {
  const all = await findActionablePendingSteps({
    callerUserId,
    entityType: query.entityType || null,
  });
  return { count: all.length };
}

async function getApprovalActionHistory(callerUserId, query = {}) {
  const { page, pageSize, skip, take } = parsePagination(query, ['createdAt'], '-createdAt');

  const where = {
    actorId: callerUserId,
    action: { in: ['APPROVE', 'REJECT', 'RETURN'] },
    ...(query.entityType ? { request: { entityType: query.entityType } } : {}),
  };

  const [total, actions] = await Promise.all([
    prisma.approvalAction.count({ where }),
    prisma.approvalAction.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        step: {
          select: {
            levelNo: true,
            approverRole: { select: { code: true, name: true } },
          },
        },
        request: {
          select: {
            id: true,
            entityType: true,
            entityId: true,
            roundNo: true,
            amountAtSubmit: true,
            status: true,
          },
        },
      },
    }),
  ]);

  // Batch enrich summaries by entityType
  const byType = new Map();
  for (const act of actions) {
    const et = act.request.entityType;
    if (!byType.has(et)) byType.set(et, []);
    byType.get(et).push(act.request.entityId);
  }

  const summariesByType = new Map();
  for (const [et, ids] of byType.entries()) {
    const handler = getApprovalHandler(et);
    if (typeof handler.getSummariesMap === 'function') {
      summariesByType.set(et, await handler.getSummariesMap(ids));
    }
  }

  const items = actions.map((a) => {
    const summary = summariesByType.get(a.request.entityType)?.get(a.request.entityId) || null;
    return {
      actionId: a.id,
      action: a.action,
      comment: a.comment,
      isOwnerOverride: a.isOwnerOverride,
      actedAt: a.createdAt,
      levelNo: a.step?.levelNo || null,
      approverRoleCode: a.step?.approverRole?.code || null,
      requestId: a.request.id,
      requestStatus: a.request.status,
      roundNo: a.request.roundNo,
      entityType: a.request.entityType,
      entityId: a.request.entityId,
      amountAtSubmit: formatMoney(a.request.amountAtSubmit),
      voucherNumber: summary?.voucherNumber || null,
      documentDate: summary?.documentDate || null,
      vendorName: summary?.vendorName || null,
    };
  });

  return {
    items,
    meta: { page, pageSize, total },
  };
}

module.exports = {
  registerApprovalHandler,
  registerPostApprovalHook,
  getApprovalHandler,
  submitForApproval,
  actOnApproval,
  getApprovalHistoryForEntity,
  getApprovalInbox,
  getApprovalInboxCount,
  getApprovalActionHistory,
  serializeApprovalRequest,
};
