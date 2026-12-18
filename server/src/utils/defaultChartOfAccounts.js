/**
 * Default Chart of Accounts for Rice & Pulses Mill ERP.
 * Accountants can review/adjust this list prior to go-live without modifying core posting code.
 */

const DEFAULT_ACCOUNT_GROUPS = [
  { code: 'CUR_ASSET', name: 'Current Assets', nature: 'ASSET', sortOrder: 10 },
  { code: 'BANK', name: 'Bank Accounts', nature: 'ASSET', sortOrder: 20 },
  { code: 'CUR_LIAB', name: 'Current Liabilities', nature: 'LIABILITY', sortOrder: 30 },
  { code: 'EQUITY', name: 'Equity', nature: 'EQUITY', sortOrder: 40 },
  { code: 'INCOME', name: 'Income', nature: 'INCOME', sortOrder: 50 },
  { code: 'DIR_EXP', name: 'Direct Expenses', nature: 'EXPENSE', sortOrder: 60 },
  { code: 'IND_EXP', name: 'Indirect Expenses', nature: 'EXPENSE', sortOrder: 70 },
];

const DEFAULT_ACCOUNTS = [
  // Current Assets (ASSET -> DEBIT)
  { code: '1001', name: 'Cash in Hand', groupCode: 'CUR_ASSET', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '1100', name: 'Sundry Debtors', groupCode: 'CUR_ASSET', controlType: 'DEBTORS', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '1150', name: 'Advances to Vendors', groupCode: 'CUR_ASSET', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '1200', name: 'Stock in Hand', groupCode: 'CUR_ASSET', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '1300', name: 'GST Input Credit', groupCode: 'CUR_ASSET', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '1301', name: 'GST Input CGST', groupCode: 'CUR_ASSET', parentCode: '1300', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '1302', name: 'GST Input SGST', groupCode: 'CUR_ASSET', parentCode: '1300', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '1303', name: 'GST Input IGST', groupCode: 'CUR_ASSET', parentCode: '1300', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },

  // Current Liabilities (LIABILITY -> CREDIT)
  { code: '2001', name: 'Sundry Creditors', groupCode: 'CUR_LIAB', controlType: 'CREDITORS', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '2050', name: 'Advances from Customers', groupCode: 'CUR_LIAB', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '2100', name: 'GST Output', groupCode: 'CUR_LIAB', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '2101', name: 'GST Output CGST', groupCode: 'CUR_LIAB', parentCode: '2100', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '2102', name: 'GST Output SGST', groupCode: 'CUR_LIAB', parentCode: '2100', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '2103', name: 'GST Output IGST', groupCode: 'CUR_LIAB', parentCode: '2100', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '2200', name: 'Other Payables', groupCode: 'CUR_LIAB', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: true },

  // Equity (EQUITY -> CREDIT)
  { code: '3001', name: 'Capital Account', groupCode: 'EQUITY', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: true },
  { code: '3002', name: 'Retained Earnings', groupCode: 'EQUITY', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: true },
  { code: '3999', name: 'Opening Balance Equity', groupCode: 'EQUITY', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },

  // Income (INCOME -> CREDIT, except contra 4002)
  { code: '4001', name: 'Sales', groupCode: 'INCOME', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '4002', name: 'Sales Returns', groupCode: 'INCOME', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '4100', name: 'Other Income', groupCode: 'INCOME', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: true },
  { code: '4200', name: 'Round Off Gain', groupCode: 'INCOME', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: true },
  { code: '4300', name: 'Interest Received', groupCode: 'INCOME', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: true },

  // Direct Expenses (EXPENSE -> DEBIT, except contra 5002)
  { code: '5001', name: 'Purchase', groupCode: 'DIR_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: false },
  { code: '5002', name: 'Purchase Returns', groupCode: 'DIR_EXP', controlType: 'NONE', normalSide: 'CREDIT', allowManualPosting: false },
  { code: '5100', name: 'Transportation', groupCode: 'DIR_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '5110', name: 'Loading and Unloading', groupCode: 'DIR_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '5120', name: 'Labour', groupCode: 'DIR_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '5130', name: 'Commission', groupCode: 'DIR_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },

  // Indirect Expenses (EXPENSE -> DEBIT)
  { code: '6001', name: 'Electricity', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6002', name: 'Machinery Maintenance', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6003', name: 'Packaging', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6004', name: 'Warehouse', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6005', name: 'Office', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6006', name: 'Other Expenses', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6007', name: 'Bank Charges', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
  { code: '6100', name: 'Round Off Loss', groupCode: 'IND_EXP', controlType: 'NONE', normalSide: 'DEBIT', allowManualPosting: true },
];

const SYSTEM_ACCOUNT_CODES = {
  CASH_IN_HAND: '1001',
  SUNDRY_DEBTORS: '1100',
  ADVANCES_TO_VENDORS: '1150',
  STOCK_IN_HAND: '1200',
  GST_INPUT_PARENT: '1300',
  GST_INPUT_CGST: '1301',
  GST_INPUT_SGST: '1302',
  GST_INPUT_IGST: '1303',
  SUNDRY_CREDITORS: '2001',
  ADVANCES_FROM_CUSTOMERS: '2050',
  GST_OUTPUT_PARENT: '2100',
  GST_OUTPUT_CGST: '2101',
  GST_OUTPUT_SGST: '2102',
  GST_OUTPUT_IGST: '2103',
  OTHER_PAYABLES: '2200',
  CAPITAL: '3001',
  RETAINED_EARNINGS: '3002',
  OPENING_BALANCE_EQUITY: '3999',
  SALES: '4001',
  SALES_RETURNS: '4002',
  OTHER_INCOME: '4100',
  ROUND_OFF_GAIN: '4200',
  INTEREST_RECEIVED: '4300',
  PURCHASE: '5001',
  PURCHASE_RETURNS: '5002',
  TRANSPORTATION: '5100',
  LOADING_UNLOADING: '5110',
  LABOUR: '5120',
  COMMISSION: '5130',
  ELECTRICITY: '6001',
  MACHINERY_MAINTENANCE: '6002',
  PACKAGING: '6003',
  WAREHOUSE: '6004',
  OFFICE: '6005',
  OTHER_EXPENSES: '6006',
  BANK_CHARGES: '6007',
  ROUND_OFF_LOSS: '6100',
};

const BANK_GROUP_CODE = 'BANK';
const BANK_LEDGER_START_CODE = 1500;

module.exports = {
  DEFAULT_ACCOUNT_GROUPS,
  DEFAULT_ACCOUNTS,
  SYSTEM_ACCOUNT_CODES,
  BANK_GROUP_CODE,
  BANK_LEDGER_START_CODE,
};
