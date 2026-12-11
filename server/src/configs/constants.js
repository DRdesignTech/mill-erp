// Role codes and permission keys aligned strictly with frontend/src/utils/constants.js and permissions.js

const SYSTEM_ROLES = [
  { code: 'OW', name: 'Super Admin / Owner', idLetter: 'O', description: 'Complete system access; manages users, roles, approvals, and settings' },
  { code: 'AC', name: 'Accountant', idLetter: 'A', description: 'Accounting, invoices, receipts, payments, expenses, bank reconciliation, and reports' },
  { code: 'PM', name: 'Purchase Manager', idLetter: 'P', description: 'Purchase entries, Excel import approvals, vendors, and transporters' },
  { code: 'PE', name: 'Purchase Executive', idLetter: 'E', description: 'Field pickups, Excel uploads, and draft purchase entries' },
  { code: 'SM', name: 'Store Manager', idLetter: 'S', description: 'Stock, godowns, inward/outward movements, transfers, and milling production' },
  { code: 'SE', name: 'Sales Executive', idLetter: 'L', description: 'Customers, sales invoices, and sales reports' },
];

const PERMISSION_MODULES = [
  { key: 'admin', permissions: ['admin.users', 'admin.roles', 'admin.activity', 'admin.approvals', 'admin.settings'] },
  { key: 'vendors', permissions: ['vendors.view', 'vendors.create', 'vendors.edit', 'vendors.import', 'vendors.sensitive'] },
  { key: 'customers', permissions: ['customers.view', 'customers.create', 'customers.edit', 'customers.import'] },
  { key: 'imports', permissions: ['imports.view', 'imports.create', 'imports.edit', 'imports.approve'] },
  { key: 'purchases', permissions: ['purchases.view', 'purchases.create', 'purchases.edit', 'purchases.approve', 'purchases.cancel', 'purchases.export'] },
  { key: 'pickups', permissions: ['pickups.view', 'pickups.create', 'pickups.edit'] },
  { key: 'inventory', permissions: ['inventory.view', 'inventory.create', 'inventory.edit', 'production.view', 'production.edit'] },
  { key: 'sales', permissions: ['sales.view', 'sales.create', 'sales.edit', 'sales.cancel', 'sales.notes', 'sales.export'] },
  { key: 'receipts', permissions: ['receipts.view', 'receipts.create', 'receipts.edit', 'receipts.approve', 'receipts.cancel', 'receipts.screenshots'] },
  { key: 'payments', permissions: ['payments.view', 'payments.create', 'payments.edit', 'payments.approve', 'payments.cancel', 'expenses.view', 'expenses.create', 'expenses.approve'] },
  { key: 'accounting', permissions: ['accounting.view', 'accounting.create', 'accounting.edit'] },
  { key: 'bank', permissions: ['bank.view', 'bank.create', 'bank.approve'] },
  { key: 'reports', permissions: ['reports.view', 'reports.purchase', 'reports.sales', 'reports.pickup', 'reports.stock', 'reports.finance', 'reports.export'] },
  { key: 'documents', permissions: ['documents.view', 'documents.financial'] },
];

const ALL_PERMISSIONS = PERMISSION_MODULES.flatMap((mod) =>
  mod.permissions.map((permKey) => {
    const [moduleName, actionName] = permKey.split('.');
    return {
      key: permKey,
      module: moduleName,
      action: actionName,
      description: `${moduleName} ${actionName} permission`,
    };
  })
);

const DEFAULT_ROLE_PERMISSIONS = {
  OW: ALL_PERMISSIONS.map((p) => p.key),
  AC: [
    'vendors.view', 'vendors.sensitive', 'customers.view', 'imports.view',
    'purchases.view', 'purchases.approve', 'purchases.export', 'pickups.view', 'inventory.view',
    'sales.view', 'sales.create', 'sales.edit', 'sales.notes', 'sales.export',
    'receipts.view', 'receipts.create', 'receipts.edit', 'receipts.approve', 'receipts.screenshots',
    'payments.view', 'payments.create', 'payments.edit', 'payments.approve',
    'expenses.view', 'expenses.create', 'expenses.approve',
    'accounting.view', 'accounting.create', 'accounting.edit',
    'bank.view', 'bank.create', 'bank.approve',
    'reports.view', 'reports.purchase', 'reports.sales', 'reports.pickup', 'reports.stock', 'reports.finance', 'reports.export',
    'documents.view', 'documents.financial',
  ],
  PM: [
    'vendors.view', 'vendors.create', 'vendors.edit', 'vendors.import', 'vendors.sensitive',
    'imports.view', 'imports.create', 'imports.edit', 'imports.approve',
    'purchases.view', 'purchases.create', 'purchases.edit', 'purchases.approve', 'purchases.export',
    'pickups.view', 'pickups.create', 'pickups.edit', 'inventory.view', 'payments.view',
    'reports.view', 'reports.purchase', 'reports.export', 'documents.view',
  ],
  PE: [
    'vendors.view', 'imports.view', 'imports.create', 'imports.edit',
    'purchases.view', 'purchases.create', 'purchases.edit',
    'pickups.view', 'pickups.create', 'pickups.edit',
    'reports.view', 'reports.pickup', 'documents.view',
  ],
  SM: [
    'purchases.view', 'pickups.view',
    'inventory.view', 'inventory.create', 'inventory.edit', 'production.view', 'production.edit',
    'sales.view', 'reports.view', 'reports.stock', 'documents.view',
  ],
  SE: [
    'customers.view', 'customers.create', 'customers.edit', 'customers.import',
    'inventory.view', 'sales.view', 'sales.create', 'sales.edit', 'sales.export',
    'receipts.view', 'reports.view', 'reports.sales', 'documents.view',
  ],
};

const DEFAULT_NUMBER_SERIES_CODES = ['PUR', 'INV', 'RCT', 'PAY', 'EXP', 'PKP', 'JV', 'CN', 'DN'];

const DEFAULT_SETTINGS = {
  company: {
    companyName: 'Julfkar Rice & Pulses Mill',
    legalName: 'Julfkar Agro Milling Industries Pvt. Ltd.',
    gstin: '27AABCD1234E1Z5',
    pan: 'AABCD1234E',
    state: 'Maharashtra',
    stateCode: '27',
    address: 'Plot G-14, MIDC Agro Processing Zone, Gondia - 441614, Maharashtra',
    phone: '9822000000',
    email: 'office@demomill.in',
  },
  operations: {
    financialYearStartMonth: 4,
    bagWeightKg: 50,
    makerCheckerEnabled: true,
  },
};

module.exports = {
  SYSTEM_ROLES,
  PERMISSION_MODULES,
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_NUMBER_SERIES_CODES,
  DEFAULT_SETTINGS,
};
