/**
 * TallyPrime-aligned keyboard shortcuts for Mill ERP.
 * Browser-conflicting keys (F5 refresh, F11 fullscreen, F12 devtools, Ctrl+N new window)
 * are mapped to safe Alt equivalents so users never lose browser tabs or work.
 */

export const SHORTCUT_GROUPS = [
  {
    title: 'Accounting Vouchers & Daily Entry',
    items: [
      { keys: ['F4'], label: 'Contra / Cash & Bank Transfer', to: '/accounting/vouchers', perm: 'accounting.view' },
      { keys: ['Alt', '5'], label: 'Payments & Advances (safe alt for F5)', to: '/payments', perm: 'payments.view' },
      { keys: ['F6'], label: 'New Customer Receipt', to: '/receipts/new', perm: 'receipts.create' },
      { keys: ['F7'], label: 'Journal Entries', to: '/accounting/vouchers', perm: 'accounting.view' },
      { keys: ['F8'], label: 'New Sales Invoice', to: '/sales/invoices/new', perm: 'sales.create' },
      { keys: ['F9'], label: 'New Purchase Entry', to: '/purchases/new', perm: 'purchases.create' },
      { keys: ['F10'], label: 'All Vouchers / Go To Menu', action: 'openMenu' },
      { keys: ['Alt', 'A'], label: 'Add / New Entry on Current Page', action: 'addNew' },
      { keys: ['Alt', '2'], label: 'Duplicate Current Voucher', action: 'duplicate' },
      { keys: ['Alt', 'X'], label: 'Cancel Current Voucher (with confirm)', action: 'cancelVoucher' },
    ],
  },
  {
    title: 'Returns, Inventory & Milling',
    items: [
      { keys: ['Alt', 'F5'], label: 'Purchase Return / Debit Note', to: '/purchase-returns/new', permsAny: ['purchases.return.create', 'purchases.edit'] },
      { keys: ['Alt', 'F6'], label: 'Sales Return / Credit Note', to: '/sales/returns/new', perm: 'sales.notes' },
      { keys: ['Alt', 'F7'], label: 'Stock Transfers & Adjustments', to: '/inventory/transfers', permsAny: ['inventory.edit', 'inventory.transfer'] },
      { keys: ['Alt', 'F8'], label: 'Inward, Outward & Dispatch', to: '/inventory/movements', perm: 'inventory.edit' },
      { keys: ['Alt', 'F9'], label: 'Material Pickups (Inward Receipt)', to: '/pickups', perm: 'pickups.view' },
      { keys: ['Ctrl', 'F7'], label: 'Physical Stock / Adjustments', to: '/inventory/transfers', permsAny: ['inventory.edit', 'inventory.transfer'] },
      { keys: ['Alt', 'V'], label: 'Milling / Production Batches', to: '/production', perm: 'production.view' },
      { keys: ['Alt', 'S'], label: 'Stock Overview', to: '/inventory/stock', perm: 'inventory.view' },
    ],
  },
  {
    title: 'Navigation & Masters',
    items: [
      { keys: ['Alt', 'Shift', 'D'], label: 'Dashboard (safe alt — avoids Alt+D)', to: '/dashboard' },
      { keys: ['Alt', 'D'], label: 'Dashboard', to: '/dashboard' },
      { keys: ['Alt', 'Shift', 'C'], label: 'New Customer', to: '/customers/new', perm: 'customers.create' },
      { keys: ['Alt', 'Shift', 'V'], label: 'New Vendor', to: '/vendors/new', perm: 'vendors.create' },
      { keys: ['Alt', 'Shift', 'T'], label: 'Transporters', to: '/transporters', perm: 'vendors.view' },
      { keys: ['Alt', 'G'], label: 'Global Search / Go To', action: 'focusSearch' },
      { keys: ['Ctrl', 'K'], label: 'Quick Search (Vouchers & Parties)', action: 'focusSearch' },
      { keys: ['Alt', 'K'], label: 'Company Settings (safe alt for F11)', to: '/admin/settings', perm: 'admin.settings' },
      { keys: ['Ctrl', 'Alt', 'N'], label: 'Notifications', to: '/notifications' },
      { keys: ['F1'], label: 'Open User Manual & Guide', action: 'openGuide' },
      { keys: ['Shift', '?'], label: 'Keyboard Shortcuts Cheat Sheet', action: 'openMenu' },
    ],
  },
  {
    title: 'Mill ERP Quick Jump (Alt + Shift)',
    items: [
      { keys: ['Alt', 'Shift', 'P'], label: 'Material Pickups', to: '/pickups', perm: 'pickups.view' },
      { keys: ['Alt', 'Shift', 'M'], label: 'Mandi Excel Import', to: '/purchase-imports/new', perm: 'imports.create' },
      { keys: ['Alt', 'Shift', 'A'], label: 'Approvals Inbox', to: '/approvals', permsAny: ['purchases.approve', 'purchases.return.approve', 'imports.purchases.approve', 'receipts.approve', 'payments.approve'] },
      { keys: ['Alt', 'Shift', 'G'], label: 'Godown / Warehouse Management', to: '/inventory/warehouses', perm: 'inventory.edit' },
      { keys: ['Alt', 'Shift', 'B'], label: 'Bank Reconciliation', to: '/bank/statements', perm: 'bank.view' },
      { keys: ['Alt', 'Shift', 'E'], label: 'Expenses', to: '/expenses', perm: 'expenses.view' },
      { keys: ['Alt', 'Shift', 'R'], label: 'Reports Hub', to: '/reports', perm: 'reports.view' },
      { keys: ['Alt', 'Shift', 'L'], label: 'Party & Account Ledgers', to: '/accounting/ledgers', perm: 'accounting.view' },
      { keys: ['Alt', 'Shift', 'O'], label: 'Daily, Cash & Bank Books', to: '/accounting/books', perm: 'accounting.view' },
      { keys: ['Alt', 'Shift', 'F'], label: 'Financial Statements (P&L / BS)', to: '/accounting/statements', perm: 'accounting.view' },
      { keys: ['Alt', 'Shift', 'N'], label: 'Notifications', to: '/notifications' },
      { keys: ['Alt', 'Shift', 'U'], label: 'User Management', to: '/admin/users', perm: 'admin.users' },
      { keys: ['Alt', 'Shift', 'J'], label: 'Activity Audit Log', to: '/admin/activity', perm: 'admin.activity' },
    ],
  },
  {
    title: 'Import, Export, Print & Form Actions',
    items: [
      { keys: ['Alt', 'O'], label: 'Import Excel (Mandi Purchase Upload)', to: '/purchase-imports/new', perm: 'imports.create' },
      { keys: ['Alt', 'E'], label: 'Export Current Report / Table', action: 'export' },
      { keys: ['Ctrl', 'E'], label: 'Export Current Report / Table', action: 'export' },
      { keys: ['Alt', 'P'], label: 'Print Current Voucher / Report', action: 'print' },
      { keys: ['Ctrl', 'P'], label: 'Print Current Voucher / Report', action: 'print' },
      { keys: ['Alt', 'F'], label: 'Focus Page Search / Filter', action: 'focusFilter' },
      { keys: ['F2'], label: 'Focus Transaction Date Field', action: 'focusDate' },
      { keys: ['Alt', 'C'], label: 'Quick-Add Vendor / Customer / Product', action: 'quickAdd' },
      { keys: ['Ctrl', 'S'], label: 'Save Active Form (or Ctrl+A outside inputs)', action: 'saveForm' },
      { keys: ['Ctrl', '4'], label: 'Insert ₹ Symbol at Cursor', action: 'insertRupee' },
      { keys: ['Alt', 'Q'], label: 'Leave Current Screen / Go Back', action: 'goBack' },
      { keys: ['Esc'], label: 'Close Modal / Blur Input / Go Back', action: 'escape' },
    ],
  },
];

export const ALL_SHORTCUTS = SHORTCUT_GROUPS.flatMap((g) => g.items);
