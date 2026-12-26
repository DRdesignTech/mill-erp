import { apiRequest, apiDownload, buildQueryString, resolveApiHostUrl } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';
import { toPaise } from '@/utils/formatters';

export const UI_MODE_TO_API = {
  Cash: 'CASH',
  CASH: 'CASH',
  UPI: 'UPI',
  NEFT: 'NEFT',
  RTGS: 'RTGS',
  IMPS: 'IMPS',
  'Bank Transfer': 'BANK_TRANSFER',
  BANK_TRANSFER: 'BANK_TRANSFER',
  Cheque: 'CHEQUE',
  CHEQUE: 'CHEQUE',
  Other: 'OTHER',
  OTHER: 'OTHER',
};

export const API_MODE_TO_UI = {
  CASH: 'Cash',
  UPI: 'UPI',
  NEFT: 'NEFT',
  RTGS: 'RTGS',
  IMPS: 'IMPS',
  BANK_TRANSFER: 'Bank Transfer',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};

export function toApiMode(mode) {
  return UI_MODE_TO_API[mode] || String(mode || 'CASH').toUpperCase().replace(/\s+/g, '_');
}

export function normalizeMode(mode) {
  if (!mode) return 'Cash';
  return API_MODE_TO_UI[String(mode).toUpperCase()] || mode;
}

export function normalizeDocStatus(raw) {
  const map = {
    DRAFT: 'Draft',
    PENDING_APPROVAL: 'Pending Approval',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    RETURNED: 'Returned',
    CANCELLED: 'Cancelled',
  };
  return map[raw] || raw || 'Draft';
}

export function normalizeInvoiceStatus(rawStatus, paymentStatus) {
  if (rawStatus === 'APPROVED') {
    if (paymentStatus === 'PAID') return 'Paid';
    if (paymentStatus === 'PARTIAL') return 'Partially Paid';
    return 'Issued';
  }
  return normalizeDocStatus(rawStatus);
}

export function normalizeAttachment(att, downloadFnUrl) {
  if (!att) return null;
  const resolved = att.url || downloadFnUrl || null;
  return {
    ...att,
    id: att.id,
    name: att.originalName || att.name || 'attachment',
    size: att.sizeBytes ?? att.size ?? 0,
    type: att.mimeType || att.type || '',
    url: resolved ? resolveApiHostUrl(resolved) : null,
    isServerFile: true,
  };
}

export function normalizeInvoice(inv) {
  if (!inv) return null;
  const rawStatus = inv.status || 'DRAFT';
  const paymentStatus = inv.paymentStatus || 'UNPAID';
  const warehouseId = inv.warehouseId || inv.dispatchDocument?.warehouseId || inv.lines?.[0]?.warehouseId || '';
  return {
    ...inv,
    date: inv.invoiceDate || inv.date,
    warehouseId,
    gstin: inv.customerGstin || inv.gstin || '',
    rawStatus,
    status: normalizeInvoiceStatus(rawStatus, paymentStatus),
    subtotalPaise: toPaise(inv.subtotal),
    discountTotalPaise: toPaise(inv.discountTotal),
    taxableTotalPaise: toPaise(inv.taxableTotal),
    cgstPaise: toPaise(inv.cgstTotal),
    sgstPaise: toPaise(inv.sgstTotal),
    igstPaise: toPaise(inv.igstTotal),
    taxTotalPaise: toPaise(inv.taxTotal),
    transportChargesPaise: toPaise(inv.transportCharges),
    loadingChargesPaise: toPaise(inv.loadingCharges),
    juteBoriChargesPaise: toPaise(inv.juteBoriCharges),
    otherChargesPaise: toPaise(inv.otherCharges),
    chargesTotalPaise: toPaise(inv.chargesTotal),
    grandTotalPaise: toPaise(inv.grandTotal),
    returnedAmount: inv.returnedAmount || '0.00',
    returnedAmountPaise: toPaise(inv.returnedAmount || 0),
    effectiveTotalPaise: inv.effectiveTotal !== undefined ? toPaise(inv.effectiveTotal) : toPaise(inv.grandTotal),
    receivedPaise: toPaise(inv.receivedAmount),
    balancePaise: toPaise(inv.balanceAmount),
    lines: (inv.lines || []).map((l) => ({
      ...l,
      hsn: l.hsnCode || l.hsn || '',
      weightKg: Number(l.weightKg ?? l.quantityKg) || 0,
      quantity: Number(l.quantity) || 0,
      returnedQuantity: Number(l.returnedQuantity ?? 0),
      effectiveQuantity: l.effectiveQuantity !== undefined ? Number(l.effectiveQuantity) : (Number(l.quantity) || 0),
      returnedWeightKg: Number(l.returnedWeightKg ?? 0),
      effectiveWeightKg: l.effectiveWeightKg !== undefined ? Number(l.effectiveWeightKg) : (Number(l.quantityKg) || 0),
      ratePaise: toPaise(l.rate),
      discountPaise: toPaise(l.discountAmount),
      taxablePaise: toPaise(l.taxableAmount),
      gstRate: Number(l.gstRate) || 0,
      cgstPaise: toPaise(l.cgstAmount),
      sgstPaise: toPaise(l.sgstAmount),
      igstPaise: toPaise(l.igstAmount),
      lineTotalPaise: toPaise(l.lineTotal),
      returnedAmountPaise: toPaise(l.returnedAmount || 0),
      effectiveLineTotalPaise: l.effectiveLineTotal !== undefined ? toPaise(l.effectiveLineTotal) : toPaise(l.lineTotal),
      isFullyReturned: Boolean(l.isFullyReturned),
      returnVouchers: Array.isArray(l.returnVouchers) ? l.returnVouchers : [],
    })),
    attachments: (inv.attachments || []).map((a) =>
      normalizeAttachment(a, `${API_ENDPOINTS.SALES_INVOICES.ROOT}/${inv.id}/attachments/${a.id}/url`)
    ),
  };
}

