import { ACCOUNT_IDS } from '@/utils/accounting';

export const SEED_ACCOUNTS = [
  // Assets
  { id: ACCOUNT_IDS.CASH, code: '1010', name: 'Cash-in-Hand', group: 'Assets', subGroup: 'Cash & Bank', normalBalance: 'Dr', openingPaise: 28500000 },
  { id: ACCOUNT_IDS.BANK_HDFC, code: '1020', name: 'HDFC Current Account (..9104)', group: 'Assets', subGroup: 'Cash & Bank', normalBalance: 'Dr', openingPaise: 145000000 },
  { id: ACCOUNT_IDS.BANK_SBI, code: '1030', name: 'SBI Current Account (..1650)', group: 'Assets', subGroup: 'Cash & Bank', normalBalance: 'Dr', openingPaise: 62000000 },
  { id: ACCOUNT_IDS.RECEIVABLE, code: '1100', name: 'Accounts Receivable (Sundry Debtors)', group: 'Assets', subGroup: 'Current Assets', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.INVENTORY, code: '1200', name: 'Inventory / Closing Stock Asset', group: 'Assets', subGroup: 'Current Assets', normalBalance: 'Dr', openingPaise: 185000000 },

  // Liabilities
  { id: ACCOUNT_IDS.PAYABLE, code: '2010', name: 'Accounts Payable (Sundry Creditors)', group: 'Liabilities', subGroup: 'Current Liabilities', normalBalance: 'Cr', openingPaise: 0 },
  { id: ACCOUNT_IDS.OUTPUT_CGST, code: '2110', name: 'Output CGST Payable', group: 'Liabilities', subGroup: 'Duties & Taxes', normalBalance: 'Cr', openingPaise: 0 },
  { id: ACCOUNT_IDS.OUTPUT_SGST, code: '2120', name: 'Output SGST Payable', group: 'Liabilities', subGroup: 'Duties & Taxes', normalBalance: 'Cr', openingPaise: 0 },
  { id: ACCOUNT_IDS.OUTPUT_IGST, code: '2130', name: 'Output IGST Payable', group: 'Liabilities', subGroup: 'Duties & Taxes', normalBalance: 'Cr', openingPaise: 0 },

  // Equity
  { id: ACCOUNT_IDS.CAPITAL, code: '3010', name: 'Partners Capital Account', group: 'Equity', subGroup: 'Capital', normalBalance: 'Cr', openingPaise: 350000000 },
  { id: ACCOUNT_IDS.OPENING_EQUITY, code: '3020', name: 'Opening Balance Equity', group: 'Equity', subGroup: 'Reserves', normalBalance: 'Cr', openingPaise: 0 },

  // Income
  { id: ACCOUNT_IDS.SALES, code: '4010', name: 'Sales Revenue (Rice & Pulses)', group: 'Income', subGroup: 'Direct Income', normalBalance: 'Cr', openingPaise: 0 },
  { id: ACCOUNT_IDS.SALES_RETURN, code: '4020', name: 'Sales Return & Credit Notes', group: 'Income', subGroup: 'Direct Income', normalBalance: 'Dr', openingPaise: 0 },

  // Expenses
  { id: ACCOUNT_IDS.PURCHASE, code: '5010', name: 'Purchases Account (Raw & Grains)', group: 'Expenses', subGroup: 'Direct Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.PURCHASE_RETURN, code: '5020', name: 'Purchase Return', group: 'Expenses', subGroup: 'Direct Expenses', normalBalance: 'Cr', openingPaise: 0 },
  { id: ACCOUNT_IDS.FREIGHT_MANDI, code: '5030', name: 'Freight, Mandi & Loading Charges', group: 'Expenses', subGroup: 'Direct Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_TRANSPORT, code: '5110', name: 'Transportation Expense', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_LABOUR, code: '5120', name: 'Labour Charges', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_LOADING, code: '5130', name: 'Loading & Unloading Expense', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_ELECTRICITY, code: '5140', name: 'Mill Electricity & Power', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_MAINTENANCE, code: '5150', name: 'Machinery Maintenance', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_PACKAGING, code: '5160', name: 'Packaging & Gunny Bags', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_WAREHOUSE, code: '5170', name: 'Warehouse & Godown Upkeep', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_OFFICE, code: '5180', name: 'Office & Admin Expense', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
  { id: ACCOUNT_IDS.EXP_OTHER, code: '5190', name: 'Other Operational Expenses', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingPaise: 0 },
];
