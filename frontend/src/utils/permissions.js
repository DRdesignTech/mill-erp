// Permission keys mapped from Section 3 permission matrix.
// Owner can edit this matrix live in /admin/roles; menus, routes, buttons and widgets read from it.

export const PERMISSION_MODULES = [
  {
    key: 'admin',
    label: 'Users, Roles, Settings & Activity Log',
    permissions: ['admin.users', 'admin.roles', 'admin.activity', 'admin.approvals', 'admin.settings'],
  },
  {
    key: 'vendors',
    label: 'Vendors & Transporters',
    permissions: ['vendors.view', 'vendors.create', 'vendors.edit', 'vendors.import', 'vendors.sensitive'],
  },
  {
    key: 'customers',
    label: 'Customers',
    permissions: ['customers.view', 'customers.create', 'customers.edit', 'customers.import'],
  },
  {
    key: 'imports',
    label: 'Excel Upload & Review',
    permissions: ['imports.view', 'imports.create', 'imports.edit', 'imports.approve'],
  },
  {
    key: 'purchases',
    label: 'Purchases & Returns',
    permissions: ['purchases.view', 'purchases.create', 'purchases.edit', 'purchases.approve', 'purchases.cancel', 'purchases.export'],
  },
  {
    key: 'pickups',
    label: 'Pickup & Transport',
    permissions: ['pickups.view', 'pickups.create', 'pickups.edit'],
  },
  {
    key: 'inventory',
    label: 'Inventory & Production',
    permissions: ['inventory.view', 'inventory.create', 'inventory.edit', 'production.view', 'production.edit'],
  },
  {
    key: 'sales',
    label: 'Sales Invoices, Returns & Notes',
    permissions: ['sales.view', 'sales.create', 'sales.edit', 'sales.cancel', 'sales.notes', 'sales.export'],
  },
  {
    key: 'receipts',
    label: 'Receipts & Payment Screenshots',
    permissions: ['receipts.view', 'receipts.create', 'receipts.edit', 'receipts.approve', 'receipts.cancel', 'receipts.screenshots'],
  },
  {
    key: 'payments',
    label: 'Vendor Payments & Expenses',
    permissions: ['payments.view', 'payments.create', 'payments.edit', 'payments.approve', 'payments.cancel', 'expenses.view', 'expenses.create', 'expenses.approve'],
  },
  {
    key: 'accounting',
    label: 'Accounting & Ledgers',
    permissions: ['accounting.view', 'accounting.create', 'accounting.edit'],
  },
  {
    key: 'bank',
    label: 'Bank Reconciliation',
    permissions: ['bank.view', 'bank.create', 'bank.approve'],
  },
  {
    key: 'reports',
    label: 'Reports',
    permissions: [
      'reports.view',
      'reports.purchase',
      'reports.sales',
      'reports.pickup',
      'reports.stock',
      'reports.finance',
      'reports.export',
    ],
  },
  {
    key: 'documents',
    label: 'Document Centre',
    permissions: ['documents.view', 'documents.financial'],
  },
];

export const ALL_PERMISSIONS = PERMISSION_MODULES.flatMap((m) => m.permissions);

export const DEFAULT_ROLE_PERMISSIONS = {
  OW: [...ALL_PERMISSIONS],
  AC: [
    'vendors.view',
    'vendors.sensitive',
    'customers.view',
    'imports.view',
    'purchases.view',
    'purchases.approve',
    'purchases.export',
    'pickups.view',
    'inventory.view',
    'sales.view',
    'sales.create',
    'sales.edit',
    'sales.notes',
    'sales.export',
    'receipts.view',
    'receipts.create',
    'receipts.edit',
    'receipts.approve',
    'receipts.screenshots',
    'payments.view',
    'payments.create',
    'payments.edit',
    'payments.approve',
    'expenses.view',
    'expenses.create',
    'expenses.approve',
    'accounting.view',
    'accounting.create',
    'accounting.edit',
    'bank.view',
    'bank.create',
    'bank.approve',
    'reports.view',
    'reports.purchase',
    'reports.sales',
    'reports.pickup',
    'reports.stock',
    'reports.finance',
    'reports.export',
    'documents.view',
    'documents.financial',
  ],
  PM: [
    'vendors.view',
    'vendors.create',
    'vendors.edit',
    'vendors.import',
    'vendors.sensitive',
    'imports.view',
    'imports.create',
    'imports.edit',
    'imports.approve',
    'purchases.view',
    'purchases.create',
    'purchases.edit',
    'purchases.approve',
    'purchases.export',
    'pickups.view',
    'pickups.create',
    'pickups.edit',
    'inventory.view',
    'payments.view',
    'reports.view',
    'reports.purchase',
    'reports.export',
    'documents.view',
  ],
  PE: [
    'vendors.view',
    'imports.view',
    'imports.create',
    'imports.edit',
    'purchases.view',
    'purchases.create',
    'purchases.edit',
    'pickups.view',
    'pickups.create',
    'pickups.edit',
    'reports.view',
    'reports.pickup',
    'documents.view',
  ],
  SM: [
    'purchases.view',
    'pickups.view',
    'inventory.view',
    'inventory.create',
    'inventory.edit',
    'production.view',
    'production.edit',
    'sales.view',
    'reports.view',
    'reports.stock',
    'documents.view',
  ],
  SE: [
    'customers.view',
    'customers.create',
    'customers.edit',
    'customers.import',
    'inventory.view',
    'sales.view',
    'sales.create',
    'sales.edit',
    'sales.export',
    'receipts.view',
    'reports.view',
    'reports.sales',
    'documents.view',
  ],
};

export function hasPermission(roleCode, permissionKey, rolePermissionsMap = DEFAULT_ROLE_PERMISSIONS) {
  if (!roleCode || !permissionKey) return false;
  if (roleCode === 'OW') {
    const owPerms = rolePermissionsMap?.OW;
    return Array.isArray(owPerms) ? owPerms.includes(permissionKey) : true;
  }
  const list = rolePermissionsMap?.[roleCode] || DEFAULT_ROLE_PERMISSIONS[roleCode] || [];
  return list.includes(permissionKey);
}

export function hasAnyPermission(roleCode, permissionKeys = [], rolePermissionsMap = DEFAULT_ROLE_PERMISSIONS) {
  return permissionKeys.some((key) => hasPermission(roleCode, key, rolePermissionsMap));
}
