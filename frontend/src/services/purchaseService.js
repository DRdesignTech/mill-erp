import { apiRequest, buildQueryString, generateId } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';
import { toPaise } from '@/utils/formatters';

export const BACKEND_UNIT_MAP = {
  KG: 'KG',
  kg: 'KG',
  Quintal: 'QUINTAL',
  QUINTAL: 'QUINTAL',
  quintal: 'QUINTAL',
  Ton: 'TON',
  TON: 'TON',
  ton: 'TON',
  Bags: 'BAG',
  Bag: 'BAG',
  BAG: 'BAG',
  bag: 'BAG',
};

export const DISPLAY_UNIT_MAP = {
  KG: 'KG',
  QUINTAL: 'Quintal',
  TON: 'Ton',
  BAG: 'Bags',
};

const PURCHASE_STATUS_DISPLAY = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending Approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  RETURNED: 'Returned',
  CANCELLED: 'Cancelled',
};

const PAYMENT_STATUS_DISPLAY = {
  UNPAID: 'Unpaid',
  PARTIAL: 'Partially Paid',
  PAID: 'Paid',
};

const SOURCE_DISPLAY = {
  MANUAL: 'Manual',
  EXCEL_IMPORT: 'Excel',
};

export function toBackendUnit(unit) {
  return BACKEND_UNIT_MAP[String(unit || '').trim()] || 'QUINTAL';
}

export function toDisplayUnit(unit) {
  return DISPLAY_UNIT_MAP[String(unit || '').toUpperCase()] || unit || 'Quintal';
}

export function toDisplayPurchaseStatus(status) {
  if (!status) return 'Draft';
  return PURCHASE_STATUS_DISPLAY[status] || status;
}

export function toDisplayPaymentStatus(status) {
  if (!status) return 'Unpaid';
  return PAYMENT_STATUS_DISPLAY[status] || status;
}

export function toDisplaySource(source) {
  if (!source) return 'Manual';
  return SOURCE_DISPLAY[source] || source;
}

