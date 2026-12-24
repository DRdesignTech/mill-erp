const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { prisma } = require('../lib/prisma');
const env = require('../configs/env');
const { sha256Hex, randomToken } = require('../utils/crypto');
const { signAccessToken, issueRefreshToken } = require('../lib/tokens');
const { sendPasswordResetEmail } = require('../lib/mailer');
const { AppError } = require('../utils/errors');
const { getPermissionsForRole, isSuperAdminOnlyMode } = require('../middlewares/requirePermission');
const { invalidateUserAuthCache } = require('../middlewares/authenticate');
const { logActivity } = require('./activity.service');

const BCRYPT_ROUNDS = 12;

function toPublicUser(user) {
  return {
    id: user.id,
    userCode: user.userCode,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    designation: user.designation,
    roleId: user.roleId,
    roleCode: user.role.code,
    roleName: user.role.name,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
  };
}

function assertPasswordPolicy(password, email) {
  if (!password || password.length < 8) {
    throw new AppError('VALIDATION_ERROR', 'Password must be at least 8 characters long', [
      { field: 'password', message: 'Minimum length is 8 characters' },
    ]);
  }
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) {
    throw new AppError('VALIDATION_ERROR', 'Password cannot be the same as your email address', [
      { field: 'password', message: 'Password must differ from email' },
    ]);
  }
}

async function login({ identifier, password, ip = null, userAgent = null, requestId = null }) {
  const trimmed = String(identifier || '').trim();
  const isEmailLike = trimmed.includes('@');

  const user = await prisma.user.findFirst({
    where: isEmailLike
      ? { email: trimmed.toLowerCase() }
      : { userCode: trimmed.toUpperCase() },
    include: { role: true },
  });

  if (!user) {
    throw new AppError('UNAUTHENTICATED', 'Invalid credentials');
  }

  if (!user.isActive) {
    throw new AppError('UNAUTHENTICATED', 'Your account has been deactivated');
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError('RATE_LIMITED', 'Account is temporarily locked due to repeated failed login attempts');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    const nextAttempts = user.failedAttempts + 1;
    const shouldLock = nextAttempts >= env.LOCKOUT_MAX_ATTEMPTS;
    const lockedUntil = shouldLock
      ? new Date(Date.now() + env.LOCKOUT_MINUTES * 60 * 1000)
      : null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil,
        },
      });
      await logActivity(tx, {
        userId: user.id,
        action: shouldLock ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        after: { failedAttempts: nextAttempts, locked: shouldLock },
        ip,
        requestId,
      });
    });

    if (shouldLock) {
      throw new AppError('RATE_LIMITED', 'Account locked due to too many failed login attempts');
    }
    throw new AppError('UNAUTHENTICATED', 'Invalid credentials');
  }

  const superAdminOnly = await isSuperAdminOnlyMode();
  if (superAdminOnly && user.role?.code !== 'OW') {
    throw new AppError(
      'FORBIDDEN',
      'Access is temporarily unavailable. Please try again later or contact your administrator.'
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const updatedUser = await tx.user.update({
      where: { id: user.id },
      data: {
        failedAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
      include: { role: true },
    });

    const { rawToken: refreshToken } = await issueRefreshToken(tx, {
      userId: user.id,
      userAgent,
      ip,
    });

    await logActivity(tx, {
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entityType: 'user',
      entityId: user.id,
      after: { userCode: updatedUser.userCode },
      ip,
      requestId,
    });

    return { updatedUser, refreshToken };
  });

  const permissions = Array.from(await getPermissionsForRole(result.updatedUser.roleId));
  const publicUser = toPublicUser(result.updatedUser);
  const accessToken = signAccessToken(publicUser);

  return {
    accessToken,
    refreshToken: result.refreshToken,
    user: publicUser,
    roleCode: publicUser.roleCode,
    permissions,
  };
}

