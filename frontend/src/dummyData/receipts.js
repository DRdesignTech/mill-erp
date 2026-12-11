import { SEED_INVOICES } from '@/dummyData/invoices';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';

// Generate realistic inline SVG data-URI payment screenshot so previews and zoom work offline
function makeReceiptScreenshotSvg(receiptNo, amountRupees, mode, refCode) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="580" viewBox="0 0 420 580">
  <rect width="420" height="580" rx="16" fill="#FAF8F4" stroke="#C9C1B1" stroke-width="2"/>
  <rect x="0" y="0" width="420" height="92" rx="16" fill="#1B2632"/>
  <text x="24" y="42" font-family="sans-serif" font-size="16" font-weight="bold" fill="#FFB162">UPI / BANK PAYMENT ADVICE</text>
  <text x="24" y="68" font-family="sans-serif" font-size="12" fill="#EEE9DF">Demo Customer Transfer Confirmation</text>
  <circle cx="210" cy="148" r="28" fill="#E6F2EA" stroke="#2F6B45" stroke-width="2"/>
  <path d="M196 148 l10 10 l18 -20" fill="none" stroke="#2F6B45" stroke-width="3.5" stroke-linecap="round"/>
  <text x="210" y="205" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="bold" fill="#1B2632">INR ${Number(amountRupees).toLocaleString('en-IN')}.00</text>
  <text x="210" y="228" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#5B6572">Mode: ${mode} • Ref: ${receiptNo}</text>
  <line x1="28" y1="255" x2="392" y2="255" stroke="#C9C1B1" stroke-dasharray="4 4"/>
  <text x="28" y="290" font-family="sans-serif" font-size="12" fill="#5B6572">To Beneficiary</text>
  <text x="28" y="310" font-family="sans-serif" font-size="14" font-weight="bold" fill="#1B2632">Julfkar Rice &amp; Pulses Mill (HDFC ..9104)</text>
  <text x="28" y="352" font-family="sans-serif" font-size="12" fill="#5B6572">UTR / RRN Reference</text>
  <text x="28" y="372" font-family="monospace" font-size="14" font-weight="bold" fill="#2C3B4D">${refCode}</text>
  <text x="28" y="414" font-family="sans-serif" font-size="12" fill="#5B6572">Status Note</text>
  <text x="28" y="434" font-family="sans-serif" font-size="12" fill="#A35139">Supporting screenshot attached to receipt</text>
  <rect x="28" y="476" width="364" height="64" rx="8" fill="#EEE9DF"/>
  <text x="44" y="504" font-family="sans-serif" font-size="11" fill="#5B6572">Bank verification happens only during Bank</text>
  <text x="44" y="522" font-family="sans-serif" font-size="11" fill="#5B6572">Reconciliation matching.</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function buildReceipts() {
  const receipts = [];
  // 26 Paid invoices -> 26 full receipts (all Approved)
  // 16 Partially Paid invoices -> 16 partial receipts (12 Approved, 2 Pending Approval, 1 Draft, 1 Cancelled)
  // Plus 3 extra advance / pending receipts -> total 45 receipts!
  // Let's also ensure total approved receipts leaves customer outstanding near ₹8.2 L.
  const paidInvoices = SEED_INVOICES.filter((inv) => inv.status === 'Paid');
  const partialInvoices = SEED_INVOICES.filter((inv) => inv.status === 'Partially Paid');

  const modes = ['UPI', 'NEFT', 'RTGS', 'IMPS', 'Bank Transfer', 'Cash', 'Cheque'];

  paidInvoices.forEach((inv, idx) => {
    const rctNo = formatVoucherNumber(VOUCHER_PREFIXES.receipt, idx + 1);
    const mode = modes[idx % modes.length];
    const bankAccountId = mode === 'Cash' ? 'acc-cash' : idx % 3 === 0 ? 'acc-bank-sbi' : 'acc-bank-hdfc';
    const rrn = mode === 'UPI' || mode === 'IMPS' ? `633900${String(100000 + idx)}` : '';
    const utr = mode === 'NEFT' || mode === 'RTGS' || mode === 'Bank Transfer' ? `UTR26HDFC${String(20000 + idx)}` : '';
    const refCode = utr || rrn || `TXN-${idx + 101}`;
    const screenshots =
      mode === 'Cash'
        ? []
        : [
            {
              id: `att-rct-${idx + 1}-1`,
              name: `payment-proof-${idx + 1}.svg`,
              size: 4820,
              type: 'image/svg+xml',
              uploadedAt: `${inv.date}T16:10:00+05:30`,
              dataUrl: makeReceiptScreenshotSvg(rctNo, Math.round(inv.grandTotalPaise / 100), mode, refCode),
            },
          ];

    receipts.push({
      id: `rct-${idx + 1}`,
      receiptNumber: rctNo,
      date: inv.date,
      customerId: inv.customerId,
      invoiceId: inv.id,
      amountPaise: inv.grandTotalPaise,
      mode,
      transactionId: `TXN-RC-${1000 + idx}`,
      rrn,
      utr,
      bankAccountId,
      receivingBank: mode === 'Cash' ? 'Cash Counter' : bankAccountId === 'acc-bank-sbi' ? 'State Bank of India ..1650' : 'HDFC Bank ..9104',
      remarks: 'Received against sales invoice',
      screenshots,
      reconciled: idx < 14, // First 14 reconciled, others "Not reconciled"
      status: 'Approved',
      createdBy: 'usr-ac',
      createdAt: `${inv.date}T16:05:00+05:30`,
      approvedBy: 'usr-ac',
      approvedAt: `${inv.date}T16:30:00+05:30`,
    });
  });

  partialInvoices.forEach((inv, j) => {
    const seq = paidInvoices.length + j + 1;
    const rctNo = formatVoucherNumber(VOUCHER_PREFIXES.receipt, seq);
    const mode = j % 2 === 0 ? 'UPI' : 'NEFT';
    const partialAmountPaise = Math.round(inv.grandTotalPaise * 0.82);
    const rrn = mode === 'UPI' ? `633911${String(100000 + seq)}` : '';
    const utr = mode === 'NEFT' ? `UTR26NEFT${String(30000 + seq)}` : '';
    const refCode = utr || rrn;

    let status = 'Approved';
    if (j === 12 || j === 13) status = 'Pending Approval';
    else if (j === 14) status = 'Draft';
    else if (j === 15) status = 'Cancelled';

    receipts.push({
      id: `rct-${seq}`,
      receiptNumber: rctNo,
      date: inv.date,
      customerId: inv.customerId,
      invoiceId: inv.id,
      amountPaise: partialAmountPaise,
      mode,
      transactionId: `TXN-RC-${1000 + seq}`,
      rrn,
      utr,
      bankAccountId: 'acc-bank-hdfc',
      receivingBank: 'HDFC Bank ..9104',
      remarks: 'Part payment received',
      screenshots: [
        {
          id: `att-rct-${seq}-1`,
          name: `upi-screenshot-${seq}.svg`,
          size: 4650,
          type: 'image/svg+xml',
          uploadedAt: `${inv.date}T17:15:00+05:30`,
          dataUrl: makeReceiptScreenshotSvg(rctNo, Math.round(partialAmountPaise / 100), mode, refCode),
        },
        ...(j < 2
          ? [
              {
                id: `att-rct-${seq}-2`,
                name: `bank-sms-${seq}.svg`,
                size: 4210,
                type: 'image/svg+xml',
                uploadedAt: `${inv.date}T17:16:00+05:30`,
                dataUrl: makeReceiptScreenshotSvg(rctNo, Math.round(partialAmountPaise / 100), mode, refCode),
              },
            ]
          : []),
      ],
      reconciled: false,
      status,
      cancelReason: status === 'Cancelled' ? 'Cheque bounced / entry superseded' : null,
      createdBy: 'usr-ac',
      createdAt: `${inv.date}T17:10:00+05:30`,
      approvedBy: status === 'Approved' ? 'usr-ac' : null,
      approvedAt: status === 'Approved' ? `${inv.date}T17:30:00+05:30` : null,
    });
  });

  // 3 more receipts on opening balances / recent transfers (total = 45)
  const extras = [
    { id: 'rct-43', seq: 43, date: '2026-08-14', customerId: 'cust-1', invoiceId: null, amountPaise: 30000000, mode: 'NEFT', utr: 'UTR26OPEN0001', status: 'Approved' },
    { id: 'rct-44', seq: 44, date: '2026-09-18', customerId: 'cust-2', invoiceId: null, amountPaise: 42000000, mode: 'RTGS', utr: 'UTR26OPEN0002', status: 'Approved' },
    { id: 'rct-45', seq: 45, date: '2026-12-03', customerId: 'cust-3', invoiceId: SEED_INVOICES[42].id, amountPaise: 5000000, mode: 'NEFT', utr: 'UTR26DEC50000', status: 'Pending Approval' },
  ];

  extras.forEach((ex) => {
    const rctNo = formatVoucherNumber(VOUCHER_PREFIXES.receipt, ex.seq);
    receipts.push({
      id: ex.id,
      receiptNumber: rctNo,
      date: ex.date,
      customerId: ex.customerId,
      invoiceId: ex.invoiceId,
      amountPaise: ex.amountPaise,
      mode: ex.mode,
      transactionId: `TXN-RC-${1000 + ex.seq}`,
      rrn: '',
      utr: ex.utr,
      bankAccountId: 'acc-bank-hdfc',
      receivingBank: 'HDFC Bank ..9104',
      remarks: ex.seq === 45 ? '₹50,000 customer transfer pending approval & bank match' : 'Received against opening balance',
      screenshots: [
        {
          id: `att-${ex.id}-1`,
          name: `transfer-${ex.seq}.svg`,
          size: 4720,
          type: 'image/svg+xml',
          uploadedAt: `${ex.date}T14:20:00+05:30`,
          dataUrl: makeReceiptScreenshotSvg(rctNo, Math.round(ex.amountPaise / 100), ex.mode, ex.utr),
        },
      ],
      reconciled: false,
      status: ex.status,
      createdBy: 'usr-ac',
      createdAt: `${ex.date}T14:15:00+05:30`,
      approvedBy: ex.status === 'Approved' ? 'usr-ac' : null,
      approvedAt: ex.status === 'Approved' ? `${ex.date}T14:30:00+05:30` : null,
    });
  });

  return receipts;
}

export const SEED_RECEIPTS = buildReceipts();