function rupeeString(value) {
  if (value === null || value === undefined || value === '') return '0.00';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function paiseToRupeeString(paise) {
  return ((Number(paise) || 0) / 100).toFixed(2);
}

export function normalizePurchaseLine(line) {
  if (!line) return line;
  const unit = toDisplayUnit(line.unit);
  return {
    ...line,
    unit,
    rawUnit: line.unit,
    qty: Number(line.quantity ?? line.qty ?? 0),
    quantity: Number(line.quantity ?? line.qty ?? 0),
    returnedQuantity: Number(line.returnedQuantity ?? 0),
    effectiveQuantity: line.effectiveQuantity !== undefined ? Number(line.effectiveQuantity) : Number(line.quantity ?? line.qty ?? 0),
    bagWeightKg: line.bagWeightKg !== null && line.bagWeightKg !== undefined ? Number(line.bagWeightKg) : null,
    weightKg: Number(line.weightKg ?? 0),
    returnedWeightKg: Number(line.returnedWeightKg ?? 0),
    effectiveWeightKg: line.effectiveWeightKg !== undefined ? Number(line.effectiveWeightKg) : Number(line.weightKg ?? 0),
    rate: rupeeString(line.rate),
    ratePaise: toPaise(line.rate),
    amount: rupeeString(line.amount),
    amountPaise: toPaise(line.amount),
    returnedAmount: rupeeString(line.returnedAmount || 0),
    returnedAmountPaise: toPaise(line.returnedAmount || 0),
    effectiveAmount: line.effectiveAmount !== undefined ? rupeeString(line.effectiveAmount) : rupeeString(line.amount),
    effectiveAmountPaise: line.effectiveAmount !== undefined ? toPaise(line.effectiveAmount) : toPaise(line.amount),
    isFullyReturned: Boolean(line.isFullyReturned),
    returnVouchers: Array.isArray(line.returnVouchers) ? line.returnVouchers : [],
    taxRate: rupeeString(line.taxRate),
    taxAmount: rupeeString(line.taxAmount),
    taxAmountPaise: toPaise(line.taxAmount),
  };
}

export function normalizePurchase(p) {
  if (!p) return null;
  const charges = Array.isArray(p.charges) ? p.charges : [];
  const sumCharge = (type) =>
    charges
      .filter((c) => c.chargeType === type)
      .reduce((acc, c) => acc + toPaise(c.amount) * (c.direction === 'DEDUCT' ? -1 : 1), 0);

  const netPayablePaise = toPaise(p.netPayable ?? p.finalAmountPaise / 100);
  const returnedAmountPaise = toPaise(p.returnedAmount || 0);
  const effectivePayablePaise =
    p.effectivePayable !== undefined && p.effectivePayable !== null
      ? toPaise(p.effectivePayable)
      : Math.max(0, netPayablePaise - returnedAmountPaise);
  const paidAmountPaise = toPaise(p.paidAmount);
  const balancePayablePaise =
    p.balancePayable !== undefined && p.balancePayable !== null
      ? toPaise(p.balancePayable)
      : Math.max(0, effectivePayablePaise - paidAmountPaise);

  return {
    ...p,
    date: p.purchaseDate || p.date,
    purchaseDate: p.purchaseDate || p.date,
    voucherNumber: p.voucherNumber || '(Draft)',
    billNumber: p.billNumber || '',
    billDate: p.billDate || null,
    source: toDisplaySource(p.source),
    rawSource: p.source || 'MANUAL',
    status: toDisplayPurchaseStatus(p.status),
    rawStatus: p.status || 'DRAFT',
    paymentStatus: toDisplayPaymentStatus(p.paymentStatus),
    rawPaymentStatus: p.paymentStatus || 'UNPAID',
    lines: (p.lines || []).map(normalizePurchaseLine),
    charges: charges.map((c) => ({
      ...c,
      amount: rupeeString(c.amount),
      amountPaise: toPaise(c.amount),
    })),
    subtotal: rupeeString(p.subtotal),
    linesTotalPaise: toPaise(p.subtotal),
    chargesAdd: rupeeString(p.chargesAdd),
    chargesAddPaise: toPaise(p.chargesAdd),
    chargesDeduct: rupeeString(p.chargesDeduct),
    chargesDeductPaise: toPaise(p.chargesDeduct),
    taxTotal: rupeeString(p.taxTotal),
    taxTotalPaise: toPaise(p.taxTotal),
    roundOff: rupeeString(p.roundOff),
    roundOffPaise: toPaise(p.roundOff),
    netPayable: rupeeString(p.netPayable),
    finalAmountPaise: netPayablePaise,
    returnedAmount: paiseToRupeeString(returnedAmountPaise),
    returnedAmountPaise,
    effectivePayable: paiseToRupeeString(effectivePayablePaise),
    effectivePayablePaise,
    paidAmount: rupeeString(p.paidAmount),
    paidAmountPaise,
    balancePayable: paiseToRupeeString(balancePayablePaise),
    balancePayablePaise,
    loadingPaise: sumCharge('LOADING'),
    transportPaise: sumCharge('TRANSPORTATION'),
    labourPaise: sumCharge('LABOUR'),
    commissionPaise: sumCharge('COMMISSION'),
    otherExpensesPaise: sumCharge('OTHER'),
    createdByName: p.createdBy?.name || p.createdByName || '',
    approvedByName: p.approvedBy?.name || p.approvedByName || '',
    attachments: p.attachments || [],
    approvalInstance: p.approvalInstance || null,
    approvalHistory: p.approvalHistory || [],
    returns: (p.returns || []).map(normalizePurchaseReturn),
    journalEntry: p.journalEntry || null,
  };
}

export function normalizePurchaseReturn(r) {
  if (!r) return null;
  const vendorId = r.vendorId || r.vendor?.id || r.purchase?.vendorId || null;
  const netAmountPaise = toPaise(r.netAmount ?? (r.amountPaise ? r.amountPaise / 100 : 0));
  return {
    ...r,
    vendorId,
    returnNumber: r.voucherNumber || '(Draft)',
    voucherNumber: r.voucherNumber || '(Draft)',
    date: r.returnDate || r.date,
    returnDate: r.returnDate || r.date,
    status: toDisplayPurchaseStatus(r.status),
    rawStatus: r.status || 'DRAFT',
    subtotal: rupeeString(r.subtotal),
    taxTotal: rupeeString(r.taxTotal),
    netAmount: rupeeString(r.netAmount),
    amountPaise: netAmountPaise,
    lines: (r.lines || []).map((l) => ({
      ...l,
      unit: toDisplayUnit(l.unit),
      rawUnit: l.unit,
      quantity: Number(l.quantity ?? 0),
      weightKg: Number(l.weightKg ?? 0),
      rate: rupeeString(l.rate),
      ratePaise: toPaise(l.rate),
      amount: rupeeString(l.amount),
      amountPaise: toPaise(l.amount),
      taxRate: rupeeString(l.taxRate),
      taxAmount: rupeeString(l.taxAmount),
    })),
  };
}

export function buildChargesFromInput(data) {
  if (Array.isArray(data.charges)) {
    return data.charges
      .filter((c) => Number(c.amount) > 0)
      .map((c) => ({
        chargeType: c.chargeType,
        amount: rupeeString(c.amount),
        direction: c.direction || 'ADD',
        remarks: c.remarks || null,
      }));
  }

  const pairs = [
    ['LOADING', data.loadingPaise],
    ['TRANSPORTATION', data.transportPaise],
    ['LABOUR', data.labourPaise],
    ['COMMISSION', data.commissionPaise],
    ['OTHER', data.otherExpensesPaise],
  ];

  return pairs
    .filter(([, paise]) => Number(paise) > 0)
    .map(([chargeType, paise]) => ({
      chargeType,
      amount: paiseToRupeeString(paise),
      direction: 'ADD',
      remarks: null,
    }));
}

export function buildPurchaseLinesPayload(lines = []) {
  return lines.map((line) => {
    const unit = toBackendUnit(line.unit);
    const rateStr =
      line.rate !== undefined && line.rate !== null && line.rate !== ''
        ? rupeeString(line.rate)
        : paiseToRupeeString(line.ratePaise || 0);
    return {
      productId: line.productId,
      quantity: Number(line.quantity ?? line.qty ?? 0),
      unit,
      bagWeightKg: unit === 'BAG' && line.bagWeightKg ? Number(line.bagWeightKg) : undefined,
      rate: rateStr,
      taxRate: line.taxRate !== undefined && line.taxRate !== null ? Number(line.taxRate) : 0,
      remarks: line.remarks || null,
    };
  });
}

export function buildPurchasePayload(data) {
  const payload = {
    purchaseDate: data.purchaseDate || data.date,
    vendorId: data.vendorId,
    billNumber: data.billNumber ? String(data.billNumber).trim() : null,
    billDate: data.billDate || null,
    remarks: data.remarks || null,
    lines: buildPurchaseLinesPayload(data.lines || []),
    charges: buildChargesFromInput(data),
  };

  if (data.source) {
    payload.source = data.source === 'Excel' || data.source === 'EXCEL_IMPORT' ? 'EXCEL_IMPORT' : 'MANUAL';
  }
  if (data.confirmDuplicate !== undefined) payload.confirmDuplicate = Boolean(data.confirmDuplicate);
  if (data.duplicateReason) payload.duplicateReason = String(data.duplicateReason).trim();
  if (data.version !== undefined) payload.version = Number(data.version);
  if (data.clientTotals) payload.clientTotals = data.clientTotals;

  return payload;
}

export async function calculatePurchaseTotals(data) {
  const payload = {
    lines: buildPurchaseLinesPayload(data.lines || []),
    charges: buildChargesFromInput(data),
  };
  if (data.clientTotals) payload.clientTotals = data.clientTotals;
  return apiRequest(API_ENDPOINTS.PURCHASES.CALCULATE, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchPurchaseSummary(params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PURCHASES.SUMMARY}${qs}`);
}

export async function fetchPurchases(params = {}) {
  const qs = buildQueryString({
    page: params.page || 1,
    pageSize: params.pageSize || 50,
    ...params,
  });
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}${qs}`, { returnMeta: true });
  return {
    items: (res.data || []).map(normalizePurchase),
    meta: res.meta || { page: 1, pageSize: 50, total: (res.data || []).length },
  };
}

export async function fetchPurchaseById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}`);
  return normalizePurchase(data);
}

export async function createPurchase(data, idempotencyKey) {
  const payload = buildPurchasePayload(data);
  const res = await apiRequest(API_ENDPOINTS.PURCHASES.ROOT, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey || generateId('idemp') },
  });
  return normalizePurchase(res);
}

export async function updatePurchase(id, data) {
  const payload = buildPurchasePayload(data);
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}`, {
    method: 'PATCH',
    body: payload,
  });
  return normalizePurchase(res);
}

