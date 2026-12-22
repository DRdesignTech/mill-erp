const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { normalizeHeaderText } = require('../../utils/importSynonyms');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');

async function listTemplates(query = {}) {
  const { page, pageSize, skip, take, q } = parsePagination(
    query,
    ['updatedAt', 'name', 'usageCount', 'createdAt'],
    '-updatedAt'
  );
  const where = {};
  if (query.vendorId) where.vendorId = query.vendorId;
  if (query.isActive !== undefined) where.isActive = query.isActive === 'true' || query.isActive === true;
  if (q) {
    where.name = { contains: q, mode: 'insensitive' };
  }

  const [total, items] = await Promise.all([
    prisma.importMappingTemplate.count({ where }),
    prisma.importMappingTemplate.findMany({
      where,
      skip,
      take,
      orderBy: [{ isActive: 'desc' }, { usageCount: 'desc' }, { updatedAt: 'desc' }],
      include: {
        vendor: { select: { id: true, code: true, name: true } },
      },
    }),
  ]);

  return {
    data: items,
    meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

async function createTemplate(data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    if (data.vendorId) {
      const vendor = await tx.party.findFirst({ where: { id: data.vendorId, type: 'VENDOR' } });
      if (!vendor) {
        throw new AppError('NOT_FOUND', 'Vendor not found');
      }
    }

    const created = await tx.importMappingTemplate.create({
      data: {
        name: data.name.trim(),
        vendorId: data.vendorId || null,
        sheetNamePattern: data.sheetNamePattern?.trim() || null,
        headerRow: data.headerRow || 1,
        columnMap: data.columnMap,
        dateFormat: data.dateFormat || 'DMY',
        groupingMode: data.groupingMode || 'BY_VENDOR_DATE',
        defaultUnit: data.defaultUnit || null,
        rateUnitDefault: data.rateUnitDefault || null,
        vendorSource: data.vendorSource || 'COLUMN',
        isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
      include: {
        vendor: { select: { id: true, code: true, name: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'IMPORT_TEMPLATE_CREATED',
      entityType: 'import_mapping_template',
      entityId: created.id,
      after: { name: created.name, vendorId: created.vendorId, groupingMode: created.groupingMode },
      ip,
      requestId,
    });

    return created;
  });
}

async function updateTemplate(id, data, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.importMappingTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Mapping template not found');
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('CONFLICT', 'Template was modified by another user. Refresh and retry.');
    }
    if (data.vendorId) {
      const vendor = await tx.party.findFirst({ where: { id: data.vendorId, type: 'VENDOR' } });
      if (!vendor) {
        throw new AppError('NOT_FOUND', 'Vendor not found');
      }
    }

    const updated = await tx.importMappingTemplate.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.vendorId !== undefined ? { vendorId: data.vendorId } : {}),
        ...(data.sheetNamePattern !== undefined ? { sheetNamePattern: data.sheetNamePattern?.trim() || null } : {}),
        ...(data.headerRow !== undefined ? { headerRow: data.headerRow } : {}),
        ...(data.columnMap !== undefined ? { columnMap: data.columnMap } : {}),
        ...(data.dateFormat !== undefined ? { dateFormat: data.dateFormat } : {}),
        ...(data.groupingMode !== undefined ? { groupingMode: data.groupingMode } : {}),
        ...(data.defaultUnit !== undefined ? { defaultUnit: data.defaultUnit } : {}),
        ...(data.rateUnitDefault !== undefined ? { rateUnitDefault: data.rateUnitDefault } : {}),
        ...(data.vendorSource !== undefined ? { vendorSource: data.vendorSource } : {}),
        ...(data.isActive !== undefined ? { isActive: Boolean(data.isActive) } : {}),
        updatedById: actorUserId,
        version: { increment: 1 },
      },
      include: {
        vendor: { select: { id: true, code: true, name: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'IMPORT_TEMPLATE_UPDATED',
      entityType: 'import_mapping_template',
      entityId: id,
      before: { name: existing.name, isActive: existing.isActive, groupingMode: existing.groupingMode },
      after: { name: updated.name, isActive: updated.isActive, groupingMode: updated.groupingMode },
      ip,
      requestId,
    });

    return updated;
  });
}

async function deleteTemplate(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.importMappingTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Mapping template not found');
    }
    const updated = await tx.importMappingTemplate.update({
      where: { id },
      data: { isActive: false, updatedById: actorUserId, version: { increment: 1 } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'IMPORT_TEMPLATE_DEACTIVATED',
      entityType: 'import_mapping_template',
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive: false },
      ip,
      requestId,
    });
    return updated;
  });
}

