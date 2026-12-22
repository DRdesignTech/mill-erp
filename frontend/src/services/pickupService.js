import { apiRequest, buildQueryString } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

const PICKUP_STATUS_DISPLAY = {
  PENDING: 'Pending',
  PICKED_UP: 'Picked Up',
  IN_TRANSIT: 'In Transit',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function toDisplayPickupStatus(status) {
  return PICKUP_STATUS_DISPLAY[status] || status || 'Pending';
}

export function normalizePickup(p) {
  if (!p) return null;
  const lines = Array.isArray(p.lines)
    ? p.lines.map((l) => ({
        ...l,
        productName: l.product?.name || l.productName || '',
        orderedQuantity: Number(l.orderedQuantity ?? 0),
        orderedWeightKg: Number(l.orderedWeightKg ?? 0),
        actualQuantity: l.actualQuantity !== null && l.actualQuantity !== undefined ? Number(l.actualQuantity) : null,
        actualWeightKg: l.actualWeightKg !== null && l.actualWeightKg !== undefined ? Number(l.actualWeightKg) : null,
        varianceKg: l.varianceKg !== null && l.varianceKg !== undefined ? Number(l.varianceKg) : null,
      }))
    : [];

  const productNames = lines.map((l) => l.productName).filter(Boolean);
  const rawStatus = p.rawStatus || p.status || 'PENDING';
  const orderedWeightKg = Number(p.orderedWeightKg ?? 0);
  const actualWeightKg = p.actualWeightKg !== null && p.actualWeightKg !== undefined ? Number(p.actualWeightKg) : null;
  const varianceKg = p.varianceKg !== null && p.varianceKg !== undefined
    ? Number(p.varianceKg)
    : (rawStatus === 'DELIVERED' && actualWeightKg !== null ? actualWeightKg - orderedWeightKg : 0);

  return {
    ...p,
    rawStatus,
    status: toDisplayPickupStatus(rawStatus),
    purchaseVoucher: p.purchase?.voucherNumber || p.purchaseVoucher || '',
    vendorName: p.vendor?.name || p.vendorName || '',
    warehouseName: p.warehouse?.name || p.warehouseName || '',
    pickupPerson: p.pickupPersonName || p.pickupPerson || '',
    pickupMobile: p.pickupPersonMobile || p.pickupMobile || '',
    productName: productNames.length > 1 ? `${productNames[0]} (+${productNames.length - 1})` : (productNames[0] || ''),
    orderedWeightKg,
    actualWeightKg: actualWeightKg ?? 0,
    varianceKg,
    diffKg: varianceKg,
    variancePercent: p.variancePercent !== null && p.variancePercent !== undefined ? Number(p.variancePercent) : null,
    lines,
  };
}

export async function fetchPickups(params = {}) {
  const { data, meta } = await apiRequest(
    `${API_ENDPOINTS.PICKUPS.ROOT}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  return {
    items: (Array.isArray(data) ? data : data?.items || []).map(normalizePickup),
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchPickupById(id) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}`, { method: 'GET' });
  return normalizePickup(data);
}

export async function createPickup(payload, idempotencyKey) {
  const data = await apiRequest(API_ENDPOINTS.PICKUPS.ROOT, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
  return normalizePickup(data);
}

export async function updatePickup(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}`, {
    method: 'PATCH',
    body: payload,
  });
  return normalizePickup(data);
}

export async function markPickedUp(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}/mark-picked-up`, {
    method: 'POST',
    body: payload,
  });
  return normalizePickup(data);
}

export async function markInTransit(id, payload = {}) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}/mark-in-transit`, {
    method: 'POST',
    body: payload,
  });
  return normalizePickup(data);
}

export async function changePickupStatus(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}/status`, {
    method: 'POST',
    body: payload,
  });
  return normalizePickup(data);
}

export async function deliverPickup(id, payload, idempotencyKey) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}/deliver`, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
  return normalizePickup(data);
}

export async function cancelPickup(id, payload) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}/cancel`, {
    method: 'POST',
    body: payload,
  });
  return normalizePickup(data);
}

export async function correctDeliveredReceipt(id, payload, idempotencyKey) {
  const data = await apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${id}/correct-receipt`, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
  return normalizePickup(data);
}

export async function uploadPickupAttachment(pickupId, file, kind = 'weighbridge_slip') {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('kind', kind);
  return apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${pickupId}/attachments`, {
    method: 'POST',
    body: formData,
  });
}

export async function deletePickupAttachment(pickupId, attachmentId) {
  return apiRequest(`${API_ENDPOINTS.PICKUPS.ROOT}/${pickupId}/attachments/${attachmentId}`, {
    method: 'DELETE',
  });
}

export async function fetchPickupsSummary(params = {}) {
  return apiRequest(`${API_ENDPOINTS.PICKUPS.SUMMARY}${buildQueryString(params)}`, {
    method: 'GET',
  });
}

export async function fetchPickupHistory(dimension = 'person', params = {}) {
  const endpointMap = {
    person: API_ENDPOINTS.PICKUPS.HISTORY_BY_PERSON,
    vehicle: API_ENDPOINTS.PICKUPS.HISTORY_BY_VEHICLE,
    vendor: API_ENDPOINTS.PICKUPS.HISTORY_BY_VENDOR,
    product: API_ENDPOINTS.PICKUPS.HISTORY_BY_PRODUCT,
  };
  const endpoint = endpointMap[dimension] || API_ENDPOINTS.PICKUPS.HISTORY_BY_PERSON;
  const { data, meta } = await apiRequest(`${endpoint}${buildQueryString(params)}`, {
    method: 'GET',
    returnMeta: true,
  });
  return {
    items: Array.isArray(data) ? data : data?.items || [],
    meta: meta || { page: 1, pageSize: 25, total: 0 },
  };
}

export async function fetchPurchaseReceiptSummary(purchaseId) {
  return apiRequest(`${API_ENDPOINTS.PURCHASES.ROOT}/${purchaseId}/receipt-summary`, {
    method: 'GET',
  });
}