export async function submitPurchase(id, { comment, confirmDuplicate } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}/submit`, {
    method: 'POST',
    body: {
      ...(comment ? { comment } : {}),
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
    },
  });
  return normalizePurchase(res);
}

export async function approvePurchase(id, { comment, expectedLevelNo } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}/approve`, {
    method: 'POST',
    body: {
      ...(comment ? { comment } : {}),
      ...(expectedLevelNo ? { expectedLevelNo: Number(expectedLevelNo) } : {}),
    },
  });
  return normalizePurchase(res);
}

export async function rejectPurchase(id, { comment, expectedLevelNo } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}/reject`, {
    method: 'POST',
    body: {
      comment,
      ...(expectedLevelNo ? { expectedLevelNo: Number(expectedLevelNo) } : {}),
    },
  });
  return normalizePurchase(res);
}

export async function returnPurchaseForChanges(id, { comment, expectedLevelNo } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}/return`, {
    method: 'POST',
    body: {
      comment,
      ...(expectedLevelNo ? { expectedLevelNo: Number(expectedLevelNo) } : {}),
    },
  });
  return normalizePurchase(res);
}

export async function cancelPurchase(id, { reason, reversalDate } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}/cancel`, {
    method: 'POST',
    body: {
      reason,
      ...(reversalDate ? { reversalDate } : {}),
    },
  });
  return normalizePurchase(res);
}

export async function clonePurchase(id, idempotencyKey) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${id}/clone`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey || generateId('idemp') },
  });
  return normalizePurchase(res);
}