async function refresh({ rawRefreshToken, ip = null, userAgent = null, requestId = null }) {
  if (!rawRefreshToken) {
    throw new AppError('UNAUTHENTICATED', 'Refresh token is missing');
  }

  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { include: { role: true } } },
  });

  if (!existing) {
    throw new AppError('UNAUTHENTICATED', 'Invalid refresh token');
  }

  if (existing.revokedAt) {
    // Reuse detected: revoke the entire family immediately
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await logActivity(tx, {
        userId: existing.userId,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'refresh_token',
        entityId: existing.familyId,
        ip,
        requestId,
      });
    });
    throw new AppError('UNAUTHENTICATED', 'Refresh token reuse detected; session revoked');
  }

  if (existing.expiresAt <= new Date() || !existing.user.isActive) {
    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    throw new AppError('UNAUTHENTICATED', 'Refresh token expired or user inactive');
  }

  const superAdminOnly = await isSuperAdminOnlyMode();
  if (superAdminOnly && existing.user?.role?.code !== 'OW') {
    throw new AppError(
      'FORBIDDEN',
      'Access is temporarily unavailable. Please try again later or contact your administrator.'
    );
  }

  const rotated = await prisma.$transaction(async (tx) => {
    const { rawToken, record } = await issueRefreshToken(tx, {
      userId: existing.userId,
      familyId: existing.familyId,
      userAgent,
      ip,
    });

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedById: record.id,
      },
    });

    await logActivity(tx, {
      userId: existing.userId,
      action: 'TOKEN_REFRESH',
      entityType: 'refresh_token',
      entityId: record.id,
      ip,
      requestId,
    });

    return rawToken;
  });

  const permissions = Array.from(await getPermissionsForRole(existing.user.roleId));
  const publicUser = toPublicUser(existing.user);
  const accessToken = signAccessToken(publicUser);

  return {
    accessToken,
    refreshToken: rotated,
    user: publicUser,
    roleCode: publicUser.roleCode,
    permissions,
  };
}

async function logout({ rawRefreshToken, actorUserId = null, ip = null, requestId = null }) {
  if (!rawRefreshToken) {
    return { loggedOut: true };
  }

  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing) {
    return { loggedOut: true };
  }

  await prisma.$transaction(async (tx) => {
    await tx.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await logActivity(tx, {
      userId: actorUserId || existing.userId,
      action: 'LOGOUT',
      entityType: 'user',
      entityId: existing.userId,
      ip,
      requestId,
    });
  });

  return { loggedOut: true };
}

function otpResetTokenHash(userId, otp) {
  return sha256Hex(`otp:${userId}:${String(otp || '').trim()}`);
}

// Per-account OTP failure tracker to prevent distributed brute-force attacks against 6-digit OTPs.
const OTP_MAX_FAILED_ATTEMPTS = 5;
const otpFailureTracker = new Map();

async function recordOtpFailure(userId) {
  const count = (otpFailureTracker.get(userId) || 0) + 1;
  if (count >= OTP_MAX_FAILED_ATTEMPTS) {
    otpFailureTracker.delete(userId);
    await prisma.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    return true;
  }
  otpFailureTracker.set(userId, count);
  return false;
}

async function forgotPassword({ email, ip = null, requestId = null }) {
  const genericResponse = {
    message: 'If an account exists for that email, a password reset OTP and link have been sent (printed in server console during development).',
  };

  const normalized = String(email || '').trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalized } });
  if (!user || !user.isActive) {
    return genericResponse;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const rawToken = randomToken(32);
  const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const linkExpiresAt = new Date(Date.now() + 30 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    // Invalidate prior unused OTPs/tokens for this user
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    otpFailureTracker.delete(user.id);

    await tx.passwordResetToken.createMany({
      data: [
        {
          userId: user.id,
          tokenHash: otpResetTokenHash(user.id, otp),
          expiresAt: otpExpiresAt,
        },
        {
          userId: user.id,
          tokenHash: sha256Hex(rawToken),
          expiresAt: linkExpiresAt,
        },
      ],
    });

    await logActivity(tx, {
      userId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: user.id,
      ip,
      requestId,
    });
  });

  const resetOrigin = env.ALLOWED_ORIGINS[0];
  const resetLink = `${resetOrigin}/reset-password?token=${rawToken}`;
  await sendPasswordResetEmail({
    to: user.email,
    name: user.name,
    otp,
    resetLink,
    expiresMinutes: 10,
  });

  return genericResponse;
}

