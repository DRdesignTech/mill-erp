export const TODAY_ISO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
export const FINANCIAL_YEAR = '2026-27';
export const COMPANY_STATE_CODE = '27';

export const ROLES = [
  { code: 'OW', name: 'Super Admin / Owner', landing: '/dashboard', email: 'owner@demo.in' },
  { code: 'AC', name: 'Accountant', landing: '/dashboard', email: 'accounts@demo.in' },
  { code: 'PM', name: 'Purchase Manager', landing: '/dashboard', email: 'purchase.manager@demo.in' },
  { code: 'PE', name: 'Purchase Executive', landing: '/dashboard', email: 'purchase.exec@demo.in' },
  { code: 'SM', name: 'Store Manager', landing: '/dashboard', email: 'store@demo.in' },
  { code: 'SE', name: 'Sales Executive', landing: '/dashboard', email: 'sales@demo.in' },
];

export const PICKUP_STATUSES = ['Pending', 'Picked Up', 'In Transit', 'Delivered'];
export const UPLOAD_STATUSES = ['Uploaded', 'Processing', 'Needs Mapping', 'Ready for Review', 'Completed', 'Failed'];
export const IMPORT_ROW_STATUSES = ['Valid', 'Error', 'Duplicate', 'Approved', 'Rejected'];
export const PURCHASE_STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Cancelled', 'Returned'];
export const PAYMENT_STATUSES = ['Unpaid', 'Partially Paid', 'Paid', 'Overdue'];
export const INVOICE_STATUSES = ['Draft', 'Issued', 'Partially Paid', 'Paid', 'Cancelled'];
export const VOUCHER_STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Cancelled'];
export const BANK_ROW_STATUSES = ['Unmatched', 'Suggested', 'Matched', 'Duplicate'];
export const USER_STATUSES = ['Active', 'Inactive'];

export const UNITS = [
  { value: 'KG', label: 'KG', factorKg: 1 },
  { value: 'Quintal', label: 'Quintal', factorKg: 100 },
  { value: 'Ton', label: 'Ton', factorKg: 1000 },
  { value: 'Bags', label: 'Bags', factorKg: 50 },
];

export const PAYMENT_MODES = [
  'Cash',
  'UPI',
  'NEFT',
  'RTGS',
  'IMPS',
  'Bank Transfer',
  'Cheque',
  'Other',
];

export const EXPENSE_CATEGORIES = [
  'Transportation',
  'Labour',
  'Loading and Unloading',
  'Electricity',
  'Machinery Maintenance',
  'Packaging',
  'Warehouse',
  'Office',
  'Other Operational',
];

export const PRODUCT_CATEGORIES = [
  'Paddy',
  'Raw Rice',
  'Basmati Rice',
  'Non-Basmati Rice',
  'Wheat',
  'Chana Dal',
  'Moong Dal',
  'Masoor Dal',
  'Toor Dal',
  'Urad Dal',
  'By-Product',
];

export const VENDOR_TYPES = [
  'Mandi Agent / Arhatiya',
  'Farmer / Producer',
  'Commission Agent',
  'Wholesale Trader',
  'Mill Supplier',
];

export const PAYMENT_TERMS = ['Immediate', '7 Days', '15 Days', '30 Days', '45 Days', 'Advance', 'Not Applicable'];

export const GST_RATES = [0, 5, 12, 18];

export const VOUCHER_PREFIXES = {
  purchase: 'PUR/26-27/',
  invoice: 'INV/26-27/',
  receipt: 'RCT/26-27/',
  payment: 'PAY/26-27/',
  expense: 'EXP/26-27/',
  pickup: 'PKP/26-27/',
  journal: 'JV/26-27/',
  contra: 'CNT/26-27/',
  creditNote: 'CN/26-27/',
  debitNote: 'DN/26-27/',
  purchaseReturn: 'PR/26-27/',
  salesReturn: 'SR/26-27/',
};

export const ERP_IMPORT_FIELDS = [
  { key: 'purchaseDate', label: 'Purchase Date', required: true },
  { key: 'vendorName', label: 'Vendor Name', required: true },
  { key: 'productName', label: 'Product / Variety', required: true },
  { key: 'quantity', label: 'Quantity', required: true },
  { key: 'unit', label: 'Unit (KG/Qtl/Ton/Bags)', required: false },
  { key: 'weightKg', label: 'Weight (KG)', required: false },
  { key: 'rate', label: 'Purchase Rate', required: true },
  { key: 'totalAmount', label: 'Total Amount', required: true },
  { key: 'commission', label: 'Commission', required: false },
  { key: 'transportation', label: 'Transportation', required: false },
  { key: 'otherExpenses', label: 'Other Expenses', required: false },
  { key: 'netAmount', label: 'Net Amount', required: true },
];

export const COLUMN_SYNONYMS = {
  purchaseDate: ['date', 'purchase date', 'bill date', 'dt', 'mandi date', 'txn date', 'voucher date'],
  vendorName: ['vendor', 'vendor name', 'party', 'party name', 'supplier', 'supplier name', 'arhatiya', 'seller'],
  productName: ['product', 'product name', 'item', 'variety', 'commodity', 'grain', 'crop', 'description'],
  quantity: ['qty', 'quantity', 'bags', 'units', 'nos', 'pcs', 'qtl', 'quintal'],
  unit: ['unit', 'uom', 'measure'],
  weightKg: ['weight', 'wt', 'net weight', 'total weight', 'weight kg', 'kg'],
  rate: ['rate', 'rate/qtl', 'purchase rate', 'price', 'unit rate', 'rate per qtl', 'bhav'],
  totalAmount: ['total', 'total amount', 'gross', 'gross amount', 'amount', 'basic amt'],
  commission: ['commission', 'comm', 'mandi fee', 'arhat', 'brokerage'],
  transportation: ['transport', 'transportation', 'freight', 'bhada', 'truck charge'],
  otherExpenses: ['other', 'other expenses', 'misc', 'hammali', 'labour', 'loading'],
  netAmount: ['net', 'net amount', 'net payable', 'final amount', 'payable', 'grand total'],
};

export const DOCUMENT_TYPES = [
  'Vendor Bill',
  'Excel Sheet',
  'Payment Screenshot',
  'Receipt Voucher',
  'Sales Invoice',
  'Weighbridge Slip',
  'Transport Document',
  'Bank Statement',
  'Other',
];
