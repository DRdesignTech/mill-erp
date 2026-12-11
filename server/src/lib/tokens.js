const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const env = require('../configs/env');
const { sha256Hex, randomToken } = require('../utils/crypto');
const { AppError } = require('../utils/errors');

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      userCode: user.userCode,
      roleCode: user.roleCode,
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.ACCESS_TOKEN_TTL }
  );
}

function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET);
  } catch {
    throw new AppError('UNAUTHENTICATED', 'Invalid or expired access token');
  }
}

async function issueRefreshToken(tx, { userId, familyId = null, userAgent = null, ip = null }) {
  const rawToken = randomToken(48);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  const fid = familyId || crypto.randomUUID();

  const record = await tx.refreshToken.create({
    data: {
      userId,
      tokenHash,
      familyId: fid,
      expiresAt,
      userAgent: userAgent ? String(userAgent).slice(0, 300) : null,
      ip: ip ? String(ip).slice(0, 64) : null,
    },
  });

  return { rawToken, record };
}

module.exports = {
  signAccessToken,
  verifyAccessToken,
  issueRefreshToken,
};
