import { createSeededRng, seededInt, dateDaysAgo } from '@/dummyData/seedRandom';
import { formatVoucherNumber } from '@/utils/formatters';
import { COMPANY_STATE_CODE, PAYMENT_MODES, VOUCHER_PREFIXES } from '@/utils/constants';

// Minimal local fixtures for unbuilt M6 Sales dummy seed generation
const SEED_CUSTOMERS = [
  { id: 'cust-1', billingAddress: 'Nagpur Sitabuldi Wholesale Market, MH', shippingAddress: 'Nagpur Sitabuldi Wholesale Market, MH', stateCode: '27', gstin: '27AABCA2200F1Z1' },
  { id: 'cust-2', billingAddress: 'Pune Market Yard Gultekdi, MH', shippingAddress: 'Pune Market Yard Gultekdi, MH', stateCode: '27', gstin: '27AABCB2241G1Z2' },
  { id: 'cust-3', billingAddress: 'Hyderabad Begum Bazar, TS', shippingAddress: 'Hyderabad Begum Bazar, TS', stateCode: '36', gstin: '36AABCC2282H1Z3' },
  { id: 'cust-4', billingAddress: 'Raipur Gudhiyari Road, CG', shippingAddress: 'Raipur Gudhiyari Road, CG', stateCode: '22', gstin: '22AABCD2323I1Z4' },
  { id: 'cust-5', billingAddress: 'Amravati Rajkamal Chowk, MH', shippingAddress: 'Amravati Rajkamal Chowk, MH', stateCode: '27', gstin: '27AABCE2364J1Z5' },
  { id: 'cust-6', billingAddress: 'Thane APMC Vashi Sector 19, MH', shippingAddress: 'Thane APMC Vashi Sector 19, MH', stateCode: '27', gstin: '27AABCF2405K1Z6' },
];

const FINISHED_PRODUCTS = [
  { id: 'prd-5', name: 'HMT Kolam Raw Rice', category: 'Raw Rice', hsn: '100630', gstRate: 5, defaultRatePerQuintalPaise: 465000 },
  { id: 'prd-6', name: 'Sona Masoori Raw Rice', category: 'Raw Rice', hsn: '100630', gstRate: 5, defaultRatePerQuintalPaise: 485000 },
  { id: 'prd-8', name: '1121 Steam Basmati Rice', category: 'Basmati Rice', hsn: '100630', gstRate: 5, defaultRatePerQuintalPaise: 840000 },
  { id: 'prd-18', name: 'Chana Dal Sortex', category: 'Chana Dal', hsn: '071320', gstRate: 5, defaultRatePerQuintalPaise: 725000 },
  { id: 'prd-21', name: 'Moong Dal Dhuli (Yellow)', category: 'Moong Dal', hsn: '071331', gstRate: 5, defaultRatePerQuintalPaise: 985000 },
  { id: 'prd-26', name: 'Toor Dal Fatka (Polished)', category: 'Toor Dal', hsn: '071360', gstRate: 5, defaultRatePerQuintalPaise: 1290000 },
];

const SEED_WAREHOUSES = [{ id: 'wh-1' }, { id: 'wh-2' }, { id: 'wh-3' }];

