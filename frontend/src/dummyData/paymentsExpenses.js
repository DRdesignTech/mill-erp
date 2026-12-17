import { EXPENSE_CATEGORIES, PAYMENT_MODES, VOUCHER_PREFIXES } from '@/utils/constants';
import { formatVoucherNumber } from '@/utils/formatters';
import { createSeededRng, seededInt, dateDaysAgo } from '@/dummyData/seedRandom';

// Minimal local purchase fixtures for unbuilt M6 Payments dummy seed generation
function buildApprovedPurchaseFixtures() {
  return Array.from({ length: 40 }, (_, i) => ({
    id: `pur-${i + 1}`,
    voucherNumber: formatVoucherNumber(VOUCHER_PREFIXES.purchase, i + 1),
    date: dateDaysAgo(Math.floor(((39 - i) / 39) * 165) + 1),
    vendorId: `vnd-${(i % 10) + 1}`,
    finalAmountPaise: 3200000 + (i % 7) * 450000,
    status: 'Approved',
  }));
}

function buildPayments() {
  const approvedPurchases = buildApprovedPurchaseFixtures();
  const payments = [];

  // 40 payments:
  // 0..33: Approved (34) -> calibrated so vendor outstanding is ~₹5.4 L
  // 34..37: Pending Approval (4)
  // 38: Draft (1)
  // 39: Cancelled (1)
  for (let i = 0; i < 40; i++) {
    const pur = approvedPurchases[i % approvedPurchases.length];
    const mode = PAYMENT_MODES[i % 6];
    const isRefund = i === 32 || i === 33;
    const isAdvance = i === 30 || i === 31;

    let amountPaise = pur.finalAmountPaise;
    if (i < 28) {
      // Pay two purchases or full + opening balance so vendor outstanding is ~₹5.4 L
      const pur2 = approvedPurchases[(i + 28) % approvedPurchases.length];
      amountPaise = pur.finalAmountPaise + Math.round(pur2.finalAmountPaise * 1.1);
    } else if (isAdvance) {
      amountPaise = 4000000; // ₹40,000 advance
    } else if (isRefund) {
      amountPaise = 1200000; // ₹12,000 customer refund
    }

    let status = 'Approved';
    if (i >= 34 && i <= 37) status = 'Pending Approval';
    else if (i === 38) status = 'Draft';
    else if (i === 39) status = 'Cancelled';

    const bankAccountId = mode === 'Cash' ? 'acc-cash' : i % 3 === 0 ? 'acc-bank-sbi' : 'acc-bank-hdfc';
    const date = pur.date;

    payments.push({
      id: `pay-${i + 1}`,
      voucherNumber: formatVoucherNumber(VOUCHER_PREFIXES.payment, i + 1),
      date,
      paymentType: isRefund ? 'Customer Refund' : isAdvance ? 'Vendor Advance' : 'Vendor Payment',
      partyType: isRefund ? 'customer' : 'vendor',
      partyId: isRefund ? `cust-${(i % 5) + 1}` : pur.vendorId,
      purchaseId: isRefund || isAdvance ? null : pur.id,
      amountPaise,
      mode,
      bankAccountId,
      transactionId: mode === 'Cash' ? '' : `TXN-PY-${3000 + i}`,
      rrn: mode === 'UPI' || mode === 'IMPS' ? `633855${String(100000 + i)}` : '',
      utr: mode === 'NEFT' || mode === 'RTGS' || mode === 'Bank Transfer' ? `UTR26PAY${String(40000 + i)}` : '',
      remarks: isRefund ? 'Excess advance refund to customer' : isAdvance ? 'Mandi procurement advance' : `Settlement against ${pur.voucherNumber}`,
      supportingDoc: i % 3 === 0 ? { name: `pay-advice-${i + 1}.pdf`, size: 84200, type: 'application/pdf', uploadedAt: `${date}T15:00:00+05:30` } : null,
      status,
      reconciled: status === 'Approved' && i < 16,
      cancelReason: status === 'Cancelled' ? 'Incorrect payee bank selected' : null,
      createdBy: 'usr-ac',
      createdAt: `${date}T14:50:00+05:30`,
      approvedBy: status === 'Approved' ? (amountPaise > 15000000 ? 'usr-ow' : 'usr-ac') : null,
      approvedAt: status === 'Approved' ? `${date}T16:15:00+05:30` : null,
    });
  }
  return payments;
}

function buildExpenses() {
  const rng = createSeededRng(5005);
  const expenses = [];
  const payees = [
    'MSEDCL Industrial Power',
    'Gondia Hammali Union',
    'Mahavir Gunny & Packaging',
    'Shree Laxmi Mill Engineering',
    'Vidarbha Golden Roadways',
    'Local Office & Stationery',
    'MIDC Godown Maintenance',
  ];

  for (let i = 0; i < 40; i++) {
    const daysAgo = Math.floor(((39 - i) / 39) * 175) + 1;
    const date = dateDaysAgo(daysAgo);
    const category = EXPENSE_CATEGORIES[i % EXPENSE_CATEGORIES.length];
    const mode = i % 3 === 0 ? 'Cash' : i % 2 === 0 ? 'UPI' : 'NEFT';
    const bankAccountId = mode === 'Cash' ? 'acc-cash' : 'acc-bank-hdfc';
    const amountPaise =
      category === 'Electricity'
        ? seededInt(rng, 22, 34) * 100000 // ₹22k-34k
        : category === 'Machinery Maintenance'
        ? seededInt(rng, 10, 20) * 100000
        : seededInt(rng, 25, 95) * 10000; // ₹2.5k-9.5k

    let status = 'Approved';
    if (i >= 35 && i <= 37) status = 'Pending Approval';
    else if (i === 38) status = 'Draft';
    else if (i === 39) status = 'Cancelled';

    expenses.push({
      id: `exp-${i + 1}`,
      voucherNumber: formatVoucherNumber(VOUCHER_PREFIXES.expense, i + 1),
      date,
      category,
      payeeName: payees[i % payees.length],
      amountPaise,
      mode,
      bankAccountId,
      transactionId: mode === 'Cash' ? '' : `TXN-EX-${4000 + i}`,
      rrn: mode === 'UPI' ? `633899${String(100000 + i)}` : '',
      utr: mode === 'NEFT' ? `UTR26EXP${String(50000 + i)}` : '',
      remarks: `${category} operational voucher`,
      supportingDoc: i % 4 === 0 ? { name: `exp-bill-${i + 1}.pdf`, size: 62400, type: 'application/pdf', uploadedAt: `${date}T12:00:00+05:30` } : null,
      status,
      createdBy: 'usr-ac',
      createdAt: `${date}T11:45:00+05:30`,
      approvedBy: status === 'Approved' ? (amountPaise > 5000000 ? 'usr-ow' : 'usr-ac') : null,
    });
  }
  return expenses;
}

export const SEED_PAYMENTS = buildPayments();
export const SEED_EXPENSES = buildExpenses();