export function normalizeReceipt(r) {
  if (!r) return null;
  const rawStatus = r.status || 'DRAFT';
  const allocations = Array.isArray(r.allocations) ? r.allocations : [];
  const pendingAllocations = Array.isArray(r.pendingAllocations) ? r.pendingAllocations : [];
  const firstInvoiceId =
    allocations[0]?.targetId ||
    allocations[0]?.invoiceId ||
    pendingAllocations[0]?.invoiceId ||
    r.invoiceId ||
    null;

  const bankLabel = r.companyBankAccount
    ? `${r.companyBankAccount.bankName || r.companyBankAccount.label} ..${r.companyBankAccount.accountLast4 || ''}`
    : r.paymentMode === 'CASH'
    ? 'Cash Counter'
    : '—';

  const mappedAttachments = (r.attachments || []).map((a) =>
    normalizeAttachment(a, `${API_ENDPOINTS.RECEIPTS}/${r.id}/attachments/${a.id}/url`)
  );

  return {
    ...r,
    date: r.receiptDate || r.date,
    mode: normalizeMode(r.paymentMode),
    receivingBank: bankLabel,
    amountPaise: toPaise(r.receivedAmount ?? r.amount),
    allocatedPaise: toPaise(r.allocatedAmount),
    unallocatedPaise: toPaise(r.unallocatedAmount),
    invoiceId: firstInvoiceId,
    reconciled: r.reconciliationStatus === 'RECONCILED' || Boolean(r.reconciled),
    rawStatus,
    status: normalizeDocStatus(rawStatus),
    attachments: mappedAttachments,
    screenshots: mappedAttachments,
  };
}

export function normalizePayment(p) {
  if (!p) return null;
  const rawStatus = p.status || 'DRAFT';
  const payeeType = p.payeeType || 'VENDOR';
  const bankLabel = p.companyBankAccount
    ? `${p.companyBankAccount.bankName || p.companyBankAccount.label} ..${p.companyBankAccount.accountLast4 || ''}`
    : p.paymentMode === 'CASH'
    ? 'Cash Counter'
    : '—';
  return {
    ...p,
    date: p.paymentDate || p.date,
    voucherNumber: p.paymentNumber || p.voucherNumber,
    paymentType: payeeType === 'CUSTOMER' ? 'Customer Refund' : 'Vendor Payment',
    partyType: payeeType === 'CUSTOMER' ? 'customer' : 'vendor',
    mode: normalizeMode(p.paymentMode),
    payingBank: bankLabel,
    amountPaise: toPaise(p.amount),
    allocatedPaise: toPaise(p.allocatedAmount),
    unallocatedPaise: toPaise(p.unallocatedAmount),
    reconciled: p.reconciliationStatus === 'RECONCILED' || Boolean(p.reconciled),
    rawStatus,
    status: normalizeDocStatus(rawStatus),
    attachments: (p.attachments || []).map((a) =>
      normalizeAttachment(a, `${API_ENDPOINTS.PAYMENTS}/${p.id}/attachments/${a.id}/url`)
    ),
  };
}

