import { formatDate } from '@/utils/formatters';

export const ACCOUNT_IDS = {
  CASH: 'acc-cash',
  BANK_HDFC: 'acc-bank-hdfc',
  BANK_SBI: 'acc-bank-sbi',
  RECEIVABLE: 'acc-ar',
  PAYABLE: 'acc-ap',
  INVENTORY: 'acc-inventory',
  OUTPUT_CGST: 'acc-out-cgst',
  OUTPUT_SGST: 'acc-out-sgst',
  OUTPUT_IGST: 'acc-out-igst',
  CAPITAL: 'acc-capital',
  OPENING_EQUITY: 'acc-opening-equity',
  SALES: 'acc-sales',
  SALES_RETURN: 'acc-sales-return',
  PURCHASE: 'acc-purchase',
  PURCHASE_RETURN: 'acc-purchase-return',
  FREIGHT_MANDI: 'acc-freight-mandi',
  EXP_TRANSPORT: 'acc-exp-transport',
  EXP_LABOUR: 'acc-exp-labour',
  EXP_LOADING: 'acc-exp-loading',
  EXP_ELECTRICITY: 'acc-exp-electricity',
  EXP_MAINTENANCE: 'acc-exp-maintenance',
  EXP_PACKAGING: 'acc-exp-packaging',
  EXP_WAREHOUSE: 'acc-exp-warehouse',
  EXP_OFFICE: 'acc-exp-office',
  EXP_OTHER: 'acc-exp-other',
};

export function getExpenseAccountId(category) {
  const map = {
    Transportation: ACCOUNT_IDS.EXP_TRANSPORT,
    Labour: ACCOUNT_IDS.EXP_LABOUR,
    'Loading and Unloading': ACCOUNT_IDS.EXP_LOADING,
    Electricity: ACCOUNT_IDS.EXP_ELECTRICITY,
    'Machinery Maintenance': ACCOUNT_IDS.EXP_MAINTENANCE,
    Packaging: ACCOUNT_IDS.EXP_PACKAGING,
    Warehouse: ACCOUNT_IDS.EXP_WAREHOUSE,
    Office: ACCOUNT_IDS.EXP_OFFICE,
    'Other Operational': ACCOUNT_IDS.EXP_OTHER,
  };
  return map[category] || ACCOUNT_IDS.EXP_OTHER;
}

export function getPaymentAccountId(mode, bankAccountId) {
  if (mode === 'Cash') return ACCOUNT_IDS.CASH;
  return bankAccountId || ACCOUNT_IDS.BANK_HDFC;
}

/** Generate read-only journal lines for a single Purchase */
export function buildPurchaseJournal(purchase, vendorName) {
  if (!purchase || (purchase.status !== 'Approved' && purchase.status !== 'Returned')) return [];
  const linesTotal = Number(purchase.linesTotalPaise) || 0;
  const charges = Number(purchase.chargesTotalPaise) || 0;
  const total = Number(purchase.finalAmountPaise) || 0;
  if (total <= 0) return [];
  const entries = [];
  if (linesTotal > 0) {
    entries.push({
      accountId: ACCOUNT_IDS.PURCHASE,
      accountName: 'Purchases Account',
      partyType: 'vendor',
      partyId: purchase.vendorId,
      partyName: vendorName,
      debitPaise: linesTotal,
      creditPaise: 0,
    });
  }
  if (charges > 0) {
    entries.push({
      accountId: ACCOUNT_IDS.FREIGHT_MANDI,
      accountName: 'Freight, Mandi & Loading Charges',
      partyType: 'vendor',
      partyId: purchase.vendorId,
      partyName: vendorName,
      debitPaise: charges,
      creditPaise: 0,
    });
  }
  if (linesTotal + charges !== total) {
    // Fallback if line breakdown missing
    entries.length = 0;
    entries.push({
      accountId: ACCOUNT_IDS.PURCHASE,
      accountName: 'Purchases Account',
      partyType: 'vendor',
      partyId: purchase.vendorId,
      partyName: vendorName,
      debitPaise: total,
      creditPaise: 0,
    });
  }
  entries.push({
    accountId: ACCOUNT_IDS.PAYABLE,
    accountName: `Accounts Payable (${vendorName || purchase.vendorId})`,
    partyType: 'vendor',
    partyId: purchase.vendorId,
    partyName: vendorName,
    debitPaise: 0,
    creditPaise: total,
  });
  return entries;
}

