// Role codes and permission keys aligned strictly with frontend/src/utils/constants.js and permissions.js

const SYSTEM_ROLES = [
  { code: 'OW', name: 'Super Admin / Owner', idLetter: 'O', description: 'Complete system access; manages users, roles, approvals, and settings' },
  { code: 'AC', name: 'Accountant', idLetter: 'A', description: 'Accounting, invoices, receipts, payments, expenses, bank reconciliation, and reports' },
  { code: 'PM', name: 'Purchase Manager', idLetter: 'P', description: 'Purchase entries, Excel import approvals, vendors, and transporters' },
  { code: 'PE', name: 'Purchase Executive', idLetter: 'E', description: 'Field pickups, Excel uploads, and draft purchase entries' },
  { code: 'SM', name: 'Store Manager', idLetter: 'S', description: 'Stock, godowns, inward/outward movements, transfers, and milling production' },
  { code: 'SE', name: 'Sales Executive', idLetter: 'L', description: 'Customers, sales invoices, and sales reports' },
];

const M2_ACCOUNTING_PERMISSIONS = [
  'accounting.accounts.view',
  'accounting.accounts.manage',
  'accounting.journal.view',
  'accounting.journal.create',
  'accounting.journal.control',
  'accounting.journal.reverse',
  'accounting.periods.view',
  'accounting.periods.manage',
  'accounting.openingbalances.post',
  'accounting.reports.view',
];

const PERMISSION_MODULES = [
  { key: 'admin', permissions: ['admin.users', 'admin.roles', 'admin.activity', 'admin.approvals', 'admin.settings'] },
  { key: 'vendors', permissions: ['vendors.view', 'vendors.create', 'vendors.edit', 'vendors.import', 'vendors.sensitive'] },
  { key: 'customers', permissions: ['customers.view', 'customers.create', 'customers.edit', 'customers.import'] },
  {
    key: 'imports',
    permissions: [
      'imports.view',
      'imports.create',
      'imports.edit',
      'imports.approve',
      'imports.purchases.upload',
      'imports.purchases.view',
      'imports.purchases.view.all',
      'imports.purchases.review',
      'imports.purchases.approve',
      'imports.purchases.download',
      'imports.templates.manage',
      'imports.aliases.manage',
    ],
  },
  {
    key: 'purchases',
    permissions: [
      'purchases.view',
      'purchases.view.all',
      'purchases.create',
      'purchases.edit',
      'purchases.update',
      'purchases.submit',
      'purchases.approve',
      'purchases.cancel',
      'purchases.export',
      'purchases.return.view',
      'purchases.return.create',
      'purchases.return.approve',
      'purchases.history.view',
      'approvals.policy.manage',
    ],
  },
  {
    key: 'pickups',
    permissions: [
      'pickups.view',
      'pickups.view.all',
      'pickups.create',
      'pickups.edit',
      'pickups.update',
      'pickups.receive',
      'pickups.cancel',
      'pickups.receipt.correct',
      'pickups.history.view',
    ],
  },
  {
    key: 'inventory',
    permissions: [
      'inventory.view',
      'inventory.create',
      'inventory.edit',
      'inventory.ledger.view',
      'inventory.dispatch',
      'inventory.transfer',
      'inventory.adjustment.create',
      'inventory.adjustment.approve',
      'inventory.document.reverse',
      'inventory.openingstock.post',
      'inventory.thresholds.manage',
      'inventory.settings.manage',
      'production.view',
      'production.edit',
    ],
  },
  {
    key: 'sales',
    permissions: [
      'sales.view', 'sales.create', 'sales.edit', 'sales.cancel', 'sales.notes', 'sales.export',
      'sales.invoice.view', 'sales.invoice.view.all', 'sales.invoice.create', 'sales.invoice.update',
      'sales.invoice.submit', 'sales.invoice.approve', 'sales.invoice.cancel', 'sales.invoice.share',
      'sales.creditlimit.override',
      'sales.return.create', 'sales.return.view', 'sales.return.approve',
      'notes.create', 'notes.view', 'notes.approve',
    ],
  },
  {
    key: 'receipts',
    permissions: [
      'receipts.view', 'receipts.view.all', 'receipts.create', 'receipts.update', 'receipts.edit',
      'receipts.submit', 'receipts.approve', 'receipts.cancel', 'receipts.allocate',
      'receipts.attachments.view', 'receipts.attachments.upload', 'receipts.screenshots',
    ],
  },
  {
    key: 'payments',
    permissions: [
      'payments.view', 'payments.create', 'payments.edit', 'payments.approve', 'payments.cancel',
      'payments.refund.create', 'payments.attachments.view', 'payments.attachments.upload',
      'expenses.view', 'expenses.create', 'expenses.approve', 'expenses.cancel',
      'expenses.attachments.view', 'expenses.attachments.upload',
    ],
  },
  {
    key: 'accounting',
    permissions: [
      'accounting.view',
      'accounting.create',
      'accounting.edit',
      ...M2_ACCOUNTING_PERMISSIONS,
    ],
  },
  { key: 'bank', permissions: [
    'bank.view', 'bank.create', 'bank.approve',
    'bank.statements.upload', 'bank.statements.view', 'bank.statements.commit', 'bank.statements.discard',
    'bank.match.view', 'bank.match.approve', 'bank.match.manual', 'bank.unmatch',
    'bank.rows.edit', 'bank.rows.ignore', 'bank.voucher.create', 'bank.templates.manage', 'bank.reports.view',
  ] },
  {
    key: 'reports',
    permissions: [
      'reports.view', 'reports.purchase', 'reports.sales', 'reports.pickup', 'reports.stock', 'reports.finance', 'reports.export',
      'reports.purchase.view', 'reports.sales.view', 'reports.vendor_ledger.view', 'reports.customer_ledger.view',
      'reports.pickup.view', 'reports.transportation.view', 'reports.stock.view', 'reports.production.view',
      'reports.payment.view', 'reports.receipt.view', 'reports.expense.view', 'reports.outstanding.view',
      'reports.bank_reconciliation.view', 'reports.profit_and_loss.view',
      'outstanding.view', 'finance.settings.manage',
      'books.view', 'financials.view', 'gst.view',
      'stock.valuation.view', 'stock.valuation.manage',
      'year.close', 'year.reopen',
    ],
  },
  { key: 'documents', permissions: ['documents.view', 'documents.financial', 'documents.summary.view'] },
  { key: 'notifications', permissions: ['notifications.view', 'notifications.rules.manage'] },
  { key: 'approvals', permissions: ['approvals.policy.view'] },
];

