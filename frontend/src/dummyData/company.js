export const SEED_COMPANY_SETTINGS = {
  companyName: 'Julfkar Rice & Pulses Mill',
  legalName: 'Julfkar Agro Milling Industries Pvt. Ltd.',
  gstin: '27AABCD1234E1Z5',
  pan: 'AABCD1234E',
  state: 'Maharashtra',
  stateCode: '27',
  address: 'Plot G-14, MIDC Agro Processing Zone, Gondia - 441614, Maharashtra',
  phone: '9822000000',
  email: 'office@demomill.in',
  bagWeightKg: 50,
  financialYear: '2026-27',
  banks: [
    {
      id: 'acc-bank-hdfc',
      bankName: 'HDFC Bank Ltd.',
      branch: 'Gondia Main Branch',
      accountNumber: '50200084729104',
      ifsc: 'HDFC0001245',
      upiId: 'demomill@hdfcbank',
      isDefault: true,
    },
    {
      id: 'acc-bank-sbi',
      bankName: 'State Bank of India',
      branch: 'Civil Lines, Gondia',
      accountNumber: '30948271650',
      ifsc: 'SBIN0000376',
      upiId: 'demomill@sbi',
      isDefault: false,
    },
  ],
  numberSeries: {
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
  },
  backupStatus: {
    lastBackupAt: '2026-12-04T04:00:00+05:30',
    schedule: 'Daily at 04:00 IST',
    retentionDays: 90,
    storageUsedMb: 184,
    status: 'Healthy',
  },
};

export const SEED_APPROVAL_RULES = [
  {
    id: 'apr-rule-purchase',
    module: 'Purchase',
    label: 'Purchase Entry & Excel Import',
    enabled: true,
    thresholdPaise: 10000000, // ₹1,00,000
    steps: [
      { order: 1, roleCode: 'PE', action: 'Submit' },
      { order: 2, roleCode: 'PM', action: 'Verify & Approve (up to ₹1,00,000)' },
      { order: 3, roleCode: 'AC', action: 'Accounts Check' },
      { order: 4, roleCode: 'OW', action: 'Final Approval (above ₹1,00,000)' },
    ],
  },
  {
    id: 'apr-rule-payment',
    module: 'Payment',
    label: 'Vendor Payment & Advance',
    enabled: true,
    thresholdPaise: 15000000, // ₹1,50,000
    steps: [
      { order: 1, roleCode: 'AC', action: 'Prepare & Approve (up to ₹1,50,000)' },
      { order: 2, roleCode: 'OW', action: 'Final Approval (above ₹1,50,000)' },
    ],
  },
  {
    id: 'apr-rule-receipt',
    module: 'Receipt',
    label: 'Customer Receipt & Screenshot',
    enabled: true,
    thresholdPaise: 25000000, // ₹2,50,000
    steps: [
      { order: 1, roleCode: 'AC', action: 'Record & Approve' },
      { order: 2, roleCode: 'OW', action: 'Review (above ₹2,50,000)' },
    ],
  },
  {
    id: 'apr-rule-expense',
    module: 'Expense',
    label: 'Mill & Operational Expenses',
    enabled: true,
    thresholdPaise: 5000000, // ₹50,000
    steps: [
      { order: 1, roleCode: 'AC', action: 'Verify & Approve (up to ₹50,000)' },
      { order: 2, roleCode: 'OW', action: 'Approve (above ₹50,000)' },
    ],
  },
];