export function normalizeExpense(e) {
  if (!e) return null;
  const rawStatus = e.status || 'DRAFT';
  return {
    ...e,
    date: e.expenseDate || e.date,
    voucherNumber: e.expenseNumber || e.voucherNumber,
    category: e.category?.name || e.categoryName || 'Expense',
    mode: normalizeMode(e.paymentMode),
    baseAmountPaise: toPaise(e.amount),
    cgstPaise: toPaise(e.cgstAmount),
    sgstPaise: toPaise(e.sgstAmount),
    igstPaise: toPaise(e.igstAmount),
    amountPaise: toPaise(e.totalAmount ?? e.amount),
    reconciled: e.reconciliationStatus === 'RECONCILED' || Boolean(e.reconciled),
    rawStatus,
    status: normalizeDocStatus(rawStatus),
    attachments: (e.attachments || []).map((a) =>
      normalizeAttachment(a, `${API_ENDPOINTS.EXPENSES}/${e.id}/attachments/${a.id}/url`)
    ),
  };
}

const NOTE_TYPE_LABELS = {
  SALES_CREDIT: 'Credit Note',
  SALES_DEBIT: 'Debit Note',
  PURCHASE_CREDIT: 'Credit Note (Purchase)',
  PURCHASE_DEBIT: 'Debit Note (Purchase)',
};

export function normalizeNote(n) {
  if (!n) return null;
  const rawStatus = n.status || 'DRAFT';
  return {
    ...n,
    kind: 'NOTE',
    date: n.noteDate || n.date,
    noteTypeLabel: NOTE_TYPE_LABELS[n.noteType] || n.noteType,
    partyType: n.noteType?.startsWith('PURCHASE') ? 'vendor' : 'customer',
    taxablePaise: toPaise(n.taxableAmount),
    amountPaise: toPaise(n.totalAmount),
    allocatedPaise: toPaise(n.allocatedAmount),
    unallocatedPaise: toPaise(n.unallocatedAmount),
    rawStatus,
    status: normalizeDocStatus(rawStatus),
  };
}

export function normalizeSalesReturn(sr) {
  if (!sr) return null;
  const rawStatus = sr.status || 'DRAFT';
  return {
    ...sr,
    kind: 'SALES_RETURN',
    noteNumber: sr.returnNumber,
    noteType: 'Sales Return',
    noteTypeLabel: 'Sales Return',
    partyType: 'customer',
    partyId: sr.customerId,
    date: sr.returnDate || sr.date,
    amountPaise: toPaise(sr.totalAmount),
    allocatedPaise: toPaise(sr.allocatedAmount),
    unallocatedPaise: toPaise(sr.unallocatedAmount),
    rawStatus,
    status: normalizeDocStatus(rawStatus),
  };
}

function idempHeaders(idempotencyKey) {
  return idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;
}

// =========================================================================
// SALES INVOICES
// =========================================================================

export async function calculateSalesInvoice(payload) {
  return apiRequest(API_ENDPOINTS.SALES_INVOICES.CALCULATE, { method: 'POST', body: payload });
}

export async function fetchSalesInvoices(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.SALES_INVOICES.ROOT}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (data || []).map(normalizeInvoice),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchSalesInvoiceById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}`, { method: 'GET' });
  return normalizeInvoice(data);
}

export async function createSalesInvoice(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.SALES_INVOICES.ROOT, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
  return normalizeInvoice(data);
}

export async function updateSalesInvoice(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}`, {
    method: 'PATCH',
    body: payload,
  });
  return normalizeInvoice(data);
}

export async function submitSalesInvoice(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/submit`, {
    method: 'POST',
    body: payload,
  });
  return normalizeInvoice(data);
}

export async function approveSalesInvoice(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/approve`, {
    method: 'POST',
    body: payload,
  });
  return normalizeInvoice(data);
}

export async function rejectSalesInvoice(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/reject`, {
    method: 'POST',
    body: payload,
  });
  return normalizeInvoice(data);
}

export async function returnSalesInvoice(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/return`, {
    method: 'POST',
    body: payload,
  });
  return normalizeInvoice(data);
}

