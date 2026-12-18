const { prisma } = require('../lib/prisma');
const { DEFAULT_SETTINGS } = require('../configs/constants');
const { AppError } = require('../utils/errors');
const { logActivity } = require('./activity.service');

async function getSettings(tx = null) {
  const client = tx || prisma;
  const rows = await client.appSetting.findMany({
    orderBy: { key: 'asc' },
  });

  const out = {};
  const versions = {};
  for (const row of rows) {
    out[row.key] = row.value;
    versions[row.key] = row.version;
  }

  return {
    company: { ...DEFAULT_SETTINGS.company, ...(out.company || {}) },
    operations: { ...DEFAULT_SETTINGS.operations, ...(out.operations || {}) },
    purchase: { ...DEFAULT_SETTINGS.purchase, ...(out.purchase || {}) },
    approval: { ...DEFAULT_SETTINGS.approval, ...(out.approval || {}) },
    import: { ...DEFAULT_SETTINGS.import, ...(out.import || {}) },
    pickups: { ...DEFAULT_SETTINGS.pickups, ...(out.pickups || {}) },
    inventory: { ...DEFAULT_SETTINGS.inventory, ...(out.inventory || {}) },
    sales: { ...DEFAULT_SETTINGS.sales, ...(out.sales || {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(out.finance || {}) },
    books: { ...DEFAULT_SETTINGS.books, ...(out.books || {}) },
    bank: { ...DEFAULT_SETTINGS.bank, ...(out.bank || {}) },
    versions,
  };
}

async function updateSettings(payload, { actorUserId, actorRoleCode = null, ip = null, requestId = null }) {
  const allowedKeys = ['company', 'operations', 'purchase', 'approval', 'import', 'pickups', 'inventory', 'sales', 'finance', 'books', 'bank'];
  const keysToUpdate = allowedKeys.filter((k) => payload[k] !== undefined);

  if (keysToUpdate.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Provide at least one settings section (company, operations, purchase, approval, import, pickups, inventory, sales, finance, books, or bank)', [
      { field: 'body', message: 'Nothing to update' },
    ]);
  }

  if (
    payload.inventory?.allowNegativeStock !== undefined
    && actorRoleCode
    && actorRoleCode !== 'OW'
  ) {
    throw new AppError('FORBIDDEN', 'Only Owner (OW) may change allowNegativeStock setting');
  }

  await prisma.$transaction(async (tx) => {
    for (const key of keysToUpdate) {
      const existing = await tx.appSetting.findUnique({ where: { key } });
      const expectedVersion = payload.versions?.[key];
      if (existing && expectedVersion !== undefined && expectedVersion !== existing.version) {
        throw new AppError('CONFLICT', `Settings section "${key}" was modified by another request`);
      }

      const nextValue = {
        ...(existing?.value || DEFAULT_SETTINGS[key]),
        ...payload[key],
      };

      if (existing) {
        await tx.appSetting.update({
          where: { key },
          data: {
            value: nextValue,
            version: { increment: 1 },
            updatedById: actorUserId,
          },
        });
      } else {
        await tx.appSetting.create({
          data: {
            key,
            value: nextValue,
            updatedById: actorUserId,
          },
        });
      }

      await logActivity(tx, {
        userId: actorUserId,
        action: 'SETTINGS_UPDATED',
        entityType: 'app_setting',
        entityId: key,
        before: existing ? existing.value : null,
        after: nextValue,
        ip,
        requestId,
      });
    }
  });

  return getSettings();
}

module.exports = {
  getSettings,
  updateSettings,
};
