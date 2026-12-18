const env = require('../src/configs/env');
const { DEFAULT_SETTINGS } = require('../src/configs/constants');
const { getTodayIstDateString, parseCalendarDate } = require('../src/utils/dates');

const DEFAULT_POLICY_TIERS = [
  {
    name: 'Tier 1: Up to ₹50,000 (Purchase Manager)',
    minAmount: '0.00',
    maxAmount: '50000.00',
    priority: 10,
    levelRoles: ['PM'],
  },
  {
    name: 'Tier 2: ₹50,000.01 to ₹5,00,000 (Purchase Manager -> Accountant)',
    minAmount: '50000.01',
    maxAmount: '500000.00',
    priority: 20,
    levelRoles: ['PM', 'AC'],
  },
  {
    name: 'Tier 3: Above ₹5,00,000 (Purchase Manager -> Accountant -> Owner)',
    minAmount: '500000.01',
    maxAmount: null,
    priority: 30,
    levelRoles: ['PM', 'AC', 'OW'],
  },
];

async function seedDefaultApprovalPolicies(tx, roleMap, ownerId = null) {
  let createdCount = 0;

  for (const entityType of ['PURCHASE', 'PURCHASE_RETURN']) {
    const existingCount = await tx.approvalPolicy.count({ where: { entityType } });
    if (existingCount > 0) continue;

    for (const tier of DEFAULT_POLICY_TIERS) {
      await tx.approvalPolicy.create({
        data: {
          entityType,
          name: tier.name,
          minAmount: tier.minAmount,
          maxAmount: tier.maxAmount,
          isActive: true,
          priority: tier.priority,
          createdById: ownerId,
          updatedById: ownerId,
          levels: {
            create: tier.levelRoles.map((roleCode, idx) => ({
              levelNo: idx + 1,
              approverRoleId: roleMap[roleCode].id,
              requireDistinctApprover: true,
            })),
          },
        },
      });
      createdCount += 1;
    }
  }

  return createdCount;
}

async function seedSamplePurchases(tx, { ownerId, fyStartMonth = 4, options = {} }) {
  const isProd = env.NODE_ENV === 'production';
  const enabled = options.seedSamplePurchases !== undefined
    ? options.seedSamplePurchases
    : (options.seedSampleMasters !== undefined ? options.seedSampleMasters : env.SEED_SAMPLE_MASTERS);

  if (isProd || !enabled) {
    return { created: 0, skipped: true };
  }

  const existingCount = await tx.purchase.count();
  if (existingCount > 0) {
    return { created: 0, skipped: true };
  }

  const vendor = await tx.party.findFirst({ where: { type: 'VENDOR', isActive: true }, orderBy: { createdAt: 'asc' } });
  const product = await tx.product.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  if (!vendor || !product) {
    return { created: 0, skipped: true };
  }

  const peUser = await tx.user.findFirst({ where: { role: { code: 'PE' }, isActive: true } });
  const creatorId = peUser?.id || ownerId;
  const today = parseCalendarDate(getTodayIstDateString()) || new Date();

  await tx.purchase.create({
    data: {
      purchaseDate: today,
      vendorId: vendor.id,
      billNumber: 'DEMO-BILL-001',
      billDate: today,
      status: 'DRAFT',
      paymentStatus: 'UNPAID',
      subtotal: '28500.00',
      chargesAdd: '150.00',
      chargesDeduct: '0.00',
      taxTotal: '0.00',
      roundOff: '0.00',
      netPayable: '28650.00',
      remarks: 'Sample draft mandi purchase',
      createdById: creatorId,
      updatedById: creatorId,
      lines: {
        create: [
          {
            lineNo: 1,
            productId: product.id,
            quantity: '10.000',
            unit: 'QUINTAL',
            weightKg: '1000.000',
            rate: '2850.00',
            amount: '28500.00',
            taxRate: '0.00',
            taxAmount: '0.00',
          },
        ],
      },
      charges: {
        create: [
          {
            lineNo: 1,
            chargeType: 'LOADING',
            amount: '150.00',
            direction: 'ADD',
            remarks: 'Sample loading charge',
          },
        ],
      },
    },
  });

  return { created: 1, skipped: false, fyStartMonth };
}

async function seedPurchases(tx, { roleMap, ownerId, options = {} }) {
  const policiesCreated = await seedDefaultApprovalPolicies(tx, roleMap, ownerId);
  const fyStartMonth = DEFAULT_SETTINGS.operations.financialYearStartMonth;
  const sampleResult = await seedSamplePurchases(tx, { ownerId, fyStartMonth, options });

  return {
    policiesCreated,
    samplePurchasesCreated: sampleResult.created,
  };
}

module.exports = {
  seedPurchases,
  seedDefaultApprovalPolicies,
  DEFAULT_POLICY_TIERS,
};