export async function cancelSalesInvoice(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/cancel`, {
    method: 'POST',
    body: payload,
  });
  return normalizeInvoice(data);
}

export async function cloneSalesInvoice(id, idempotencyKey) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/clone`, {
    method: 'POST',
    headers: idempHeaders(idempotencyKey),
  });
  return normalizeInvoice(data);
}

export async function downloadSalesInvoicePdf(id, pageSize = 'A4', fallbackFilename = 'invoice.pdf') {
  return apiDownload(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/pdf${buildQueryString({ pageSize })}`, fallbackFilename);
}

export async function createInvoiceShareLink(id, payload = {}) {
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/share`, {
    method: 'POST',
    body: payload,
  });
}

export async function revokeInvoiceShareLink(id, linkId) {
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/share/${linkId}`, {
    method: 'DELETE',
  });
}

export async function listInvoicePayments(id) {
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/payments`, { method: 'GET' });
}

export async function recordInvoicePayment(id, payload, idempotencyKey) {
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${id}/payments`, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
}

export async function uploadInvoiceAttachment(invoiceId, file, kind = 'invoice_support') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('kind', kind);
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${invoiceId}/attachments`, { method: 'POST', body: fd });
}

export async function deleteInvoiceAttachment(invoiceId, attId) {
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${invoiceId}/attachments/${attId}`, { method: 'DELETE' });
}

export async function getInvoiceAttachmentUrl(invoiceId, attId) {
  return apiRequest(`${API_ENDPOINTS.SALES_INVOICES.ROOT}/${invoiceId}/attachments/${attId}/url`, { method: 'GET' });
}

// =========================================================================
// CUSTOMER RECEIPTS
// =========================================================================

export async function fetchReceipts(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.RECEIPTS}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (data || []).map(normalizeReceipt),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchReceiptById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}`, { method: 'GET' });
  return normalizeReceipt(data);
}

export async function createReceipt(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.RECEIPTS, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
  return normalizeReceipt(data);
}

export async function updateReceipt(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}`, { method: 'PATCH', body: payload });
  return normalizeReceipt(data);
}

export async function submitReceipt(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}/submit`, { method: 'POST', body: payload });
  return normalizeReceipt(data);
}

export async function approveReceipt(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}/approve`, { method: 'POST', body: payload });
  return normalizeReceipt(data);
}

export async function rejectReceipt(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}/reject`, { method: 'POST', body: payload });
  return normalizeReceipt(data);
}

export async function cancelReceipt(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}/cancel`, { method: 'POST', body: payload });
  return normalizeReceipt(data);
}

export async function allocateReceipt(id, allocations) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}/allocate`, {
    method: 'POST',
    body: { allocations },
  });
  return normalizeReceipt(data);
}

export async function deallocateReceipt(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.RECEIPTS}/${id}/deallocate`, { method: 'POST', body: payload });
  return normalizeReceipt(data);
}

export async function uploadReceiptAttachment(receiptId, file, kind = 'payment_proof') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('kind', kind);
  return apiRequest(`${API_ENDPOINTS.RECEIPTS}/${receiptId}/attachments`, { method: 'POST', body: fd });
}

export async function deleteReceiptAttachment(receiptId, attId) {
  return apiRequest(`${API_ENDPOINTS.RECEIPTS}/${receiptId}/attachments/${attId}`, { method: 'DELETE' });
}

export async function getReceiptAttachmentUrl(receiptId, attId) {
  return apiRequest(`${API_ENDPOINTS.RECEIPTS}/${receiptId}/attachments/${attId}/url`, { method: 'GET' });
}

export async function downloadReceiptPdf(id, fallbackFilename = 'receipt.pdf') {
  return apiDownload(`${API_ENDPOINTS.RECEIPTS}/${id}/pdf`, fallbackFilename);
}

// =========================================================================
// VENDOR PAYMENTS & CUSTOMER REFUNDS
// =========================================================================

export async function fetchPayments(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.PAYMENTS}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (data || []).map(normalizePayment),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchPaymentById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}`, { method: 'GET' });
  return normalizePayment(data);
}

export async function createPayment(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.PAYMENTS, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
  return normalizePayment(data);
}

export async function updatePayment(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}`, { method: 'PATCH', body: payload });
  return normalizePayment(data);
}

export async function submitPayment(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}/submit`, { method: 'POST', body: payload });
  return normalizePayment(data);
}

export async function approvePayment(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}/approve`, { method: 'POST', body: payload });
  return normalizePayment(data);
}

export async function rejectPayment(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}/reject`, { method: 'POST', body: payload });
  return normalizePayment(data);
}

