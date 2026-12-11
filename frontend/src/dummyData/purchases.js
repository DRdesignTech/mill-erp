import { SEED_VENDORS } from '@/dummyData/vendors';
import { SEED_PRODUCTS } from '@/dummyData/products';
import { createSeededRng, seededInt, dateDaysAgo } from '@/dummyData/seedRandom';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';

function buildPurchases() {
  const rng = createSeededRng(3003);
  const rawProducts = SEED_PRODUCTS.slice(0, 17);
  const purchases = [];

  // 80 purchases over last 180 days:
  // 0..65: Approved (66)
  // 66..67: Returned (2)
  // 68..72: Pending Approval (5)
  // 73..75: Draft (3)
  // 76..77: Rejected (2)
  // 78..79: Cancelled (2)
  for (let i = 0; i < 80; i++) {
    const vendor = SEED_VENDORS[i % SEED_VENDORS.length];
    const prod = rawProducts[i % rawProducts.length];
    const daysAgo = i >= 68 ? seededInt(rng, 0, 5) : Math.floor(((67 - i) / 67) * 175) + 1;
    const date = dateDaysAgo(daysAgo);

    // Calibrated around ₹36,000 average for 68 active purchases -> ~₹24.5 L
    const qtyQtl = seededInt(rng, 5, 10);
    const ratePaise = prod.defaultRatePerQuintalPaise;
    const lineAmountPaise = qtyQtl * ratePaise;
    const loadingPaise = qtyQtl * 1500; // ₹15/qtl
    const transportPaise = seededInt(rng, 8, 22) * 10000;
    const labourPaise = qtyQtl * 1000;
    const commissionPaise = Math.round(lineAmountPaise * 0.015);
    const otherExpensesPaise = seededInt(rng, 0, 4) * 10000;
    const chargesTotalPaise = loadingPaise + transportPaise + labourPaise + commissionPaise + otherExpensesPaise;
    const finalAmountPaise = lineAmountPaise + chargesTotalPaise;

    let status = 'Approved';
    if (i === 66 || i === 67) status = 'Returned';
    else if (i >= 68 && i <= 72) status = 'Pending Approval';
    else if (i >= 73 && i <= 75) status = 'Draft';
    else if (i === 76 || i === 77) status = 'Rejected';
    else if (i >= 78) status = 'Cancelled';

    let paymentStatus = 'Unpaid';
    if (status === 'Approved') {
      if (i < 48) paymentStatus = 'Paid';
      else if (i < 55) paymentStatus = 'Partially Paid';
      else if (daysAgo > 30) paymentStatus = 'Overdue';
      else paymentStatus = 'Unpaid';
    }

    const source = i % 3 === 0 ? 'Excel' : 'Manual';

    purchases.push({
      id: `pur-${i + 1}`,
      voucherNumber: formatVoucherNumber(VOUCHER_PREFIXES.purchase, i + 1),
      date,
      dueDate: dateDaysAgo(daysAgo - 15),
      vendorId: vendor.id,
      source,
      uploadId: source === 'Excel' ? `imp-${(i % 4) + 1}` : null,
      lines: [
        {
          id: `pl-${i + 1}-1`,
          productId: prod.id,
          category: prod.category,
          productName: prod.name,
          quantity: qtyQtl,
          unit: 'Quintal',
          weightKg: qtyQtl * 100,
          ratePaise,
          amountPaise: lineAmountPaise,
        },
      ],
      linesTotalPaise: lineAmountPaise,
      loadingPaise,
      transportPaise,
      labourPaise,
      commissionPaise,
      otherExpensesPaise,
      chargesTotalPaise,
      finalAmountPaise,
      status,
      paymentStatus,
      remarks: source === 'Excel' ? 'Imported from mandi Excel sheet' : 'Direct mandi procurement',
      billAttachment: i % 2 === 0 ? { name: `bill-${i + 1}.pdf`, size: 142800, type: 'application/pdf', uploadedAt: `${date}T12:00:00+05:30` } : null,
      cancelReason: status === 'Cancelled' ? 'Duplicate mandi entry cancelled by owner' : null,
      rejectReason: status === 'Rejected' ? 'Moisture level exceeded 16% limit' : null,
      createdBy: i % 2 === 0 ? 'usr-pe' : 'usr-pm',
      createdAt: `${date}T10:30:00+05:30`,
      editedBy: i % 5 === 0 ? 'usr-pm' : null,
      approvedBy: status === 'Approved' || status === 'Returned' ? (finalAmountPaise > 10000000 ? 'usr-ow' : 'usr-pm') : null,
      approvedAt: status === 'Approved' || status === 'Returned' ? `${date}T16:00:00+05:30` : null,
    });
  }
  return purchases;
}

export const SEED_PURCHASES = buildPurchases();

export const SEED_PURCHASE_RETURNS = [
  {
    id: 'pr-1',
    returnNumber: 'PR/26-27/0001',
    date: '2026-10-18',
    purchaseId: 'pur-67',
    vendorId: SEED_PURCHASES[66].vendorId,
    productId: SEED_PURCHASES[66].lines[0].productId,
    warehouseId: 'wh-1',
    quantity: 4,
    unit: 'Quintal',
    qtyKg: 400,
    amountPaise: SEED_PURCHASES[66].lines[0].ratePaise * 4,
    reason: 'High broken grain percentage detected at weighbridge',
    status: 'Approved',
    createdBy: 'usr-pm',
    approvedBy: 'usr-ow',
    createdAt: '2026-10-18T14:20:00+05:30',
  },
  {
    id: 'pr-2',
    returnNumber: 'PR/26-27/0002',
    date: '2026-11-12',
    purchaseId: 'pur-68',
    vendorId: SEED_PURCHASES[67].vendorId,
    productId: SEED_PURCHASES[67].lines[0].productId,
    warehouseId: 'wh-1',
    quantity: 3,
    unit: 'Quintal',
    qtyKg: 300,
    amountPaise: SEED_PURCHASES[67].lines[0].ratePaise * 3,
    reason: 'Damp bags returned to mandi agent',
    status: 'Approved',
    createdBy: 'usr-pm',
    approvedBy: 'usr-ow',
    createdAt: '2026-11-12T15:10:00+05:30',
  },
];