export async function uploadPurchaseAttachment(purchaseId, file) {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/attachments`, {
    method: 'POST',
    body: formData,
  });
}

export async function deletePurchaseAttachment(purchaseId, attachmentId) {
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/attachments/${attachmentId}`, {
    method: 'DELETE',
  });
}

export async function getPurchaseAttachmentDownloadUrl(purchaseId, attachmentId) {
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/attachments/${attachmentId}/download`);
}

export async function fetchPurchaseReturns(params = {}) {
  const qs = buildQueryString({
    page: params.page || 1,
    pageSize: params.pageSize || 50,
    ...params,
  });
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}${qs}`, { returnMeta: true });
  return {
    items: (res.data || []).map(normalizePurchaseReturn),
    meta: res.meta || { page: 1, pageSize: 50, total: (res.data || []).length },
  };
}

export async function fetchPurchaseReturnById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}`);
  return normalizePurchaseReturn(data);
}

export async function createPurchaseReturn(data, idempotencyKey) {
  const res = await apiRequest(API_ENDPOINTS.PURCHASE_RETURNS, {
    method: 'POST',
    body: data,
    headers: { 'Idempotency-Key': idempotencyKey || generateId('idemp') },
  });
  return normalizePurchaseReturn(res);
}

export async function updatePurchaseReturn(id, data) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}`, {
    method: 'PATCH',
    body: data,
  });
  return normalizePurchaseReturn(res);
}

export async function submitPurchaseReturn(id, { comment } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}/submit`, {
    method: 'POST',
    body: comment ? { comment } : {},
  });
  return normalizePurchaseReturn(res);
}

export async function approvePurchaseReturn(id, { comment, expectedLevelNo } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}/approve`, {
    method: 'POST',
    body: {
      ...(comment ? { comment } : {}),
      ...(expectedLevelNo ? { expectedLevelNo: Number(expectedLevelNo) } : {}),
    },
  });
  return normalizePurchaseReturn(res);
}

export async function rejectPurchaseReturn(id, { comment, expectedLevelNo } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}/reject`, {
    method: 'POST',
    body: {
      comment,
      ...(expectedLevelNo ? { expectedLevelNo: Number(expectedLevelNo) } : {}),
    },
  });
  return normalizePurchaseReturn(res);
}

export async function returnPurchaseReturnForChanges(id, { comment, expectedLevelNo } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}/return`, {
    method: 'POST',
    body: {
      comment,
      ...(expectedLevelNo ? { expectedLevelNo: Number(expectedLevelNo) } : {}),
    },
  });
  return normalizePurchaseReturn(res);
}

export async function cancelPurchaseReturn(id, { reason, reversalDate } = {}) {
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/${id}/cancel`, {
    method: 'POST',
    body: {
      reason,
      ...(reversalDate ? { reversalDate } : {}),
    },
  });
  return normalizePurchaseReturn(res);
}

export async function fetchReturnablePurchaseDetails(purchaseId, excludeReturnId = null) {
  const qs = excludeReturnId ? buildQueryString({ excludeReturnId }) : '';
  return apiRequest(`${API_ENDPOINTS.PURCHASE_RETURNS}/returnable/${purchaseId}${qs}`);
}

export async function fetchVendorPurchaseHistory(vendorId, params = {}) {
  const qs = buildQueryString(params);
  const res = await apiRequest(`${API_ENDPOINTS.VENDORS_HISTORY(vendorId)}${qs}`);
  return {
    ...res,
    items: (res?.items || []).map(normalizePurchase),
  };
}

export async function fetchProductPurchaseHistory(productId, params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PRODUCTS_HISTORY(productId)}${qs}`);
}