function buildInvoices() {
  const rng = createSeededRng(4004);
  const finishedProducts = FINISHED_PRODUCTS;
  const invoices = [];

  // 60 invoices:
  // 0..25: Paid (26)
  // 26..41: Partially Paid (16)
  // 42..53: Issued (unpaid / overdue) (12)
  // 54..56: Draft (3)
  // 57..59: Cancelled (3)
  for (let i = 0; i < 60; i++) {
    const customer = SEED_CUSTOMERS[i % SEED_CUSTOMERS.length];
    const prod = finishedProducts[i % finishedProducts.length];
    const wh = SEED_WAREHOUSES[prod.category.includes('Dal') ? 2 : 1];
    const daysAgo = i >= 54 ? seededInt(rng, 0, 3) : Math.floor(((53 - i) / 53) * 170) + 1;
    const date = dateDaysAgo(daysAgo);
    const dueDate = dateDaysAgo(daysAgo - 15);

    // Calibrated so 54 active invoices average ~₹60,700 -> ~₹32.8 L
    const qtyQtl = seededInt(rng, 6, 11);
    const ratePaise = prod.defaultRatePerQuintalPaise;
    const grossPaise = qtyQtl * ratePaise;
    const discountPaise = i % 4 === 0 ? Math.round(grossPaise * 0.02) : 0;
    const taxablePaise = grossPaise - discountPaise;
    const gstRate = prod.gstRate;
    const gstTotalPaise = Math.round((taxablePaise * gstRate) / 100);
    const isIntraState = !customer.stateCode || customer.stateCode === COMPANY_STATE_CODE;
    const cgstPaise = isIntraState ? Math.round(gstTotalPaise / 2) : 0;
    const sgstPaise = isIntraState ? gstTotalPaise - cgstPaise : 0;
    const igstPaise = isIntraState ? 0 : gstTotalPaise;

    const transportChargesPaise = seededInt(rng, 6, 15) * 10000;
    const loadingChargesPaise = qtyQtl * 1200;
    const grandTotalPaise = taxablePaise + cgstPaise + sgstPaise + igstPaise + transportChargesPaise + loadingChargesPaise;

    let status = 'Paid';
    if (i >= 26 && i <= 41) status = 'Partially Paid';
    else if (i >= 42 && i <= 53) status = 'Issued';
    else if (i >= 54 && i <= 56) status = 'Draft';
    else if (i >= 57) status = 'Cancelled';

    // Special ₹50,000+ invoice at i=42 for Bank Reconciliation demo
    const adjustedGrandTotal = i === 42 ? 5000000 : grandTotalPaise;
    const adjustedTaxable = i === 42 ? 5000000 - cgstPaise - sgstPaise - igstPaise - transportChargesPaise - loadingChargesPaise : taxablePaise;

    const mode = PAYMENT_MODES[i % 5];

    invoices.push({
      id: `inv-${i + 1}`,
      invoiceNumber: formatVoucherNumber(VOUCHER_PREFIXES.invoice, i + 1),
      date,
      dueDate,
      customerId: customer.id,
      billingAddress: customer.billingAddress,
      shippingAddress: customer.shippingAddress,
      gstin: customer.gstin,
      isIntraState,
      warehouseId: wh.id,
      lines: [
        {
          id: `il-${i + 1}-1`,
          productId: prod.id,
          productName: prod.name,
          hsn: prod.hsn,
          quantity: qtyQtl,
          unit: 'Quintal',
          weightKg: qtyQtl * 100,
          ratePaise: i === 42 ? Math.round(adjustedTaxable / qtyQtl) : ratePaise,
          discountPaise: i === 42 ? 0 : discountPaise,
          taxablePaise: adjustedTaxable,
          gstRate,
          cgstPaise,
          sgstPaise,
          igstPaise,
          lineTotalPaise: adjustedTaxable + cgstPaise + sgstPaise + igstPaise,
        },
      ],
      taxableTotalPaise: adjustedTaxable,
      cgstPaise,
      sgstPaise,
      igstPaise,
      transportChargesPaise,
      loadingChargesPaise,
      grandTotalPaise: adjustedGrandTotal,
      // Payment details recorded on invoice (per client requirement)
      paymentInfo: {
        mode,
        transactionRef: mode === 'Cash' ? '' : `TXN${202600 + i}`,
        rrn: mode === 'UPI' || mode === 'IMPS' ? `633810${String(100000 + i)}` : '',
        utr: mode === 'NEFT' || mode === 'RTGS' || mode === 'Bank Transfer' ? `HDFCR52026${String(100000 + i)}` : '',
        transactionDate: date,
        bankUpiDetails: mode === 'UPI' ? 'demomill@hdfcbank' : 'HDFC Bank ..9104',
        remarks: 'Standard mill dispatch terms',
      },
      status,
      cancelReason: status === 'Cancelled' ? 'Order revised by customer before dispatch' : null,
      createdBy: i % 3 === 0 ? 'usr-ac' : 'usr-se',
      createdAt: `${date}T13:15:00+05:30`,
      editedBy: i % 6 === 0 ? 'usr-ac' : null,
      approvedBy: status !== 'Draft' && status !== 'Cancelled' ? 'usr-ac' : null,
    });
  }

  return invoices;
}

export const SEED_INVOICES = buildInvoices();

export const SEED_SALES_NOTES = [
  {
    id: 'sn-1',
    noteNumber: 'SR/26-27/0001',
    noteType: 'Sales Return',
    partyType: 'customer',
    partyId: SEED_INVOICES[4].customerId,
    invoiceId: SEED_INVOICES[4].id,
    date: '2026-09-20',
    productId: SEED_INVOICES[4].lines[0].productId,
    warehouseId: 'wh-2',
    quantity: 2,
    unit: 'Quintal',
    qtyKg: 200,
    amountPaise: SEED_INVOICES[4].lines[0].ratePaise * 2,
    reason: '2 bags damaged during unloading at buyer godown',
    status: 'Approved',
    createdBy: 'usr-se',
    approvedBy: 'usr-ac',
  },
  {
    id: 'sn-2',
    noteNumber: 'CN/26-27/0001',
    noteType: 'Credit Note',
    partyType: 'customer',
    partyId: SEED_INVOICES[12].customerId,
    invoiceId: SEED_INVOICES[12].id,
    date: '2026-10-25',
    amountPaise: 450000, // ₹4,500
    reason: 'Volume rebate discount settled for Q3',
    status: 'Approved',
    createdBy: 'usr-ac',
    approvedBy: 'usr-ow',
  },
  {
    id: 'sn-3',
    noteNumber: 'DN/26-27/0001',
    noteType: 'Debit Note',
    partyType: 'customer',
    partyId: SEED_INVOICES[18].customerId,
    invoiceId: SEED_INVOICES[18].id,
    date: '2026-11-14',
    amountPaise: 280000, // ₹2,800
    reason: 'Additional gunny packing & detention charge',
    status: 'Approved',
    createdBy: 'usr-ac',
    approvedBy: 'usr-ow',
  },
  {
    id: 'sn-4',
    noteNumber: 'DN/26-27/0002',
    noteType: 'Debit Note',
    partyType: 'vendor',
    partyId: 'vnd-2',
    date: '2026-11-19',
    amountPaise: 320000, // ₹3,200
    reason: 'Short weight deduction on mandi lot',
    status: 'Approved',
    createdBy: 'usr-ac',
    approvedBy: 'usr-ow',
  },
];
