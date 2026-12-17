const { prisma } = require('../lib/prisma');
const { DEFAULT_SETTINGS } = require('../configs/constants');
const { AppError } = require('../utils/errors');
const { logActivity } = require('./activity.service');

async function getSettings() {
  const rows = await prisma.appSetting.findMany({
    orderBy: { key: 'asc' },
  });

  const out = {};
  const versions = {};
  for (const row of rows) {
    out[row.key] = row.value;
    versions[row.key] = row.version;
  }

  return {
    company: out.company || DEFAULT_SETTINGS.company,
    operations: out.operations || DEFAULT_SETTINGS.operations,
    purchase: out.purchase || DEFAULT_SETTINGS.purchase,
    approval: out.approval || DEFAULT_SETTINGS.approval,
    import: out.import || DEFAULT_SETTINGS.import,
    pickups: { ...DEFAULT_SETTINGS.pickups, ...(out.pickups || {}) },
    inventory: { ...DEFAULT_SETTINGS.inventory, ...(out.inventory || {}) },
    versions,
  };
}

async function updateSettings(payload, { actorUserId, actorRoleCode = null, ip = null, requestId = null }) {
  const allowedKeys = ['company', 'operations', 'purchase', 'approval', 'import', 'pickups', 'inventory'];
  const keysToUpdate = allowedKeys.filter((k) => payload[k] !== undefined);

  if (keysToUpdate.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Provide at least one settings section (company, operations, purchase, approval, import, pickups, or inventory)', [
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
