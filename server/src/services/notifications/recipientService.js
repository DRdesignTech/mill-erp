const { prisma } = require('../../lib/prisma');
const { getPermissionsForRole } = require('../../middlewares/requirePermission');

/**
 * Resolves active target user IDs for a domain event & notification rule.
 * Enforces: active users only, excludeActor when requested, requiredPermission check.
 */
async function resolve(event, rule, tx = null) {
  const client = tx || prisma;
  const spec = rule?.recipientSpec && typeof rule.recipientSpec === 'object' ? rule.recipientSpec : {};
  const payload = event?.payload && typeof event.payload === 'object' ? event.payload : {};

  const candidateIds = new Set();

  // 1. Roles (by role code, e.g. ['OW', 'AC', 'PM'])
  if (Array.isArray(spec.roles) && spec.roles.length > 0) {
    const users = await client.user.findMany({
      where: {
        isActive: true,
        role: { code: { in: spec.roles } },
      },
      select: { id: true },
    });
    for (const u of users) candidateIds.add(u.id);
  }

  // 2. Permissions (any user holding any listed permission)
  if (Array.isArray(spec.permissions) && spec.permissions.length > 0) {
    const rolePerms = await client.rolePermission.findMany({
      where: { permission: { key: { in: spec.permissions } } },
      select: { roleId: true },
    });
    const roleIds = [...new Set(rolePerms.map((rp) => rp.roleId))];
    if (roleIds.length > 0) {
      const users = await client.user.findMany({
        where: { isActive: true, roleId: { in: roleIds } },
        select: { id: true },
      });
      for (const u of users) candidateIds.add(u.id);
    }
  }

  // 3. Level approvers (from approval request active level)
  if (spec.levelApprovers) {
    const approverRoleCode = payload.approverRoleCode;
    const approverRoleId = payload.approverRoleId;
    if (approverRoleId) {
      const users = await client.user.findMany({
        where: { isActive: true, roleId: approverRoleId },
        select: { id: true },
      });
      for (const u of users) candidateIds.add(u.id);
    } else if (approverRoleCode) {
      const users = await client.user.findMany({
        where: { isActive: true, role: { code: approverRoleCode } },
        select: { id: true },
      });
      for (const u of users) candidateIds.add(u.id);
    }
  }

  // 4. Named actors from payload
  const actorFieldMap = {
    creator: ['createdById', 'createdBy', 'creatorId'],
    submitter: ['submittedById', 'submittedBy'],
    uploader: ['uploadedById', 'uploadedBy', 'actorId'],
    approver: ['approvedById', 'approvedBy'],
    requestedBy: ['requestedById', 'requestedBy'],
    pickupPerson: ['assignedToId', 'pickupPersonId', 'createdById'],
    customerOwner: ['salesOwnerId', 'createdById'],
    requester: ['requestedById', 'requestedBy', 'userId'],
  };
  if (Array.isArray(spec.actors)) {
    for (const actorKey of spec.actors) {
      const fields = actorFieldMap[actorKey] || [];
      for (const f of fields) {
        const val = payload[f];
        if (typeof val === 'string' && /^[0-9a-f-]{36}$/i.test(val)) {
          candidateIds.add(val);
        }
      }
    }
  }

  // 5. Exclude triggering actor if requested
  if (spec.excludeActor) {
    const actorIds = [payload.actorId, payload.actorUserId, payload.submittedById, payload.uploadedById, payload.createdById].filter(
      (v) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
    );
    if (payload.actorId || payload.actorUserId) {
      candidateIds.delete(payload.actorId || payload.actorUserId);
    } else if (actorIds.length > 0 && spec.actors === undefined) {
      candidateIds.delete(actorIds[0]);
    }
  }

  if (candidateIds.size === 0) return [];

  // Filter strictly to active users in DB + rule.requiredPermission check
  const activeUsers = await client.user.findMany({
    where: { id: { in: [...candidateIds] }, isActive: true },
    select: { id: true, roleId: true },
  });

  if (!rule?.requiredPermission) {
    return activeUsers.map((u) => u.id);
  }

  const allowedRoleCache = new Map();
  const finalIds = [];
  for (const user of activeUsers) {
    if (!allowedRoleCache.has(user.roleId)) {
      const perms = await getPermissionsForRole(user.roleId);
      allowedRoleCache.set(user.roleId, perms.has(rule.requiredPermission));
    }
    if (allowedRoleCache.get(user.roleId)) {
      finalIds.push(user.id);
    }
  }

  return finalIds;
}

module.exports = {
  resolve,
};
