const STOCK_ADJUSTMENT_POLICY_TIERS = [
  {
    name: 'Tier 1: Stock Adjustment <= 100 kg (Purchase Manager)',
    minAmount: '0.00',
    maxAmount: '100.00',
    priority: 10,
    levelRoles: ['PM'],
  },
  {
    name: 'Tier 2: Stock Adjustment > 100 kg (Purchase Manager -> Owner)',
    minAmount: '100.01',
    maxAmount: null,
    priority: 20,
    levelRoles: ['PM', 'OW'],
  },
];

async function seedM5InventoryAndPickups(tx, { roleMap, ownerId = null }) {
  let adjustmentPoliciesCreated = 0;

  const existingAdjPolicies = await tx.approvalPolicy.count({
    where: { entityType: 'STOCK_ADJUSTMENT' },
  });
  if (existingAdjPolicies === 0) {
    for (const tier of STOCK_ADJUSTMENT_POLICY_TIERS) {
      await tx.approvalPolicy.create({
        data: {
          entityType: 'STOCK_ADJUSTMENT',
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
      adjustmentPoliciesCreated += 1;
    }
  }

  let thresholdsSynced = 0;
  const productsWithMin = await tx.product.findMany({
    where: { minStock: { gt: 0 } },
    select: { id: true, minStock: true },
  });

  for (const prod of productsWithMin) {
    const existing = await tx.stockThreshold.findFirst({
      where: { warehouseId: null, productId: prod.id },
      select: { id: true },
    });
    if (!existing) {
      await tx.stockThreshold.create({
        data: {
          warehouseId: null,
          productId: prod.id,
          minStockKg: prod.minStock,
          isActive: true,
          updatedById: ownerId,
        },
      });
      thresholdsSynced += 1;
    }
  }

  return {
    adjustmentPoliciesCreated,
    thresholdsSynced,
  };
}

module.exports = {
  seedM5InventoryAndPickups,
};