async function verifyResetOtp({ email, otp, ip = null, requestId = null }) {
  const normalized = String(email || '').trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalized } });

  if (!user || !user.isActive) {
    throw new AppError('VALIDATION_ERROR', 'OTP is invalid or has expired', [
      { field: 'otp', message: 'Invalid or expired OTP' },
    ]);
  }

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: otpResetTokenHash(user.id, otp) },
  });

  if (!record || record.usedAt || record.expiresAt <= new Date()) {
    const lockedOut = await recordOtpFailure(user.id);
    throw new AppError(
      'VALIDATION_ERROR',
      lockedOut
        ? 'Too many invalid OTP attempts. Please request a new OTP.'
        : 'OTP is invalid or has expired',
      [{ field: 'otp', message: 'Invalid or expired OTP' }]
    );
  }
  otpFailureTracker.delete(user.id);

  // Exchange verified OTP for a short-lived single-use resetToken
  const rawToken = randomToken(32);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
      },
    });

    await logActivity(tx, {
      userId: user.id,
      action: 'PASSWORD_RESET_OTP_VERIFIED',
      entityType: 'user',
      entityId: user.id,
      ip,
      requestId,
    });
  });

  return {
    verified: true,
    resetToken: rawToken,
  };
}

async function resetPassword({ token, email, otp, newPassword, ip = null, requestId = null }) {
  let record = null;

  if (email && otp) {
    const normalized = String(email).trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email: normalized } });
    if (user && user.isActive) {
      record = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: otpResetTokenHash(user.id, otp) },
        include: { user: true },
      });
    }
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new AppError('VALIDATION_ERROR', 'OTP is invalid or has expired', [
        { field: 'otp', message: 'Invalid or expired OTP' },
      ]);
    }
  } else {
    const tokenHash = sha256Hex(String(token || ''));
    record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt || record.expiresAt <= new Date() || !record.user.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Reset token is invalid or has expired', [
        { field: 'token', message: 'Invalid or expired reset token' },
      ]);
    }
  }

  assertPasswordPolicy(newPassword, record.user.email);
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        mustChangePassword: false,
        failedAttempts: 0,
        lockedUntil: null,
        version: { increment: 1 },
      },
    });

    await tx.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: new Date() },
    });

    await tx.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await logActivity(tx, {
      userId: record.userId,
      action: 'PASSWORD_RESET',
      entityType: 'user',
      entityId: record.userId,
      ip,
      requestId,
    });
  });

  return { reset: true };
}

async function changePassword({ userId, currentPassword, newPassword, ip = null, requestId = null }) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError('NOT_FOUND', 'User not found');
  }

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) {
    throw new AppError('VALIDATION_ERROR', 'Current password is incorrect', [
      { field: 'currentPassword', message: 'Incorrect current password' },
    ]);
  }

  if (currentPassword === newPassword) {
    throw new AppError('VALIDATION_ERROR', 'New password must be different from current password', [
      { field: 'newPassword', message: 'Choose a different password' },
    ]);
  }

  assertPasswordPolicy(newPassword, user.email);
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        version: { increment: 1 },
        updatedById: user.id,
      },
    });

    await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await logActivity(tx, {
      userId: user.id,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: user.id,
      ip,
      requestId,
    });
  });

  return { changed: true };
}

async function getMe(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });

  if (!user || !user.isActive) {
    throw new AppError('UNAUTHENTICATED', 'User not found or inactive');
  }

  const permissions = Array.from(await getPermissionsForRole(user.roleId));
  const publicUser = toPublicUser(user);

  return {
    user: publicUser,
    roleCode: publicUser.roleCode,
    permissions,
  };
}

async function updateMe(userId, { name, mobile }, { ip = null, requestId = null } = {}) {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });
  if (!existing || !existing.isActive) {
    throw new AppError('UNAUTHENTICATED', 'User not found or inactive');
  }

  const nextName = name !== undefined ? name.trim() : existing.name;
  const nextMobile = mobile !== undefined ? mobile.trim() : existing.mobile;

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: {
        name: nextName,
        mobile: nextMobile,
        version: { increment: 1 },
        updatedById: userId,
      },
      include: { role: true },
    });
    await logActivity(tx, {
      userId,
      action: 'PROFILE_UPDATED',
      entityType: 'user',
      entityId: userId,
      before: { name: existing.name, mobile: existing.mobile },
      after: { name: user.name, mobile: user.mobile },
      ip,
      requestId,
    });
    return user;
  });

  invalidateUserAuthCache(userId);
  const permissions = Array.from(await getPermissionsForRole(updated.roleId));
  const publicUser = toPublicUser(updated);
  return {
    user: publicUser,
    roleCode: publicUser.roleCode,
    permissions,
  };
}

module.exports = {
  BCRYPT_ROUNDS,
  assertPasswordPolicy,
  toPublicUser,
  login,
  refresh,
  logout,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  changePassword,
  getMe,
  updateMe,
};