const ALL_PERMISSIONS = PERMISSION_MODULES.flatMap((mod) =>
  mod.permissions.map((permKey) => {
    const firstDot = permKey.indexOf('.');
    const moduleName = permKey.slice(0, firstDot);
    const actionName = permKey.slice(firstDot + 1);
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
    'vendors.view', 'vendors.sensitive', 'customers.view',
    'imports.view', 'imports.purchases.view', 'imports.purchases.view.all', 'imports.purchases.download',
    'purchases.view', 'purchases.view.all', 'purchases.approve', 'purchases.export',
    'purchases.return.view', 'purchases.return.approve', 'purchases.history.view',
    'pickups.view', 'pickups.view.all', 'pickups.history.view',
    'inventory.view', 'inventory.ledger.view',
    'sales.view', 'sales.create', 'sales.edit', 'sales.notes', 'sales.export',
    'sales.invoice.view', 'sales.invoice.view.all', 'sales.invoice.create', 'sales.invoice.update',
    'sales.invoice.submit', 'sales.invoice.approve', 'sales.invoice.share',
    'sales.return.create', 'sales.return.view', 'sales.return.approve',
    'notes.create', 'notes.view', 'notes.approve',
    'receipts.view', 'receipts.view.all', 'receipts.create', 'receipts.update', 'receipts.edit',
    'receipts.submit', 'receipts.approve', 'receipts.cancel', 'receipts.allocate',
    'receipts.attachments.view', 'receipts.attachments.upload', 'receipts.screenshots',
    'payments.view', 'payments.create', 'payments.edit', 'payments.cancel',
    'payments.refund.create', 'payments.attachments.view', 'payments.attachments.upload',
    'expenses.view', 'expenses.create', 'expenses.attachments.view', 'expenses.attachments.upload',
    'outstanding.view', 'finance.settings.manage',
    'accounting.view', 'accounting.create', 'accounting.edit',
    'accounting.accounts.view', 'accounting.accounts.manage',
    'accounting.journal.view', 'accounting.journal.create', 'accounting.journal.control', 'accounting.journal.reverse',
    'accounting.periods.view', 'accounting.openingbalances.post', 'accounting.reports.view',
    'bank.view', 'bank.create', 'bank.approve',
    'bank.statements.upload', 'bank.statements.view', 'bank.statements.commit', 'bank.statements.discard',
    'bank.match.view', 'bank.match.approve', 'bank.match.manual', 'bank.unmatch',
    'bank.rows.edit', 'bank.rows.ignore', 'bank.voucher.create', 'bank.templates.manage', 'bank.reports.view',
    'books.view', 'financials.view', 'gst.view', 'stock.valuation.view', 'stock.valuation.manage', 'year.close',
    'reports.view', 'reports.purchase', 'reports.sales', 'reports.pickup', 'reports.stock', 'reports.finance', 'reports.export',
    'reports.purchase.view', 'reports.sales.view', 'reports.vendor_ledger.view', 'reports.customer_ledger.view',
    'reports.pickup.view', 'reports.transportation.view', 'reports.stock.view',
    'reports.payment.view', 'reports.receipt.view', 'reports.expense.view', 'reports.outstanding.view',
    'reports.bank_reconciliation.view', 'reports.profit_and_loss.view',
    'documents.view', 'documents.financial',
    'notifications.view', 'approvals.policy.view',
  ],
  PM: [
    'vendors.view', 'vendors.create', 'vendors.edit', 'vendors.import', 'vendors.sensitive',
    'imports.view', 'imports.create', 'imports.edit', 'imports.approve',
    'imports.purchases.upload', 'imports.purchases.view', 'imports.purchases.view.all',
    'imports.purchases.review', 'imports.purchases.approve', 'imports.purchases.download',
    'imports.templates.manage', 'imports.aliases.manage',
    'purchases.view', 'purchases.view.all', 'purchases.create', 'purchases.edit', 'purchases.update', 'purchases.submit', 'purchases.approve', 'purchases.export',
    'purchases.return.view', 'purchases.return.create', 'purchases.return.approve', 'purchases.history.view',
    'pickups.view', 'pickups.view.all', 'pickups.create', 'pickups.edit', 'pickups.update', 'pickups.cancel', 'pickups.history.view',
    'inventory.view', 'inventory.ledger.view', 'inventory.adjustment.approve', 'inventory.thresholds.manage', 'inventory.settings.manage',
    'stock.valuation.view',
    'payments.view', 'payments.create', 'payments.attachments.view', 'payments.attachments.upload', 'outstanding.view',
    'reports.view', 'reports.purchase', 'reports.export', 'documents.view',
    'reports.purchase.view', 'reports.pickup.view', 'reports.transportation.view', 'reports.stock.view',
    'reports.vendor_ledger.view', 'reports.outstanding.view',
    'notifications.view',
  ],
  PE: [
    'vendors.view',
    'imports.view', 'imports.create', 'imports.edit',
    'imports.purchases.upload', 'imports.purchases.view', 'imports.purchases.review', 'imports.purchases.download',
    'purchases.view', 'purchases.create', 'purchases.edit', 'purchases.update', 'purchases.submit',
    'purchases.return.view', 'purchases.return.create', 'purchases.history.view',
    'pickups.view', 'pickups.create', 'pickups.edit', 'pickups.update', 'pickups.history.view',
    'reports.view', 'reports.pickup', 'documents.view',
    'reports.purchase.view', 'reports.pickup.view',
    'notifications.view',
  ],
  SM: [
    'purchases.view', 'purchases.view.all', 'purchases.return.view',
    'pickups.view', 'pickups.view.all', 'pickups.receive', 'pickups.history.view',
    'inventory.view', 'inventory.create', 'inventory.edit', 'inventory.ledger.view',
    'inventory.dispatch', 'inventory.transfer', 'inventory.adjustment.create',
    'inventory.document.reverse', 'inventory.openingstock.post', 'inventory.thresholds.manage',
    'stock.valuation.view',
    'production.view', 'production.edit',
    'sales.view', 'sales.invoice.view', 'sales.invoice.view.all',
    'reports.view', 'reports.stock', 'documents.view',
    'reports.pickup.view', 'reports.transportation.view', 'reports.stock.view', 'reports.export',
    'notifications.view',
  ],
  SE: [
    'customers.view', 'customers.create', 'customers.edit', 'customers.import',
    'inventory.view', 'sales.view', 'sales.create', 'sales.edit', 'sales.export',
    'sales.invoice.view', 'sales.invoice.create', 'sales.invoice.update', 'sales.invoice.submit', 'sales.invoice.share',
    'sales.return.create', 'sales.return.view',
    'receipts.view', 'outstanding.view', 'reports.view', 'reports.sales', 'documents.view',
    'reports.sales.view', 'reports.outstanding.view', 'reports.stock.view', 'reports.export',
    'notifications.view',
  ],
};

const DEFAULT_NUMBER_SERIES_CODES = [
  'JRN', 'PUR', 'PRT', 'IMP', 'INV', 'RCT', 'PAY', 'EXP', 'PKP',
  'DSP', 'TRF', 'ADJ', 'OPS', 'CRN', 'DBN', 'SRT', 'BST', 'MBT',
  'JV', 'CV', 'CN', 'DN',
];

const DEFAULT_MASTER_SERIES = [
  { code: 'VND', prefix: 'VND-', padding: 4 },
  { code: 'CUS', prefix: 'CUS-', padding: 4 },
  { code: 'TRN', prefix: 'TRN-', padding: 4 },
  { code: 'PRD', prefix: 'PRD-', padding: 4 },
  { code: 'WH', prefix: 'WH-', padding: 2 },
];

const SEED_VENDOR_TYPES = ['Market Vendor', 'Supplier', 'Farmer', 'Other'];

const SEED_PRODUCT_CATEGORIES = [
  { code: 'PAD', name: 'Paddy', displayOrder: 1, starterUnit: 'QUINTAL' },
  { code: 'RAW', name: 'Raw Rice', displayOrder: 2, starterUnit: 'QUINTAL' },
  { code: 'BAS', name: 'Basmati Rice', displayOrder: 3, starterUnit: 'QUINTAL' },
  { code: 'NBR', name: 'Non-Basmati Rice', displayOrder: 4, starterUnit: 'QUINTAL' },
  { code: 'WHT', name: 'Wheat', displayOrder: 5, starterUnit: 'QUINTAL' },
  { code: 'CHN', name: 'Chana Dal', displayOrder: 6, starterUnit: 'QUINTAL' },
  { code: 'MNG', name: 'Moong Dal', displayOrder: 7, starterUnit: 'QUINTAL' },
  { code: 'MSR', name: 'Masoor Dal', displayOrder: 8, starterUnit: 'QUINTAL' },
  { code: 'TOR', name: 'Toor Dal', displayOrder: 9, starterUnit: 'QUINTAL' },
  { code: 'URD', name: 'Urad Dal', displayOrder: 10, starterUnit: 'QUINTAL' },
];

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
    gstScheme: 'REGULAR',
    termsAndConditions: '1. Goods once sold will not be taken back.\n2. Subject to Gondia Jurisdiction.\n3. Delayed payment attracts interest as per trade terms.',
    signatureName: 'Authorised Signatory',
    logoStorageKey: null,
    defaultBankAccountId: null,
  },
  operations: {
    financialYearStartMonth: 4,
    bagWeightKg: 50,
    makerCheckerEnabled: true,
    superAdminOnlyMode: false,
  },
  purchase: {
    commissionDirection: 'ADD',
    allowFutureDate: false,
    roundNetPayableToRupee: true,
    attachmentMaxMb: 10,
    chargeAccountCodes: {
      LOADING: '5110',
      TRANSPORTATION: '5100',
      LABOUR: '5120',
      COMMISSION: '5130',
      OTHER: '6006',
    },
  },
  approval: {
    ownerCanOverride: true,
    reminderHours: 24,
    escalateHours: 72,
  },
  app: {
    timezone: 'Asia/Kolkata',
  },
  notifications: {
    retentionDays: 180,
  },
  dashboard: {
    cacheSeconds: 30,
  },
  reports: {
    maxRangeDays: 800,
    syncExportRows: 2000,
    pdfMaxRows: 5000,
    exportRetentionHours: 24,
    exportsPerHour: 10,
  },
  modules: {
    production: {
      enabled: true,
    },
  },
  import: {
    maxFileMb: 20,
    maxFilesPerUpload: 20,
    maxSheetsPerFile: 10,
    maxRowsPerFile: 5000,
    maxColumnsPerSheet: 60,
    maxUncompressedMb: 200,
    maxCompressionRatio: 100,
    minHeaderScore: 3,
    calculationToleranceRupees: '1.00',
    rateOutlierPercent: 25,
    afterApprove: 'SUBMIT',
    requireDifferentApprover: false,
    workerStaleLockSeconds: 120,
    twoDigitYearPivot: 69,
    headerBlockLabels: {
      vendor: ['party', 'party name', 'vendor', 'vendor name', 'supplier', 'seller', 'firm', 'aadti', 'kisan'],
      date: ['date', 'bill date', 'purchase date', 'dated', 'tarikh', 'dinank'],
      billNumber: ['bill no', 'bill number', 'invoice no', 'inv no', 'voucher no', 'vch no', 'challan no'],
    },
  },
  pickups: {
    varianceFlagPercent: 2,
    varianceFlagKg: 100,
    weighbridgeToleranceKg: 25,
    overdueAfterDays: 2,
    enforceVehicleSingleActive: true,
    attachmentMaxMb: 10,
  },
  inventory: {
    enabled: true,
    allowNegativeStock: false,
    lowStockCheckIntervalMinutes: 15,
    overdueCheckIntervalMinutes: 60,
  },
  sales: {
    chargesTaxable: false,
    allowFutureDate: false,
    roundGrandTotalToRupee: true,
    stockCheck: 'BLOCK',
    attachmentMaxMb: 10,
    maxAttachmentsPerDoc: 10,
    duplicateWindowMinutes: 10,
    shareDefaultDays: 7,
  },
  finance: {
    allowFutureDate: false,
    attachmentMaxMb: 10,
    maxAttachmentsPerDoc: 10,
    blockNegativeCash: true,
    blockNegativeBank: true,
    bankOverdraftLimits: {},
    duplicatePurchaseWindowDays: 3,
    freightLoadingWarningPercent: 20,
    cashPaymentDailyLimit: 10000,
    cashPaymentDailyLimitTransporter: 35000,
    cashReceiptTxnLimit: 200000,
    overdueStages: [1, 7, 30],
  },
  books: {
    showAdvancesSeparately: true,
  },
  bank: {
    dateWindowDays: 3,
    maxStatementRows: 20000,
    autoApproveHighConfidence: false,
    segregationOfDuties: false,
    unmatchedAlertDays: 7,
    pdfEnabled: false,
    chargeKeywords: ['BANK CHG', 'BANK CHARGE', 'SMS ALERT', 'IMPS CHG', 'NEFT CHG', 'RTGS CHG', 'CHEQUE RETURN', 'MIN BAL', 'GST ON CHG'],
    interestKeywords: ['INT.PD', 'INTEREST PAID', 'CREDIT INTEREST', 'INT CR', 'SAVINGS INTEREST'],
  },
};

