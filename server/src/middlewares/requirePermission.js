const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');

// In-memory role -> { keys: Set<permissionKey>, loadedAt } cache, invalidated on role updates or TTL expiry.
const rolePermissionCache = new Map();
const PERMISSION_CACHE_TTL_MS = 30 * 1000;

function invalidateRolePermissionCache(roleId = null) {
  if (roleId) {
    rolePermissionCache.delete(roleId);
  } else {
    rolePermissionCache.clear();
  }
}

async function isSuperAdminOnlyMode() {
  try {
    const { getSettings } = require('../services/settings.service');
    const settings = await getSettings();
    return Boolean(settings?.operations?.superAdminOnlyMode);
  } catch {
    return false;
  }
}

async function getPermissionsForRole(roleId) {
  const cached = rolePermissionCache.get(roleId);
  if (cached && Date.now() - cached.loadedAt < PERMISSION_CACHE_TTL_MS) {
    return cached.keys;
  }

  const rows = await prisma.rolePermission.findMany({
    where: { roleId },
    include: { permission: { select: { key: true } } },
  });

  const keys = new Set(rows.map((r) => r.permission.key));
  rolePermissionCache.set(roleId, { keys, loadedAt: Date.now() });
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

      const superAdminOnly = await isSuperAdminOnlyMode();
      if (superAdminOnly) {
        if (req.user.roleCode === 'OW') {
          return next();
        }
        return next(
          new AppError(
            'FORBIDDEN',
            'Super Admin Only mode is enabled. All permissions and master handling are restricted to Super Admin / Owner.'
          )
        );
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

      const superAdminOnly = await isSuperAdminOnlyMode();
      if (superAdminOnly) {
        if (req.user.roleCode === 'OW') {
          return next();
        }
        return next(
          new AppError(
            'FORBIDDEN',
            'Super Admin Only mode is enabled. All permissions and master handling are restricted to Super Admin / Owner.'
          )
        );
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
  isSuperAdminOnlyMode,
};
