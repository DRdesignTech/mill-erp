const { prisma } = require('../lib/prisma');
const { redactObject } = require('../lib/logger');
const { parsePagination } = require('../utils/pagination');

async function logActivity(tx, { userId = null, action, entityType, entityId = null, before = null, after = null, ip = null, requestId = null }) {
  const client = tx || prisma;
  return client.activityLog.create({
    data: {
      userId,
      action,
      entityType,
      entityId: entityId ? String(entityId) : null,
      before: before !== null && before !== undefined ? redactObject(before) : undefined,
      after: after !== null && after !== undefined ? redactObject(after) : undefined,
      ip: ip ? String(ip).slice(0, 64) : null,
      requestId: requestId ? String(requestId).slice(0, 64) : null,
    },
  });
}

async function listActivityLogs(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['createdAt', 'action', 'entityType'],
    '-createdAt'
  );

  const where = {};
  if (query.userId) where.userId = query.userId;
  if (query.entityType) where.entityType = query.entityType;
  if (query.entityId) where.entityId = query.entityId;
  if (query.action) where.action = query.action;

  if (query.from || query.to) {
    where.createdAt = {};
    if (query.from) where.createdAt.gte = new Date(query.from);
    if (query.to) where.createdAt.lte = new Date(query.to);
  }

  if (q) {
    where.OR = [
      { action: { contains: q, mode: 'insensitive' } },
      { entityType: { contains: q, mode: 'insensitive' } },
      { entityId: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.activityLog.findMany({
      where,
      skip,
      take,
      orderBy,
      include: {
        user: {
          select: {
            id: true,
            userCode: true,
            name: true,
            email: true,
          },
        },
      },
    }),
    prisma.activityLog.count({ where }),
  ]);

  return {
    items,
    meta: { page, pageSize, total },
  };
}

module.exports = {
  logActivity,
  listActivityLogs,
};
