const { prisma, nextMasterCode } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { logActivity } = require('./activity.service');

async function listCategories(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['displayOrder', 'name', 'createdAt'],
    'displayOrder'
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
    prisma.productCategory.findMany({ where, skip, take, orderBy }),
    prisma.productCategory.count({ where }),
  ]);
  return { items, meta: { page, pageSize, total } };
}

async function createCategory(data, { actorUserId, ip = null, requestId = null }) {
  const code = data.code.trim().toUpperCase();
  const name = data.name.trim();
  const dup = await prisma.productCategory.findFirst({
    where: {
      OR: [
        { code },
        { name: { equals: name, mode: 'insensitive' } },
      ],
    },
  });
  if (dup) {
    throw new AppError('CONFLICT', 'Category code or name already exists');
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.productCategory.create({
      data: {
        code,
        name,
        displayOrder: data.displayOrder ?? 0,
        isActive: data.isActive ?? true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCT_CATEGORY_CREATED',
      entityType: 'product_category',
      entityId: created.id,
      after: { code: created.code, name: created.name },
      ip,
      requestId,
    });
    return created;
  });
}

async function updateCategory(id, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.productCategory.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Product category not found');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.productCategory.update({
      where: { id },
      data: {
        code: data.code !== undefined ? data.code.trim().toUpperCase() : existing.code,
        name: data.name !== undefined ? data.name.trim() : existing.name,
        displayOrder: data.displayOrder !== undefined ? data.displayOrder : existing.displayOrder,
        isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCT_CATEGORY_UPDATED',
      entityType: 'product_category',
      entityId: updated.id,
      before: { code: existing.code, name: existing.name, isActive: existing.isActive },
      after: { code: updated.code, name: updated.name, isActive: updated.isActive },
      ip,
      requestId,
    });
    return updated;
  });
}

async function listProducts(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['name', 'code', 'createdAt'],
    'name'
  );
  const where = {};
  if (query.categoryId) where.categoryId = query.categoryId;
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
      { hsnCode: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take,
      orderBy,
      include: { category: { select: { id: true, code: true, name: true } } },
    }),
    prisma.product.count({ where }),
  ]);
  return { items, meta: { page, pageSize, total } };
}

async function getProductById(id) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: { category: { select: { id: true, code: true, name: true } } },
  });
  if (!product) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }
  return product;
}

async function createProduct(data, { actorUserId, ip = null, requestId = null }) {
  const category = await prisma.productCategory.findUnique({ where: { id: data.categoryId } });
  if (!category) {
    throw new AppError('VALIDATION_ERROR', 'Invalid categoryId', [
      { field: 'categoryId', message: 'Product category not found' },
    ]);
  }

  const name = data.name.trim();
  const dup = await prisma.product.findFirst({
    where: {
      categoryId: data.categoryId,
      name: { equals: name, mode: 'insensitive' },
    },
  });
  if (dup) {
    throw new AppError('CONFLICT', `Product "${name}" already exists in category "${category.name}"`);
  }

  const customCode = data.code ? data.code.trim().toUpperCase() : null;
  if (customCode) {
    const codeDup = await prisma.product.findFirst({
      where: { code: { equals: customCode, mode: 'insensitive' } },
    });
    if (codeDup) {
      throw new AppError('CONFLICT', `Product code "${customCode}" already exists`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const code = customCode || (await nextMasterCode(tx, 'PRD'));
    const created = await tx.product.create({
      data: {
        code,
        categoryId: data.categoryId,
        name,
        unit: data.unit,
        bagWeightKg: data.bagWeightKg ?? null,
        hsnCode: data.hsnCode ?? null,
        gstRate: data.gstRate ?? null,
        standardRate: data.standardRate ?? null,
        minStock: data.minStock ?? 0,
        isActive: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
      include: { category: { select: { id: true, code: true, name: true } } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: created.id,
      after: {
        code: created.code,
        name: created.name,
        unit: created.unit,
        standardRate: created.standardRate !== null ? String(created.standardRate) : null,
      },
      ip,
      requestId,
    });
    return created;
  });
}

async function updateProduct(id, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.product.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'Product was modified by another request; refresh and retry');
  }

  const targetCategoryId = data.categoryId || existing.categoryId;
  if (data.categoryId) {
    const cat = await prisma.productCategory.findUnique({ where: { id: data.categoryId } });
    if (!cat) {
      throw new AppError('VALIDATION_ERROR', 'Invalid categoryId', [
        { field: 'categoryId', message: 'Product category not found' },
      ]);
    }
  }

  const targetName = data.name !== undefined ? data.name.trim() : existing.name;
  const dup = await prisma.product.findFirst({
    where: {
      categoryId: targetCategoryId,
      name: { equals: targetName, mode: 'insensitive' },
      NOT: { id },
    },
  });
  if (dup) {
    throw new AppError('CONFLICT', `Product "${targetName}" already exists in this category`);
  }

  const targetCode = data.code !== undefined ? data.code.trim().toUpperCase() : existing.code;
  if (data.code !== undefined && targetCode !== existing.code) {
    const codeDup = await prisma.product.findFirst({
      where: {
        code: { equals: targetCode, mode: 'insensitive' },
        NOT: { id },
      },
    });
    if (codeDup) {
      throw new AppError('CONFLICT', `Product code "${targetCode}" already exists`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id },
      data: {
        code: targetCode,
        categoryId: targetCategoryId,
        name: targetName,
        unit: data.unit ?? existing.unit,
        bagWeightKg: data.bagWeightKg !== undefined ? data.bagWeightKg : existing.bagWeightKg,
        hsnCode: data.hsnCode !== undefined ? data.hsnCode : existing.hsnCode,
        gstRate: data.gstRate !== undefined ? data.gstRate : existing.gstRate,
        standardRate: data.standardRate !== undefined ? data.standardRate : existing.standardRate,
        minStock: data.minStock !== undefined ? data.minStock : existing.minStock,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: { category: { select: { id: true, code: true, name: true } } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCT_UPDATED',
      entityType: 'product',
      entityId: updated.id,
      before: {
        code: existing.code,
        name: existing.name,
        unit: existing.unit,
        minStock: existing.minStock !== null ? String(existing.minStock) : '0',
        standardRate: existing.standardRate !== null ? String(existing.standardRate) : null,
      },
      after: {
        code: updated.code,
        name: updated.name,
        unit: updated.unit,
        minStock: updated.minStock !== null ? String(updated.minStock) : '0',
        standardRate: updated.standardRate !== null ? String(updated.standardRate) : null,
      },
      ip,
      requestId,
    });
    return updated;
  });
}

async function setProductActive(id, isActive, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.product.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Product not found');
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id },
      data: { isActive, version: { increment: 1 }, updatedById: actorUserId },
      include: { category: { select: { id: true, code: true, name: true } } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: isActive ? 'PRODUCT_ACTIVATED' : 'PRODUCT_DEACTIVATED',
      entityType: 'product',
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
  listCategories,
  createCategory,
  updateCategory,
  listProducts,
  getProductById,
  createProduct,
  updateProduct,
  setProductActive,
};
