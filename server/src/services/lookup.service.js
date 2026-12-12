const { prisma } = require('../lib/prisma');

async function lookupParties({ type, q = '' } = {}, allowedTypes = ['VENDOR', 'CUSTOMER', 'TRANSPORTER']) {
  const where = {
    isActive: true,
    type: type ? type : { in: allowedTypes },
  };
  if (q && q.trim()) {
    const term = q.trim();
    where.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { code: { contains: term, mode: 'insensitive' } },
      { gstin: { contains: term, mode: 'insensitive' } },
    ];
  }

  return prisma.party.findMany({
    where,
    take: 50,
    orderBy: { name: 'asc' },
    select: {
      id: true,
      code: true,
      type: true,
      name: true,
      mobile: true,
      gstin: true,
      state: true,
      vendorTypeId: true,
    },
  });
}

async function lookupProducts({ q = '', categoryId } = {}) {
  const where = { isActive: true };
  if (categoryId) where.categoryId = categoryId;
  if (q && q.trim()) {
    const term = q.trim();
    where.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { code: { contains: term, mode: 'insensitive' } },
      { hsnCode: { contains: term, mode: 'insensitive' } },
    ];
  }

  return prisma.product.findMany({
    where,
    take: 100,
    orderBy: { name: 'asc' },
    select: {
      id: true,
      code: true,
      name: true,
      unit: true,
      bagWeightKg: true,
      hsnCode: true,
      gstRate: true,
      category: { select: { id: true, code: true, name: true } },
    },
  });
}

async function lookupWarehouses() {
  return prisma.warehouse.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    select: {
      id: true,
      code: true,
      name: true,
      isDefault: true,
    },
  });
}

async function lookupVendorTypes() {
  return prisma.vendorType.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
    },
  });
}

module.exports = {
  lookupParties,
  lookupProducts,
  lookupWarehouses,
  lookupVendorTypes,
};
