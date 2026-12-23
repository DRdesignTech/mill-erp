/**
 * Plain-English helpers for accounting screens so non-accountants / mill owners
 * can understand every ledger, book, voucher type, and Dr/Cr side at a glance.
 */

export const PLAIN_ACCOUNT_NAMES = {
  '1001': 'Cash in Hand (Office Cash)',
  '1100': 'Money to Collect from Customers',
  '1150': 'Advance Paid to Vendors',
  '1200': 'Stock Value in Godown',
  '1300': 'GST Tax Paid (Credit)',
  '1301': 'GST Tax Paid — CGST',
  '1302': 'GST Tax Paid — SGST',
  '1303': 'GST Tax Paid — IGST',
  '2001': 'Money to Pay to Vendors',
  '2050': 'Advance Received from Customers',
  '2100': 'GST Tax Collected',
  '2101': 'GST Tax Collected — CGST',
  '2102': 'GST Tax Collected — SGST',
  '2103': 'GST Tax Collected — IGST',
  '2200': 'Other Pending Bills',
  '3001': "Owner's Money in Business",
  '3002': 'Saved Profit (Past Years)',
  '3999': 'Starting Balance Adjustment',
  '4001': 'Total Sales (Income)',
  '4002': 'Goods Returned by Customers',
  '4100': 'Other Income',
  '4200': 'Rounding Gain',
  '4300': 'Bank Interest Earned',
  '5001': 'Total Purchases (Goods Bought)',
  '5002': 'Goods Returned to Vendors',
  '5100': 'Transport Charges',
  '5110': 'Loading & Unloading',
  '5120': 'Labour Wages',
  '5130': 'Broker / Agent Commission',
  '6001': 'Electricity Bill',
  '6002': 'Machine Repair & Maintenance',
  '6003': 'Bags & Packing Material',
  '6004': 'Godown / Warehouse Rent & Cost',
  '6005': 'Office Expenses',
  '6006': 'Other Expenses',
  '6007': 'Bank Charges',
  '6100': 'Rounding Loss',
};

export const PLAIN_GROUP_NAMES = {
  CUR_ASSET: 'What You Own (Cash, Stock & Receivables)',
  BANK: 'Bank Accounts',
  CUR_LIAB: 'What You Owe (Payables & Tax)',
  EQUITY: "Owner's Money & Saved Profit",
  INCOME: 'Money Earned (Sales & Income)',
  DIR_EXP: 'Purchase & Direct Mill Costs',
  IND_EXP: 'Daily Running Expenses',
};

export const PLAIN_NATURE_NAMES = {
  ASSET: 'What You Own',
  LIABILITY: 'What You Owe',
  EQUITY: "Owner's Money",
  INCOME: 'Money Earned',
  EXPENSE: 'Costs & Expenses',
};

export const PLAIN_VOUCHER_TYPES = {
  PURCHASE: 'Purchase Bill',
  PURCHASE_RETURN: 'Purchase Return',
  SALES_INVOICE: 'Sales Bill',
  SALES_RETURN: 'Sales Return',
  RECEIPT: 'Customer Payment In',
  PAYMENT: 'Vendor Payment Out',
  EXPENSE: 'Expense Bill',
  CREDIT_NOTE: 'Credit Note (Reduce Bill)',
  DEBIT_NOTE: 'Debit Note (Charge Extra)',
  MANUAL_JOURNAL: 'Manual Adjustment',
  CONTRA: 'Cash ↔ Bank Transfer',
  OPENING_BALANCE: 'Starting Balance',
  REVERSAL: 'Cancelled / Reversed',
  CLOSING: 'Year-End Closing',
};

export function plainAccountName(code, fallbackName = '') {
  if (code && PLAIN_ACCOUNT_NAMES[code]) return PLAIN_ACCOUNT_NAMES[code];
  const n = String(fallbackName || '').trim();
  if (/^Sundry Debtors$/i.test(n)) return 'Money to Collect from Customers';
  if (/^Sundry Creditors$/i.test(n)) return 'Money to Pay to Vendors';
  if (/^Cash in Hand$/i.test(n)) return 'Cash in Hand (Office Cash)';
  if (/^Purchase(s)?( Account)?$/i.test(n)) return 'Total Purchases (Goods Bought)';
  if (/^Sales( Revenue| Account)?$/i.test(n)) return 'Total Sales (Income)';
  return n || 'Account';
}

export function plainGroupName(code, fallbackName = '') {
  if (code && PLAIN_GROUP_NAMES[code]) return PLAIN_GROUP_NAMES[code];
  return fallbackName || 'Other';
}

export function plainVoucherType(type = '') {
  const key = String(type || '').toUpperCase();
  return PLAIN_VOUCHER_TYPES[key] || type || 'Entry';
}

export function plainSideLabel(side = '', context = 'general') {
  const s = String(side || '').toUpperCase();
  if (context === 'vendor') {
    if (s === 'CR') return 'You Owe';
    if (s === 'DR') return 'Advance Paid';
  }
  if (context === 'customer') {
    if (s === 'DR') return 'To Collect';
    if (s === 'CR') return 'Advance Received';
  }
  if (context === 'cash_bank') {
    if (s === 'DR') return 'Available';
    if (s === 'CR') return 'Short / Overdraft';
  }
  if (s === 'DR') return 'Dr';
  if (s === 'CR') return 'Cr';
  return s;
}
