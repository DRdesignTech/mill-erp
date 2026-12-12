const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { logActivity } = require('./activity.service');

async function listVendorTypes(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['name', 'createdAt'],
    'name'
  );
  const where = {};
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (q) {
    where.name = { contains: q, mode: 'insensitive' };
  }

  const [items, total] = await Promise.all([
    prisma.vendorType.findMany({ where, skip, take, orderBy }),
    prisma.vendorType.count({ where }),
  ]);
  return { items, meta: { page, pageSize, total } };
}

async function createVendorType(data, { actorUserId, ip = null, requestId = null }) {
  const name = data.name.trim();
  const existing = await prisma.vendorType.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
  });
  if (existing) {
    throw new AppError('CONFLICT', `Vendor type "${name}" already exists`);
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.vendorType.create({
      data: {
        name,
        isActive: data.isActive !== undefined ? data.isActive : true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'VENDOR_TYPE_CREATED',
      entityType: 'vendor_type',
      entityId: created.id,
      after: { name: created.name, isActive: created.isActive },
      ip,
      requestId,
    });
    return created;
  });
}

async function updateVendorType(id, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.vendorType.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Vendor type not found');
  }

  if (data.name !== undefined) {
    const dup = await prisma.vendorType.findFirst({
      where: {
        name: { equals: data.name.trim(), mode: 'insensitive' },
        NOT: { id },
      },
    });
    if (dup) {
      throw new AppError('CONFLICT', `Vendor type "${data.name.trim()}" already exists`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.vendorType.update({
      where: { id },
      data: {
        name: data.name !== undefined ? data.name.trim() : existing.name,
        isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'VENDOR_TYPE_UPDATED',
      entityType: 'vendor_type',
      entityId: updated.id,
      before: { name: existing.name, isActive: existing.isActive },
      after: { name: updated.name, isActive: updated.isActive },
      ip,
      requestId,
    });
    return updated;
  });
}

module.exports = {
  listVendorTypes,
  createVendorType,
  updateVendorType,
};
