const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { invalidateRolePermissionCache } = require('../middlewares/requirePermission');
const { logActivity } = require('./activity.service');

function formatRole(role) {
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    idLetter: role.idLetter,
    permissions: (role.rolePermissions || []).map((rp) => rp.permission.key).sort(),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
}

async function listRoles() {
  const roles = await prisma.role.findMany({
    orderBy: { code: 'asc' },
    include: {
      rolePermissions: {
        include: { permission: { select: { key: true } } },
      },
    },
  });
  return roles.map(formatRole);
}

async function getRoleById(id) {
  const role = await prisma.role.findUnique({
    where: { id },
    include: {
      rolePermissions: {
        include: { permission: { select: { key: true } } },
      },
    },
  });
  if (!role) {
    throw new AppError('NOT_FOUND', 'Role not found');
  }
  return formatRole(role);
}

async function listPermissions() {
  return prisma.permission.findMany({
    orderBy: [{ module: 'asc' }, { action: 'asc' }],
  });
}

async function updateRolePermissions(roleId, permissionKeys, { actorUserId, ip = null, requestId = null }) {
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    include: {
      rolePermissions: {
        include: { permission: { select: { key: true } } },
      },
    },
  });
  if (!role) {
    throw new AppError('NOT_FOUND', 'Role not found');
  }

  const uniqueKeys = Array.from(new Set(permissionKeys));
  const perms = await prisma.permission.findMany({
    where: { key: { in: uniqueKeys } },
  });

  if (perms.length !== uniqueKeys.length) {
    const found = new Set(perms.map((p) => p.key));
    const invalid = uniqueKeys.filter((k) => !found.has(k));
    throw new AppError('VALIDATION_ERROR', 'One or more permission keys do not exist', [
      { field: 'permissions', message: `Unknown permissions: ${invalid.join(', ')}` },
    ]);
  }

  const beforeKeys = role.rolePermissions.map((rp) => rp.permission.key).sort();

  const updated = await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (perms.length > 0) {
      await tx.rolePermission.createMany({
        data: perms.map((p) => ({ roleId, permissionId: p.id })),
      });
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'role',
      entityId: roleId,
      before: { code: role.code, permissions: beforeKeys },
      after: { code: role.code, permissions: uniqueKeys.slice().sort() },
      ip,
      requestId,
    });

    return tx.role.findUnique({
      where: { id: roleId },
      include: {
        rolePermissions: {
          include: { permission: { select: { key: true } } },
        },
      },
    });
  });

  invalidateRolePermissionCache(roleId);
  return formatRole(updated);
}

module.exports = {
  listRoles,
  getRoleById,
  listPermissions,
  updateRolePermissions,
};
