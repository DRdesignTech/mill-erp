const { prisma } = require('../lib/prisma');
const { verifyAccessToken } = require('../lib/tokens');
const { AppError } = require('../utils/errors');

// Short-TTL in-memory cache to avoid a remote DB roundtrip on every authenticated request.
// Invalidated explicitly on user update, role change, deactivation, or profile/password changes.
const userAuthCache = new Map();
const USER_AUTH_CACHE_TTL_MS = 30 * 1000;

function invalidateUserAuthCache(userId = null) {
  if (userId) {
    userAuthCache.delete(userId);
  } else {
    userAuthCache.clear();
  }
}

async function loadAuthUser(userId) {
  const cached = userAuthCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      userCode: true,
      name: true,
      email: true,
      mobile: true,
      isActive: true,
      mustChangePassword: true,
      roleId: true,
      role: {
        select: {
          code: true,
          name: true,
        },
      },
    },
  });

  if (!user || !user.isActive) {
    userAuthCache.delete(userId);
    return null;
  }

  const authUser = {
    id: user.id,
    userCode: user.userCode,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    roleId: user.roleId,
    roleCode: user.role.code,
    roleName: user.role.name,
    mustChangePassword: user.mustChangePassword,
  };

  userAuthCache.set(userId, { user: authUser, expiresAt: Date.now() + USER_AUTH_CACHE_TTL_MS });
  return authUser;
}

async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new AppError('UNAUTHENTICATED', 'Authentication token is required');
    }

    const payload = verifyAccessToken(token);
    const authUser = await loadAuthUser(payload.sub);

    if (!authUser) {
      throw new AppError('UNAUTHENTICATED', 'User account is inactive or no longer exists');
    }

    if (authUser.roleCode !== 'OW') {
      const { getSettings } = require('../services/settings.service');
      const settings = await getSettings().catch(() => null);
      if (settings?.operations?.superAdminOnlyMode) {
        throw new AppError(
          'FORBIDDEN',
          'Access is temporarily unavailable. Please try again later or contact your administrator.'
        );
      }
    }

    req.user = authUser;
    return next();
  } catch (err) {
    return next(err);
  }
}

authenticate.invalidateUserAuthCache = invalidateUserAuthCache;

module.exports = authenticate;