/** Generate read-only journal lines for a Sales Invoice */
export function buildInvoiceJournal(invoice, customerName) {
  if (!invoice || invoice.status === 'Draft' || invoice.status === 'Cancelled') return [];
  const grandTotal = Number(invoice.grandTotalPaise) || 0;
  const taxable = Number(invoice.taxableTotalPaise) || 0;
  const freight = (Number(invoice.transportChargesPaise) || 0) + (Number(invoice.loadingChargesPaise) || 0);
  const cgst = Number(invoice.cgstPaise) || 0;
  const sgst = Number(invoice.sgstPaise) || 0;
  const igst = Number(invoice.igstPaise) || 0;
  if (grandTotal <= 0) return [];

  const entries = [
    {
      accountId: ACCOUNT_IDS.RECEIVABLE,
      accountName: `Accounts Receivable (${customerName || invoice.customerId})`,
      partyType: 'customer',
      partyId: invoice.customerId,
      partyName: customerName,
      debitPaise: grandTotal,
      creditPaise: 0,
    },
    {
      accountId: ACCOUNT_IDS.SALES,
      accountName: 'Sales Revenue',
      partyType: 'customer',
      partyId: invoice.customerId,
      partyName: customerName,
      debitPaise: 0,
      creditPaise: taxable + freight,
    },
  ];
  if (cgst > 0) {
    entries.push({
      accountId: ACCOUNT_IDS.OUTPUT_CGST,
      accountName: 'Output CGST',
      debitPaise: 0,
      creditPaise: cgst,
    });
  }
  if (sgst > 0) {
    entries.push({
      accountId: ACCOUNT_IDS.OUTPUT_SGST,
      accountName: 'Output SGST',
      debitPaise: 0,
      creditPaise: sgst,
    });
  }
  if (igst > 0) {
    entries.push({
      accountId: ACCOUNT_IDS.OUTPUT_IGST,
      accountName: 'Output IGST',
      debitPaise: 0,
      creditPaise: igst,
    });
  }
  return entries;
}

/** Generate read-only journal lines for Customer Receipt */
export function buildReceiptJournal(receipt, customerName, accountsMap = {}) {
  if (!receipt || receipt.status !== 'Approved') return [];
  const amount = Number(receipt.amountPaise) || 0;
  if (amount <= 0) return [];
  const bankAccId = getPaymentAccountId(receipt.mode, receipt.bankAccountId);
  const bankName = accountsMap[bankAccId]?.name || (receipt.mode === 'Cash' ? 'Cash-in-Hand' : 'HDFC Current Account');
  return [
    {
      accountId: bankAccId,
      accountName: bankName,
      debitPaise: amount,
      creditPaise: 0,
    },
    {
      accountId: ACCOUNT_IDS.RECEIVABLE,
      accountName: `Accounts Receivable (${customerName || receipt.customerId})`,
      partyType: 'customer',
      partyId: receipt.customerId,
      partyName: customerName,
      debitPaise: 0,
      creditPaise: amount,
    },
  ];
}

/** Generate read-only journal lines for Vendor Payment / Customer Refund */
export function buildPaymentJournal(payment, partyName, accountsMap = {}) {
  if (!payment || payment.status !== 'Approved') return [];
  const amount = Number(payment.amountPaise) || 0;
  if (amount <= 0) return [];
  const bankAccId = getPaymentAccountId(payment.mode, payment.bankAccountId);
  const bankName = accountsMap[bankAccId]?.name || (payment.mode === 'Cash' ? 'Cash-in-Hand' : 'HDFC Current Account');
  const isRefund = payment.paymentType === 'Customer Refund';
  return [
    {
      accountId: isRefund ? ACCOUNT_IDS.RECEIVABLE : ACCOUNT_IDS.PAYABLE,
      accountName: isRefund
        ? `Accounts Receivable (${partyName || payment.partyId})`
        : `Accounts Payable (${partyName || payment.partyId})`,
      partyType: isRefund ? 'customer' : 'vendor',
      partyId: payment.partyId,
      partyName,
      debitPaise: amount,
      creditPaise: 0,
    },
    {
      accountId: bankAccId,
      accountName: bankName,
      debitPaise: 0,
      creditPaise: amount,
    },
  ];
}

