const bcrypt = require('bcryptjs');
const { prisma, disconnectDb } = require('../src/lib/prisma');
const env = require('../src/configs/env');
const {
  SYSTEM_ROLES,
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_NUMBER_SERIES_CODES,
  DEFAULT_SETTINGS,
} = require('../src/configs/constants');
const { getIstYearTwoDigits, getFinancialYearLabel } = require('../src/utils/dates');
const { generateUserCode } = require('../src/utils/userCode');
const { ensureOwnerFromEnv } = require('./seedOwner');
const {
  seedMasterSeries,
  seedVendorTypes,
  seedCategoriesAndStarterProducts,
  seedDefaultWarehouse,
  seedSampleMasters,
} = require('./seedMasters');
const { seedAccounting } = require('./seedAccounting');
const { seedPurchases } = require('./seedPurchases');
const { seedImports } = require('./seedImports');
const { seedM5InventoryAndPickups } = require('./seedM5');
const { seedM6SalesAndFinance } = require('./seedM6');
const { ensureDefaultRules } = require('../src/services/notifications/notificationService');

const DEMO_USERS_META = [
  { roleCode: 'AC', name: 'Priya Nair', email: 'accounts@demo.in', mobile: '9822000002', designation: 'Senior Accountant' },
  { roleCode: 'PM', name: 'Vikram Deshmukh', email: 'purchase.manager@demo.in', mobile: '9822000003', designation: 'Purchase Manager' },
  { roleCode: 'PE', name: 'Ramesh Verma', email: 'purchase.exec@demo.in', mobile: '9822000004', designation: 'Field Purchase Executive' },
  { roleCode: 'SM', name: 'Mahesh Kulkarni', email: 'store@demo.in', mobile: '9822000005', designation: 'Godown & Store Manager' },
  { roleCode: 'SE', name: 'Anjali Joshi', email: 'sales@demo.in', mobile: '9822000006', designation: 'Sales Executive' },
];

async function seedRolesAndPermissions(tx) {
  const roleMap = {};
  for (const r of SYSTEM_ROLES) {
    const role = await tx.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: true,
        idLetter: r.idLetter,
      },
    });
    roleMap[r.code] = role;
  }

  const existingPerms = await tx.permission.findMany();
  const permMap = Object.fromEntries(existingPerms.map((p) => [p.key, p]));
  const newlyCreatedPermKeys = new Set();

  for (const p of ALL_PERMISSIONS) {
    if (!permMap[p.key]) {
      newlyCreatedPermKeys.add(p.key);
      permMap[p.key] = await tx.permission.create({ data: p });
    }
  }

  for (const [roleCode, keys] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    const role = roleMap[roleCode];
    const existingCount = await tx.rolePermission.count({ where: { roleId: role.id } });
    // Seed full defaults on empty roles, or attach only newly introduced permissions (preserving Owner edits)
    const keysToSeed = existingCount === 0 ? keys : keys.filter((k) => newlyCreatedPermKeys.has(k));
    if (keysToSeed.length > 0) {
      await tx.rolePermission.createMany({
        data: keysToSeed.map((key) => ({
          roleId: role.id,
          permissionId: permMap[key].id,
        })),
        skipDuplicates: true,
      });
    }
  }

  return roleMap;
}

async function seedCountersAndSeries(tx) {
  const yearCode = getIstYearTwoDigits(new Date());
  for (const r of SYSTEM_ROLES) {
    await tx.userCodeCounter.upsert({
      where: {
        yearCode_roleLetter: { yearCode, roleLetter: r.idLetter },
      },
      update: {},
      create: {
        yearCode,
        roleLetter: r.idLetter,
        lastValue: -1,
      },
    });
  }

  const fy = getFinancialYearLabel(new Date(), DEFAULT_SETTINGS.operations.financialYearStartMonth);
  for (const code of DEFAULT_NUMBER_SERIES_CODES) {
    await tx.numberSeries.upsert({
      where: {
        code_financialYear: { code, financialYear: fy },
      },
      update: {},
      create: {
        code,
        financialYear: fy,
        prefix: `${code}/${fy}/`,
        lastNumber: 0,
        padding: 4,
      },
    });
  }
}