const UNIT_TO_KG_FACTOR = {
  KG: 1,
  QUINTAL: 100,
  TON: 1000,
  BAG: null,
};

const PURCHASE_CHARGE_TYPES = ['LOADING', 'TRANSPORTATION', 'LABOUR', 'COMMISSION', 'OTHER'];

const PURCHASE_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'];

const PURCHASE_RETURN_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'];

const DOCUMENT_TYPES = [
  'VENDOR_BILL',
  'EXCEL_SHEET',
  'PAYMENT_SCREENSHOT',
  'RECEIPT_VOUCHER',
  'PAYMENT_VOUCHER',
  'SALES_INVOICE',
  'WEIGHBRIDGE_SLIP',
  'TRANSPORT_DOCUMENT',
  'BANK_STATEMENT',
  'OTHER',
];

const ALLOWED_DOCUMENT_TYPES_BY_OWNER = {
  PURCHASE: ['VENDOR_BILL', 'WEIGHBRIDGE_SLIP', 'TRANSPORT_DOCUMENT', 'OTHER'],
  PURCHASE_RETURN: ['VENDOR_BILL', 'TRANSPORT_DOCUMENT', 'OTHER'],
  PICKUP: ['WEIGHBRIDGE_SLIP', 'TRANSPORT_DOCUMENT', 'OTHER'],
  SALES_INVOICE: ['SALES_INVOICE', 'TRANSPORT_DOCUMENT', 'OTHER'],
  RECEIPT: ['PAYMENT_SCREENSHOT', 'RECEIPT_VOUCHER', 'OTHER'],
  PAYMENT: ['PAYMENT_SCREENSHOT', 'PAYMENT_VOUCHER', 'OTHER'],
  EXPENSE: ['VENDOR_BILL', 'PAYMENT_SCREENSHOT', 'OTHER'],
  STOCK_DOCUMENT: ['WEIGHBRIDGE_SLIP', 'TRANSPORT_DOCUMENT', 'OTHER'],
  PURCHASE_IMPORT: ['EXCEL_SHEET', 'OTHER'],
  BANK_STATEMENT: ['BANK_STATEMENT', 'OTHER'],
};

module.exports = {
  SYSTEM_ROLES,
  PERMISSION_MODULES,
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_NUMBER_SERIES_CODES,
  DEFAULT_MASTER_SERIES,
  SEED_VENDOR_TYPES,
  SEED_PRODUCT_CATEGORIES,
  DEFAULT_SETTINGS,
  UNIT_TO_KG_FACTOR,
  PURCHASE_CHARGE_TYPES,
  PURCHASE_STATUSES,
  PURCHASE_RETURN_STATUSES,
  DOCUMENT_TYPES,
  ALLOWED_DOCUMENT_TYPES_BY_OWNER,
};
