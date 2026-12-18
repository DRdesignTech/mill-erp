const DEFAULT_EXPENSE_CATEGORIES = [
  { code: 'TRANSPORT', name: 'Transportation', accountCode: '5100', description: 'Freight and inbound/outbound transport' },
  { code: 'LOADING', name: 'Loading and Unloading', accountCode: '5110', description: 'Godown & vehicle loading/unloading charges' },
  { code: 'LABOUR', name: 'Labour Charges', accountCode: '5120', description: 'Hamali & mill labour wages' },
  { code: 'ELECTRICITY', name: 'Electricity', accountCode: '6001', description: 'Power & utility bills' },
  { code: 'MAINTENANCE', name: 'Machinery Maintenance', accountCode: '6002', description: 'Mill machinery spares & repair' },
  { code: 'PACKAGING', name: 'Packaging', accountCode: '6003', description: 'Bardana, gunny bags & stitching material' },
  { code: 'WAREHOUSE', name: 'Warehouse Expenses', accountCode: '6004', description: 'Godown rent, pest control & storage' },
  { code: 'OFFICE', name: 'Office Expenses', accountCode: '6005', description: 'Stationery, telecom & office admin' },
  { code: 'OTHER', name: 'Other Operational Expenses', accountCode: '6006', description: 'Miscellaneous mill operational expenses' },
];

const DEFAULT_PAYMENT_MODE_RULES = [
  { mode: 'CASH', transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
  { mode: 'UPI', transactionIdRule: 'RECOMMENDED', rrnRule: 'RECOMMENDED', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
  { mode: 'NEFT', transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'RECOMMENDED', instrumentNumberRule: 'OPTIONAL' },
  { mode: 'RTGS', transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'RECOMMENDED', instrumentNumberRule: 'OPTIONAL' },
  { mode: 'IMPS', transactionIdRule: 'OPTIONAL', rrnRule: 'RECOMMENDED', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
  { mode: 'BANK_TRANSFER', transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'RECOMMENDED', instrumentNumberRule: 'OPTIONAL' },
  { mode: 'CHEQUE', transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'REQUIRED' },
  { mode: 'OTHER', transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
];

const M6_APPROVAL_POLICIES = {
  SALES_INVOICE: [
    { name: 'Sales Invoice up to ₹1,00,000 (Accountant)', minAmount: '0.00', maxAmount: '100000.00', autoApprove: false, priority: 10, levelRoles: ['AC'] },
    { name: 'Sales Invoice above ₹1,00,000 (Accountant -> Owner)', minAmount: '100000.01', maxAmount: null, autoApprove: false, priority: 20, levelRoles: ['AC', 'OW'] },
  ],
  SALES_RETURN: [
    { name: 'Sales Return up to ₹50,000 (Accountant)', minAmount: '0.00', maxAmount: '50000.00', autoApprove: false, priority: 10, levelRoles: ['AC'] },
    { name: 'Sales Return above ₹50,000 (Accountant -> Owner)', minAmount: '50000.01', maxAmount: null, autoApprove: false, priority: 20, levelRoles: ['AC', 'OW'] },
  ],
  CREDIT_NOTE: [
    { name: 'Credit Note up to ₹50,000 (Accountant)', minAmount: '0.00', maxAmount: '50000.00', autoApprove: false, priority: 10, levelRoles: ['AC'] },
    { name: 'Credit Note above ₹50,000 (Accountant -> Owner)', minAmount: '50000.01', maxAmount: null, autoApprove: false, priority: 20, levelRoles: ['AC', 'OW'] },
  ],
  RECEIPT: [
    { name: 'Receipt up to ₹1,00,000 (Auto-Approve)', minAmount: '0.00', maxAmount: '100000.00', autoApprove: true, priority: 10, levelRoles: [] },
    { name: 'Receipt above ₹1,00,000 (Owner)', minAmount: '100000.01', maxAmount: null, autoApprove: false, priority: 20, levelRoles: ['OW'] },
  ],
  PAYMENT: [
    { name: 'Payment up to ₹25,000 (Auto-Approve)', minAmount: '0.00', maxAmount: '25000.00', autoApprove: true, priority: 10, levelRoles: [] },
    { name: 'Payment above ₹25,000 (Owner)', minAmount: '25000.01', maxAmount: null, autoApprove: false, priority: 20, levelRoles: ['OW'] },
  ],
  EXPENSE: [
    { name: 'Expense up to ₹10,000 (Auto-Approve)', minAmount: '0.00', maxAmount: '10000.00', autoApprove: true, priority: 10, levelRoles: [] },
    { name: 'Expense above ₹10,000 (Owner)', minAmount: '10000.01', maxAmount: null, autoApprove: false, priority: 20, levelRoles: ['OW'] },
  ],
};

async function seedM6SalesAndFinance(tx, { roleMap, ownerId = null }) {
  let paymentModeRulesCreated = 0;
  for (const rule of DEFAULT_PAYMENT_MODE_RULES) {
    const existing = await tx.paymentModeRule.findUnique({ where: { mode: rule.mode } });
    if (!existing) {
      await tx.paymentModeRule.create({
        data: {
          ...rule,
          isActive: true,
          updatedById: ownerId,
        },
      });
      paymentModeRulesCreated += 1;
    }
  }

  let policiesCreated = 0;
  for (const [entityType, tiers] of Object.entries(M6_APPROVAL_POLICIES)) {
    const existingCount = await tx.approvalPolicy.count({ where: { entityType } });
    if (existingCount > 0) continue;

    for (const tier of tiers) {
      await tx.approvalPolicy.create({
        data: {
          entityType,
          name: tier.name,
          minAmount: tier.minAmount,
          maxAmount: tier.maxAmount,
          isActive: true,
          autoApprove: Boolean(tier.autoApprove),
          priority: tier.priority,
          createdById: ownerId,
          updatedById: ownerId,
          ...(tier.levelRoles.length > 0
            ? {
                levels: {
                  create: tier.levelRoles.map((roleCode, idx) => ({
                    levelNo: idx + 1,
                    approverRoleId: roleMap[roleCode].id,
                    requireDistinctApprover: true,
                  })),
                },
              }
            : {}),
        },
      });
      policiesCreated += 1;
    }
  }

  let expenseCategoriesCreated = 0;
  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    const existing = await tx.expenseCategory.findUnique({ where: { code: cat.code } });
    if (existing) continue;
    const acc = await tx.account.findUnique({ where: { code: cat.accountCode }, select: { id: true } });
    if (!acc) continue;
    await tx.expenseCategory.create({
      data: {
        code: cat.code,
        name: cat.name,
        accountId: acc.id,
        description: cat.description,
        isSystem: true,
        isActive: true,
        createdById: ownerId,
        updatedById: ownerId,
      },
    });
    expenseCategoriesCreated += 1;
  }

  return { paymentModeRulesCreated, policiesCreated, expenseCategoriesCreated };
}

module.exports = {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_PAYMENT_MODE_RULES,
  M6_APPROVAL_POLICIES,
  seedM6SalesAndFinance,
};
