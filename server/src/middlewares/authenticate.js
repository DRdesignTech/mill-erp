const { prisma } = require('../lib/prisma');
const { verifyAccessToken } = require('../lib/tokens');
const { AppError } = require('../utils/errors');

async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new AppError('UNAUTHENTICATED', 'Authentication token is required');
    }

    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new AppError('UNAUTHENTICATED', 'User account is inactive or no longer exists');
    }

    req.user = {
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

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = authenticate;