async function listVendorAliases(query = {}) {
  const { page, pageSize, skip, take, q } = parsePagination(query, ['createdAt', 'alias'], '-createdAt');
  const where = {};
  if (query.vendorId) where.partyId = query.vendorId;
  if (q) {
    where.OR = [
      { alias: { contains: q, mode: 'insensitive' } },
      { party: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }
  const [total, items] = await Promise.all([
    prisma.vendorAlias.count({ where }),
    prisma.vendorAlias.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        party: { select: { id: true, code: true, name: true, isActive: true } },
        createdBy: { select: { id: true, userCode: true, name: true } },
      },
    }),
  ]);
  return { data: items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

async function createVendorAlias({ partyId, vendorId, alias, createdFrom = 'MANUAL' }, { actorUserId, ip = null, requestId = null }) {
  const targetPartyId = partyId || vendorId;
  const cleanedAlias = String(alias || '').trim();
  if (!cleanedAlias) {
    throw new AppError('VALIDATION_ERROR', 'Alias text is required', [{ field: 'alias', message: 'Required' }]);
  }

  return prisma.$transaction(async (tx) => {
    const party = await tx.party.findFirst({ where: { id: targetPartyId, type: 'VENDOR' } });
    if (!party) {
      throw new AppError('NOT_FOUND', 'Vendor not found');
    }

    const dup = await tx.vendorAlias.findFirst({
      where: { alias: { equals: cleanedAlias, mode: 'insensitive' } },
    });
    if (dup) {
      throw new AppError('CONFLICT', `Alias "${cleanedAlias}" is already mapped to another vendor`);
    }

    const created = await tx.vendorAlias.create({
      data: {
        partyId: targetPartyId,
        alias: cleanedAlias,
        createdById: actorUserId,
        createdFrom,
      },
      include: {
        party: { select: { id: true, code: true, name: true, isActive: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'VENDOR_ALIAS_CREATED',
      entityType: 'vendor_alias',
      entityId: created.id,
      after: { partyId: targetPartyId, alias: cleanedAlias },
      ip,
      requestId,
    });

    return created;
  });
}

async function deleteVendorAlias(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.vendorAlias.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Vendor alias not found');
    await tx.vendorAlias.delete({ where: { id } });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'VENDOR_ALIAS_DELETED',
      entityType: 'vendor_alias',
      entityId: id,
      before: { partyId: existing.partyId, alias: existing.alias },
      ip,
      requestId,
    });
    return { id, deleted: true };
  });
}

async function listProductAliases(query = {}) {
  const { page, pageSize, skip, take, q } = parsePagination(query, ['createdAt', 'alias'], '-createdAt');
  const where = {};
  if (query.productId) where.productId = query.productId;
  if (q) {
    where.OR = [
      { alias: { contains: q, mode: 'insensitive' } },
      { product: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }
  const [total, items] = await Promise.all([
    prisma.productAlias.count({ where }),
    prisma.productAlias.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        product: { select: { id: true, code: true, name: true, unit: true, isActive: true } },
        createdBy: { select: { id: true, userCode: true, name: true } },
      },
    }),
  ]);
  return { data: items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

async function createProductAlias({ productId, alias, createdFrom = 'MANUAL' }, { actorUserId, ip = null, requestId = null }) {
  const cleanedAlias = String(alias || '').trim();
  if (!cleanedAlias) {
    throw new AppError('VALIDATION_ERROR', 'Alias text is required', [{ field: 'alias', message: 'Required' }]);
  }

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!product) {
      throw new AppError('NOT_FOUND', 'Product not found');
    }

    const dup = await tx.productAlias.findFirst({
      where: { alias: { equals: cleanedAlias, mode: 'insensitive' } },
    });
    if (dup) {
      throw new AppError('CONFLICT', `Alias "${cleanedAlias}" is already mapped to another product`);
    }

    const created = await tx.productAlias.create({
      data: {
        productId,
        alias: cleanedAlias,
        createdById: actorUserId,
        createdFrom,
      },
      include: {
        product: { select: { id: true, code: true, name: true, unit: true, isActive: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCT_ALIAS_CREATED',
      entityType: 'product_alias',
      entityId: created.id,
      after: { productId, alias: cleanedAlias },
      ip,
      requestId,
    });

    return created;
  });
}

async function deleteProductAlias(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.productAlias.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Product alias not found');
    await tx.productAlias.delete({ where: { id } });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PRODUCT_ALIAS_DELETED',
      entityType: 'product_alias',
      entityId: id,
      before: { productId: existing.productId, alias: existing.alias },
      ip,
      requestId,
    });
    return { id, deleted: true };
  });
}

async function listSynonyms(query = {}) {
  const where = {};
  if (query.fieldKey) where.fieldKey = query.fieldKey;
  if (query.language) where.language = query.language;
  if (query.q) where.synonym = { contains: String(query.q).trim(), mode: 'insensitive' };

  return prisma.importFieldSynonym.findMany({
    where,
    orderBy: [{ fieldKey: 'asc' }, { isSystem: 'desc' }, { synonym: 'asc' }],
  });
}

async function createSynonym({ fieldKey, synonym, language = 'EN' }, { actorUserId, ip = null, requestId = null }) {
  const norm = normalizeHeaderText(synonym);
  if (!norm) {
    throw new AppError('VALIDATION_ERROR', 'Synonym cannot be blank', [{ field: 'synonym', message: 'Required' }]);
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.importFieldSynonym.findFirst({
      where: { fieldKey, synonym: norm },
    });
    if (existing) {
      throw new AppError('CONFLICT', `Synonym "${norm}" already exists for ${fieldKey}`);
    }

    const created = await tx.importFieldSynonym.create({
      data: {
        fieldKey,
        synonym: norm,
        language,
        isSystem: false,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'IMPORT_SYNONYM_CREATED',
      entityType: 'import_field_synonym',
      entityId: created.id,
      after: { fieldKey, synonym: norm, language },
      ip,
      requestId,
    });

    return created;
  });
}

async function deleteSynonym(id, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.importFieldSynonym.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Synonym not found');
    if (existing.isSystem) {
      throw new AppError('FORBIDDEN', 'Built-in system synonyms cannot be deleted');
    }
    await tx.importFieldSynonym.delete({ where: { id } });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'IMPORT_SYNONYM_DELETED',
      entityType: 'import_field_synonym',
      entityId: id,
      before: { fieldKey: existing.fieldKey, synonym: existing.synonym },
      ip,
      requestId,
    });
    return { id, deleted: true };
  });
}

module.exports = {
  listTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  listVendorAliases,
  createVendorAlias,
  deleteVendorAlias,
  listProductAliases,
  createProductAlias,
  deleteProductAlias,
  listSynonyms,
  createSynonym,
  deleteSynonym,
};
