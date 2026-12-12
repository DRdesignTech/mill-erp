const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');

// In-memory role -> Set<permissionKey> cache, invalidated whenever role permissions change.
const rolePermissionCache = new Map();

function invalidateRolePermissionCache(roleId = null) {
  if (roleId) {
    rolePermissionCache.delete(roleId);
  } else {
    rolePermissionCache.clear();
  }
}

async function getPermissionsForRole(roleId) {
  if (rolePermissionCache.has(roleId)) {
    return rolePermissionCache.get(roleId);
  }

  const rows = await prisma.rolePermission.findMany({
    where: { roleId },
    include: { permission: { select: { key: true } } },
  });

  const keys = new Set(rows.map((r) => r.permission.key));
  rolePermissionCache.set(roleId, keys);
  return keys;
}

function requirePermission(permissionKey) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new AppError('UNAUTHENTICATED', 'Authentication required'));
      }

      if (!req.userPermissions) {
        req.userPermissions = await getPermissionsForRole(req.user.roleId);
      }

      if (!req.userPermissions.has(permissionKey)) {
        return next(new AppError('FORBIDDEN', `Missing required permission: ${permissionKey}`));
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function requireAnyPermission(permissionKeys) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new AppError('UNAUTHENTICATED', 'Authentication required'));
      }
      if (!req.userPermissions) {
        req.userPermissions = await getPermissionsForRole(req.user.roleId);
      }
      const allowed = permissionKeys.some((k) => req.userPermissions.has(k));
      if (!allowed) {
        return next(new AppError('FORBIDDEN', `Missing required permission (one of: ${permissionKeys.join(', ')})`));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  requirePermission,
  requireAnyPermission,
  getPermissionsForRole,
  invalidateRolePermissionCache,
};