export async function cancelPayment(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}/cancel`, { method: 'POST', body: payload });
  return normalizePayment(data);
}

export async function allocatePayment(id, allocations) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}/allocate`, {
    method: 'POST',
    body: { allocations },
  });
  return normalizePayment(data);
}

export async function deallocatePayment(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PAYMENTS}/${id}/deallocate`, { method: 'POST', body: payload });
  return normalizePayment(data);
}

export async function uploadPaymentAttachment(paymentId, file, kind = 'payment_proof') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('kind', kind);
  return apiRequest(`${API_ENDPOINTS.PAYMENTS}/${paymentId}/attachments`, { method: 'POST', body: fd });
}

export async function deletePaymentAttachment(paymentId, attId) {
  return apiRequest(`${API_ENDPOINTS.PAYMENTS}/${paymentId}/attachments/${attId}`, { method: 'DELETE' });
}

export async function getPaymentAttachmentUrl(paymentId, attId) {
  return apiRequest(`${API_ENDPOINTS.PAYMENTS}/${paymentId}/attachments/${attId}/url`, { method: 'GET' });
}

export async function downloadPaymentPdf(id, fallbackFilename = 'payment.pdf') {
  return apiDownload(`${API_ENDPOINTS.PAYMENTS}/${id}/pdf`, fallbackFilename);
}

export async function listPurchasePayments(purchaseId) {
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/payments`, { method: 'GET' });
}

export async function recordPurchasePayment(purchaseId, payload, idempotencyKey) {
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/payments`, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
}

export async function fetchPurchaseWeightDifference(purchaseId) {
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/weight-difference`, { method: 'GET' });
}

// =========================================================================
// EXPENSES & CATEGORIES
// =========================================================================

export async function fetchExpenseCategories(params = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.EXPENSE_CATEGORIES}${buildQueryString(params)}`, { method: 'GET' });
  return Array.isArray(data) ? data : [];
}

export async function createExpenseCategory(payload) {
  return apiRequest(API_ENDPOINTS.EXPENSE_CATEGORIES, { method: 'POST', body: payload });
}

export async function updateExpenseCategory(id, payload) {
  return apiRequest(`${API_ENDPOINTS.EXPENSE_CATEGORIES}/${id}`, { method: 'PATCH', body: payload });
}

export async function fetchExpenses(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.EXPENSES}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (data || []).map(normalizeExpense),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchExpenseById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.EXPENSES}/${id}`, { method: 'GET' });
  return normalizeExpense(data);
}

export async function createExpense(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.EXPENSES, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
  return normalizeExpense(data);
}

export async function submitExpense(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.EXPENSES}/${id}/submit`, { method: 'POST', body: payload });
  return normalizeExpense(data);
}

export async function approveExpense(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.EXPENSES}/${id}/approve`, { method: 'POST', body: payload });
  return normalizeExpense(data);
}

export async function rejectExpense(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.EXPENSES}/${id}/reject`, { method: 'POST', body: payload });
  return normalizeExpense(data);
}

export async function cancelExpense(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.EXPENSES}/${id}/cancel`, { method: 'POST', body: payload });
  return normalizeExpense(data);
}

export async function uploadExpenseAttachment(expenseId, file, kind = 'expense_bill') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('kind', kind);
  return apiRequest(`${API_ENDPOINTS.EXPENSES}/${expenseId}/attachments`, { method: 'POST', body: fd });
}

export async function deleteExpenseAttachment(expenseId, attId) {
  return apiRequest(`${API_ENDPOINTS.EXPENSES}/${expenseId}/attachments/${attId}`, { method: 'DELETE' });
}

export async function getExpenseAttachmentUrl(expenseId, attId) {
  return apiRequest(`${API_ENDPOINTS.EXPENSES}/${expenseId}/attachments/${attId}/url`, { method: 'GET' });
}

// =========================================================================
// CREDIT / DEBIT NOTES & SALES RETURNS
// =========================================================================

export async function fetchNotes(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.NOTES}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (data || []).map(normalizeNote),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchNoteById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.NOTES}/${id}`, { method: 'GET' });
  return normalizeNote(data);
}

export async function createNote(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.NOTES, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
  return normalizeNote(data);
}

export async function submitNote(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.NOTES}/${id}/submit`, { method: 'POST', body: payload });
  return normalizeNote(data);
}