async function seedDefaultSettings(tx) {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await tx.appSetting.findUnique({ where: { key } });
    if (!existing) {
      await tx.appSetting.create({
        data: { key, value },
      });
    }
  }
}

async function seedDemoUsers(tx, roleMap, options = {}) {
  const isProd = env.NODE_ENV === 'production';
  const enabled = options.seedDemoUsers !== undefined ? options.seedDemoUsers : env.SEED_DEMO_USERS;
  if (isProd || !enabled) {
    return [];
  }

  const demoPassword = options.demoPassword || env.DEMO_USER_PASSWORD;
  if (!demoPassword) {
    throw new Error('DEMO_USER_PASSWORD must be set when SEED_DEMO_USERS=true.');
  }

  const passwordHash = await bcrypt.hash(demoPassword, 12);
  const created = [];

  for (const meta of DEMO_USERS_META) {
    const existing = await tx.user.findUnique({ where: { email: meta.email } });
    if (existing) {
      created.push(existing);
      continue;
    }

    const role = roleMap[meta.roleCode];
    const userCode = await generateUserCode(tx, meta.roleCode, new Date(), env.USER_CODE_PREFIX);
    const user = await tx.user.create({
      data: {
        userCode,
        name: meta.name,
        email: meta.email,
        mobile: meta.mobile,
        designation: meta.designation,
        passwordHash,
        roleId: role.id,
        isActive: true,
        mustChangePassword: false,
      },
    });
    created.push(user);
  }

  return created;
}

async function seedDatabase(options = {}) {
  return prisma.$transaction(async (tx) => {
    const roleMap = await seedRolesAndPermissions(tx);
    await seedCountersAndSeries(tx);
    await seedDefaultSettings(tx);
    const ownerResult = await ensureOwnerFromEnv(tx, roleMap.OW, options);
    const demoUsers = await seedDemoUsers(tx, roleMap, options);

    await seedMasterSeries(tx);
    const vendorTypes = await seedVendorTypes(tx);
    const categories = await seedCategoriesAndStarterProducts(tx);
    const defaultWarehouse = await seedDefaultWarehouse(tx);
    const sampleMasters = await seedSampleMasters(tx, vendorTypes, options);
    const accounting = await seedAccounting(tx, {
      ownerId: ownerResult.owner.id,
      fyStartMonth: DEFAULT_SETTINGS.operations.financialYearStartMonth,
      seedDemoUsers: options.seedDemoUsers,
      seedDemoJournals: options.seedDemoJournals,
    });
    const purchases = await seedPurchases(tx, {
      roleMap,
      ownerId: ownerResult.owner.id,
      options,
    });
    const imports = await seedImports(tx);
    const m5 = await seedM5InventoryAndPickups(tx, {
      roleMap,
      ownerId: ownerResult.owner.id,
    });
    const m6 = await seedM6SalesAndFinance(tx, {
      roleMap,
      ownerId: ownerResult.owner.id,
    });
    await ensureDefaultRules(tx);

    return {
      rolesCount: Object.keys(roleMap).length,
      permissionsCount: ALL_PERMISSIONS.length,
      ownerUserCode: ownerResult.owner.userCode,
      ownerStatus: ownerResult.status,
      demoUsersCount: demoUsers.length,
      categoriesCount: categories.length,
      defaultWarehouseCode: defaultWarehouse.code,
      sampleMasters,
      accounting,
      purchases,
      imports,
      m5,
      m6,
    };
  }, { timeout: 60000, maxWait: 15000 });
}

if (require.main === module) {
  seedDatabase()
    .then((summary) => {
      console.log('Seed completed successfully:', summary);
      return disconnectDb();
    })
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('Seed failed:', err.message);
      await disconnectDb();
      process.exit(1);
    });
}

module.exports = {
  seedDatabase,
};
