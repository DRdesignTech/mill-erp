const { prisma, nextMasterCode } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { logActivity } = require('./activity.service');

async function listWarehouses(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['name', 'code', 'createdAt'],
    'name'
  );
  const where = {};
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
    ];
  }
  const [items, total] = await Promise.all([
    prisma.warehouse.findMany({ where, skip, take, orderBy }),
    prisma.warehouse.count({ where }),
  ]);
  return { items, meta: { page, pageSize, total } };
}

async function createWarehouse(data, { actorUserId, ip = null, requestId = null }) {
  const name = data.name.trim();
  const dup = await prisma.warehouse.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
  });
  if (dup) {
    throw new AppError('CONFLICT', `Warehouse "${name}" already exists`);
  }

  const customCode = data.code ? data.code.trim().toUpperCase() : null;
  if (customCode) {
    const codeDup = await prisma.warehouse.findFirst({
      where: { code: { equals: customCode, mode: 'insensitive' } },
    });
    if (codeDup) {
      throw new AppError('CONFLICT', `Warehouse code "${customCode}" already exists`);
    }
  }

  return prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.warehouse.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    }
    const code = customCode || (await nextMasterCode(tx, 'WH'));
    const created = await tx.warehouse.create({
      data: {
        code,
        name,
        address: data.address ?? null,
        capacityKg: data.capacityKg ?? null,
        managerName: data.managerName ? data.managerName.trim() : null,
        isDefault: Boolean(data.isDefault),
        isActive: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'WAREHOUSE_CREATED',
      entityType: 'warehouse',
      entityId: created.id,
      after: {
        code: created.code,
        name: created.name,
        capacityKg: created.capacityKg !== null ? String(created.capacityKg) : null,
        managerName: created.managerName,
        isDefault: created.isDefault,
      },
      ip,
      requestId,
    });
    return created;
  });
}

async function updateWarehouse(id, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.warehouse.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Warehouse not found');
  }
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'Warehouse was modified by another request; refresh and retry');
  }
  if (data.name !== undefined) {
    const dup = await prisma.warehouse.findFirst({
      where: { name: { equals: data.name.trim(), mode: 'insensitive' }, NOT: { id } },
    });
    if (dup) {
      throw new AppError('CONFLICT', `Warehouse "${data.name.trim()}" already exists`);
    }
  }
  const targetCode = data.code !== undefined ? data.code.trim().toUpperCase() : existing.code;
  if (data.code !== undefined && targetCode !== existing.code) {
    const codeDup = await prisma.warehouse.findFirst({
      where: { code: { equals: targetCode, mode: 'insensitive' }, NOT: { id } },
    });
    if (codeDup) {
      throw new AppError('CONFLICT', `Warehouse code "${targetCode}" already exists`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.warehouse.update({
      where: { id },
      data: {
        code: targetCode,
        name: data.name !== undefined ? data.name.trim() : existing.name,
        address: data.address !== undefined ? data.address : existing.address,
        capacityKg: data.capacityKg !== undefined ? data.capacityKg : existing.capacityKg,
        managerName:
          data.managerName !== undefined
            ? data.managerName
              ? data.managerName.trim()
              : null
            : existing.managerName,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'WAREHOUSE_UPDATED',
      entityType: 'warehouse',
      entityId: updated.id,
      before: {
        code: existing.code,
        name: existing.name,
        address: existing.address,
        capacityKg: existing.capacityKg !== null ? String(existing.capacityKg) : null,
        managerName: existing.managerName,
      },
      after: {
        code: updated.code,
        name: updated.name,
        address: updated.address,
        capacityKg: updated.capacityKg !== null ? String(updated.capacityKg) : null,
        managerName: updated.managerName,
      },
      ip,
      requestId,
    });
    return updated;
  });
}

async function makeDefaultWarehouse(id, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.warehouse.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Warehouse not found');
  }
  if (!existing.isActive) {
    throw new AppError('VALIDATION_ERROR', 'Cannot set an inactive warehouse as default');
  }

  return prisma.$transaction(async (tx) => {
    await tx.warehouse.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    const updated = await tx.warehouse.update({
      where: { id },
      data: { isDefault: true, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'WAREHOUSE_MADE_DEFAULT',
      entityType: 'warehouse',
      entityId: updated.id,
      after: { code: updated.code, isDefault: true },
      ip,
      requestId,
    });
    return updated;
  });
}

async function setWarehouseActive(id, isActive, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.warehouse.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Warehouse not found');
  }
  if (!isActive && existing.isDefault) {
    throw new AppError('VALIDATION_ERROR', 'Cannot deactivate the default warehouse; mark another warehouse default first');
  }
  if (!isActive) {
    const positiveBal = await prisma.stockBalance.findFirst({
      where: { warehouseId: id, quantityKg: { gt: 0 } },
      select: { productId: true, quantityKg: true },
    });
    if (positiveBal) {
      throw new AppError(
        'WAREHOUSE_HAS_STOCK',
        `Cannot deactivate warehouse "${existing.name}" because it currently holds stock (${positiveBal.quantityKg} KG). Transfer stock out first.`
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.warehouse.update({
      where: { id },
      data: { isActive, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: isActive ? 'WAREHOUSE_ACTIVATED' : 'WAREHOUSE_DEACTIVATED',
      entityType: 'warehouse',
      entityId: updated.id,
      before: { isActive: existing.isActive },
      after: { isActive: updated.isActive, code: updated.code },
      ip,
      requestId,
    });
    return updated;
  });
}

module.exports = {
  listWarehouses,
  createWarehouse,
  updateWarehouse,
  makeDefaultWarehouse,
  setWarehouseActive,
};