export async function approveNote(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.NOTES}/${id}/approve`, { method: 'POST', body: payload });
  return normalizeNote(data);
}

export async function rejectNote(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.NOTES}/${id}/reject`, { method: 'POST', body: payload });
  return normalizeNote(data);
}

export async function allocateNote(id, allocations) {
  const data = await apiRequest(`${API_ENDPOINTS.NOTES}/${id}/allocate`, {
    method: 'POST',
    body: { allocations },
  });
  return normalizeNote(data);
}

export async function cancelNote(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.NOTES}/${id}/cancel`, { method: 'POST', body: payload });
  return normalizeNote(data);
}

export async function fetchSalesReturns(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.SALES_RETURNS}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (data || []).map(normalizeSalesReturn),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchReturnableInvoiceDetails(invoiceId) {
  return apiRequest(`${API_ENDPOINTS.SALES_RETURNS}/returnable/${invoiceId}`, { method: 'GET' });
}

export async function fetchSalesReturnById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_RETURNS}/${id}`, { method: 'GET' });
  return normalizeSalesReturn(data);
}

export async function createSalesReturn(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.SALES_RETURNS, {
    method: 'POST',
    body: payload,
    headers: idempHeaders(idempotencyKey),
  });
  return normalizeSalesReturn(data);
}

export async function submitSalesReturn(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_RETURNS}/${id}/submit`, { method: 'POST', body: payload });
  return normalizeSalesReturn(data);
}

export async function approveSalesReturn(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_RETURNS}/${id}/approve`, { method: 'POST', body: payload });
  return normalizeSalesReturn(data);
}

export async function rejectSalesReturn(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_RETURNS}/${id}/reject`, { method: 'POST', body: payload });
  return normalizeSalesReturn(data);
}

export async function cancelSalesReturn(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.SALES_RETURNS}/${id}/cancel`, { method: 'POST', body: payload });
  return normalizeSalesReturn(data);
}

// =========================================================================
// FINANCE SETTINGS, PARTY OUTSTANDING & REPORTS
// =========================================================================

export async function fetchPaymentModeRules() {
  return apiRequest(API_ENDPOINTS.FINANCE.PAYMENT_MODE_RULES, { method: 'GET' });
}

export async function updatePaymentModeRules(rules) {
  return apiRequest(API_ENDPOINTS.FINANCE.PAYMENT_MODE_RULES, {
    method: 'PATCH',
    body: { rules },
  });
}

export async function fetchFinanceCompanyProfile() {
  return apiRequest(API_ENDPOINTS.FINANCE.COMPANY_PROFILE, { method: 'GET' });
}

export async function updateFinanceCompanyProfile(payload) {
  return apiRequest(API_ENDPOINTS.FINANCE.COMPANY_PROFILE, { method: 'PATCH', body: payload });
}

export async function runOverdueCheck(asOfDate) {
  return apiRequest(API_ENDPOINTS.FINANCE.OVERDUE_CHECK, {
    method: 'POST',
    body: asOfDate ? { asOfDate } : {},
  });
}

export async function fetchCustomerOutstanding(customerId, params = {}) {
  return apiRequest(`${API_ENDPOINTS.CUSTOMERS_FINANCE.OUTSTANDING(customerId)}${buildQueryString(params)}`, {
    method: 'GET',
  });
}

export async function fetchCustomerPaymentHistory(customerId, params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.CUSTOMERS_FINANCE.PAYMENT_HISTORY(customerId)}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return { items: data || [], meta: meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function fetchVendorOutstanding(vendorId, params = {}) {
  return apiRequest(`${API_ENDPOINTS.VENDORS_FINANCE.OUTSTANDING(vendorId)}${buildQueryString(params)}`, {
    method: 'GET',
  });
}

export async function fetchVendorPaymentHistory(vendorId, params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.VENDORS_FINANCE.PAYMENT_HISTORY(vendorId)}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return { items: data || [], meta: meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function fetchCustomerOutstandingReport(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.REPORTS.CUSTOMER_OUTSTANDING}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return { report: data, meta };
}

export async function fetchVendorOutstandingReport(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.REPORTS.VENDOR_OUTSTANDING}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return { report: data, meta };
}

export async function fetchExpensesByCategoryReport(params = {}) {
  return apiRequest(`${API_ENDPOINTS.REPORTS.EXPENSES_BY_CATEGORY}${buildQueryString(params)}`, { method: 'GET' });
}
