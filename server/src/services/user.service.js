const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { prisma } = require('../lib/prisma');
const env = require('../configs/env');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { generateUserCode } = require('../utils/userCode');
const { BCRYPT_ROUNDS, assertPasswordPolicy, toPublicUser } = require('./auth.service');
const { logActivity } = require('./activity.service');
const { invalidateUserAuthCache } = require('../middlewares/authenticate');

const OWNER_CODES = new Set(['OW', 'OWNER']);

function generateTemporaryPassword() {
  return `Mill@${crypto.randomBytes(6).toString('base64url')}9`;
}

function serializeUserRow(user) {
  return {
    ...toPublicUser(user),
    version: user.version,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function listUsers(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['createdAt', 'name', 'email', 'userCode'],
    '-createdAt'
  );

  const where = {};
  if (query.roleCode) {
    where.role = { code: String(query.roleCode).toUpperCase() };
  }
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { userCode: { contains: q, mode: 'insensitive' } },
      { mobile: { contains: q } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take,
      orderBy,
      include: { role: true },
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items: items.map(serializeUserRow),
    meta: { page, pageSize, total },
  };
}

async function getUserById(id) {
  const user = await prisma.user.findUnique({
    where: { id },
    include: { role: true },
  });
  if (!user) {
    throw new AppError('NOT_FOUND', 'User not found');
  }
  return serializeUserRow(user);
}

async function createUser(data, { actorUserId, ip = null, requestId = null }) {
  const roleCode = String(data.roleCode || '').trim().toUpperCase();
  if (OWNER_CODES.has(roleCode)) {
    throw new AppError('FORBIDDEN', 'Owner accounts cannot be created via API; Owners come only from seed');
  }

  const role = await prisma.role.findUnique({ where: { code: roleCode } });
  if (!role) {
    throw new AppError('VALIDATION_ERROR', `Invalid roleCode: ${roleCode}`, [
      { field: 'roleCode', message: 'Unknown role code' },
    ]);
  }

  const normalizedEmail = String(data.email).trim().toLowerCase();
  const existingEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existingEmail) {
    throw new AppError('CONFLICT', 'A user with this email already exists');
  }

  const wasGenerated = !data.password;
  const plainPassword = data.password || generateTemporaryPassword();
  assertPasswordPolicy(plainPassword, normalizedEmail);
  const passwordHash = await bcrypt.hash(plainPassword, BCRYPT_ROUNDS);

  const created = await prisma.$transaction(async (tx) => {
    const userCode = await generateUserCode(tx, role.code, new Date(), env.USER_CODE_PREFIX);
    const user = await tx.user.create({
      data: {
        userCode,
        name: data.name.trim(),
        email: normalizedEmail,
        mobile: String(data.mobile).trim(),
        designation: data.designation ? data.designation.trim() : null,
        passwordHash,
        roleId: role.id,
        isActive: true,
        mustChangePassword: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
      include: { role: true },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: user.id,
      after: {
        userCode: user.userCode,
        name: user.name,
        email: user.email,
        roleCode: role.code,
      },
      ip,
      requestId,
    });

    return user;
  });

  const result = {
    user: serializeUserRow(created),
  };
  if (wasGenerated) {
    result.generatedPassword = plainPassword;
  }
  return result;
}

async function updateUser(id, data, { actorUserId, ip = null, requestId = null }) {
  if (data.userCode !== undefined || data.idLetter !== undefined) {
    throw new AppError('FORBIDDEN', 'userCode and role idLetter are immutable and cannot be changed');
  }

  const existing = await prisma.user.findUnique({
    where: { id },
    include: { role: true },
  });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'User not found');
  }

  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'User record was modified by another request; refresh and retry');
  }

  let nextRoleId = existing.roleId;
  let nextRoleCode = existing.role.code;
  if (data.roleCode !== undefined) {
    const requestedRole = String(data.roleCode).trim().toUpperCase();
    if (existing.role.code === 'OW' && requestedRole !== 'OW') {
      throw new AppError('FORBIDDEN', 'Owner role cannot be changed');
    }
    if (OWNER_CODES.has(requestedRole) && existing.role.code !== 'OW') {
      throw new AppError('FORBIDDEN', 'Cannot promote a user to Owner');
    }
    if (requestedRole !== existing.role.code) {
      const targetRole = await prisma.role.findUnique({ where: { code: requestedRole } });
      if (!targetRole) {
        throw new AppError('VALIDATION_ERROR', `Invalid roleCode: ${requestedRole}`, [
          { field: 'roleCode', message: 'Unknown role code' },
        ]);
      }
      nextRoleId = targetRole.id;
      nextRoleCode = targetRole.code;
    }
  }

  let normalizedEmail = existing.email;
  if (data.email !== undefined) {
    normalizedEmail = String(data.email).trim().toLowerCase();
    if (normalizedEmail !== existing.email.toLowerCase()) {
      const dup = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (dup && dup.id !== existing.id) {
        throw new AppError('CONFLICT', 'A user with this email already exists');
      }
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: existing.id },
      data: {
        name: data.name !== undefined ? data.name.trim() : existing.name,
        email: normalizedEmail,
        mobile: data.mobile !== undefined ? String(data.mobile).trim() : existing.mobile,
        designation: data.designation !== undefined ? (data.designation ? data.designation.trim() : null) : existing.designation,
        roleId: nextRoleId,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: { role: true },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: user.id,
      before: {
        name: existing.name,
        email: existing.email,
        mobile: existing.mobile,
        roleCode: existing.role.code,
      },
      after: {
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        roleCode: nextRoleCode,
      },
      ip,
      requestId,
    });

    return user;
  });

  invalidateUserAuthCache(updated.id);
  return serializeUserRow(updated);
}

async function setUserActive(id, isActive, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.user.findUnique({
    where: { id },
    include: { role: true },
  });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'User not found');
  }

  if (!isActive && existing.role.code === 'OW') {
    throw new AppError('FORBIDDEN', 'Owner accounts cannot be deactivated');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: existing.id },
      data: {
        isActive,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: { role: true },
    });

    if (!isActive) {
      await tx.refreshToken.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'user',
      entityId: user.id,
      before: { isActive: existing.isActive },
      after: { isActive: user.isActive, userCode: user.userCode },
      ip,
      requestId,
    });

    return user;
  });

  invalidateUserAuthCache(updated.id);
  return serializeUserRow(updated);
}

async function adminResetUserPassword(id, suppliedPassword, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.user.findUnique({
    where: { id },
    include: { role: true },
  });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'User not found');
  }

  const wasGenerated = !suppliedPassword;
  const plainPassword = suppliedPassword || generateTemporaryPassword();
  assertPasswordPolicy(plainPassword, existing.email);
  const passwordHash = await bcrypt.hash(plainPassword, BCRYPT_ROUNDS);

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: existing.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedAttempts: 0,
        lockedUntil: null,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: { role: true },
    });

    await tx.refreshToken.updateMany({
      where: { userId: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'USER_PASSWORD_RESET',
      entityType: 'user',
      entityId: user.id,
      after: { userCode: user.userCode, mustChangePassword: true },
      ip,
      requestId,
    });

    return user;
  });

  invalidateUserAuthCache(updated.id);
  const result = { user: serializeUserRow(updated) };
  if (wasGenerated) {
    result.generatedPassword = plainPassword;
  }
  return result;
}

module.exports = {
  listUsers,
  getUserById,
  createUser,
  updateUser,
  setUserActive,
  adminResetUserPassword,
};