/** Generate read-only journal lines for Expense */
export function buildExpenseJournal(expense, accountsMap = {}) {
  if (!expense || expense.status !== 'Approved') return [];
  const amount = Number(expense.amountPaise) || 0;
  if (amount <= 0) return [];
  const expAccId = getExpenseAccountId(expense.category);
  const bankAccId = getPaymentAccountId(expense.mode, expense.bankAccountId);
  const expName = accountsMap[expAccId]?.name || `${expense.category} Expense`;
  const bankName = accountsMap[bankAccId]?.name || (expense.mode === 'Cash' ? 'Cash-in-Hand' : 'HDFC Current Account');
  return [
    {
      accountId: expAccId,
      accountName: expName,
      debitPaise: amount,
      creditPaise: 0,
    },
    {
      accountId: bankAccId,
      accountName: bankName,
      debitPaise: 0,
      creditPaise: amount,
    },
  ];
}

/** Generate journal lines for Purchase Return */
export function buildPurchaseReturnJournal(pr, vendorName) {
  if (!pr || pr.status !== 'Approved') return [];
  const amount = Number(pr.amountPaise) || 0;
  if (amount <= 0) return [];
  return [
    {
      accountId: ACCOUNT_IDS.PAYABLE,
      accountName: `Accounts Payable (${vendorName || pr.vendorId})`,
      partyType: 'vendor',
      partyId: pr.vendorId,
      partyName: vendorName,
      debitPaise: amount,
      creditPaise: 0,
    },
    {
      accountId: ACCOUNT_IDS.PURCHASE_RETURN,
      accountName: 'Purchase Return',
      debitPaise: 0,
      creditPaise: amount,
    },
  ];
}

/** Generate journal lines for Sales Return / Credit Note / Debit Note */
export function buildSalesNoteJournal(note, partyName) {
  if (!note || note.status === 'Cancelled') return [];
  const amount = Number(note.amountPaise) || 0;
  if (amount <= 0) return [];
  if (note.noteType === 'Debit Note' && note.partyType === 'vendor') {
    return [
      {
        accountId: ACCOUNT_IDS.PAYABLE,
        accountName: `Accounts Payable (${partyName})`,
        partyType: 'vendor',
        partyId: note.partyId,
        partyName,
        debitPaise: amount,
        creditPaise: 0,
      },
      {
        accountId: ACCOUNT_IDS.PURCHASE_RETURN,
        accountName: 'Purchase Return',
        debitPaise: 0,
        creditPaise: amount,
      },
    ];
  }
  if (note.noteType === 'Debit Note') {
    return [
      {
        accountId: ACCOUNT_IDS.RECEIVABLE,
        accountName: `Accounts Receivable (${partyName})`,
        partyType: 'customer',
        partyId: note.partyId,
        partyName,
        debitPaise: amount,
        creditPaise: 0,
      },
      {
        accountId: ACCOUNT_IDS.SALES,
        accountName: 'Sales Revenue',
        debitPaise: 0,
        creditPaise: amount,
      },
    ];
  }
  // Sales Return or Credit Note
  return [
    {
      accountId: ACCOUNT_IDS.SALES_RETURN,
      accountName: 'Sales Return & Allowances',
      debitPaise: amount,
      creditPaise: 0,
    },
    {
      accountId: ACCOUNT_IDS.RECEIVABLE,
      accountName: `Accounts Receivable (${partyName})`,
      partyType: 'customer',
      partyId: note.partyId,
      partyName,
      debitPaise: 0,
      creditPaise: amount,
    },
  ];
}

export function formatJournalSummary(entries = []) {
  return entries.map((e) => ({
    ...e,
    type: e.debitPaise > 0 ? 'Dr' : 'Cr',
    amountPaise: e.debitPaise > 0 ? e.debitPaise : e.creditPaise,
  }));
}

export function formatVoucherDate(dateStr) {
  return formatDate(dateStr);
}
