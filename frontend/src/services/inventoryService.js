import { apiRequest, buildQueryString } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

export async function fetchStockOverview(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.STOCK.ROOT}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function fetchStockByWarehouse(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.STOCK.BY_WAREHOUSE}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function fetchProductStockDetail(productId) {
  return apiRequest(`${API_ENDPOINTS.STOCK.ROOT}/${productId}`, { method: 'GET' });
}

export async function fetchStockLedger(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.STOCK.LEDGER}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function fetchMovementSummary(params = {}) {
  return apiRequest(
    `${API_ENDPOINTS.STOCK.MOVEMENTS_SUMMARY}${buildQueryString(params)}`,
    { method: 'GET' }
  );
}

export async function verifyStockBalances() {
  return apiRequest(API_ENDPOINTS.STOCK.VERIFY, { method: 'GET' });
}

export async function createDispatch(payload, idempotencyKey) {
  return apiRequest(API_ENDPOINTS.STOCK.DISPATCHES, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function createTransfer(payload, idempotencyKey) {
  return apiRequest(API_ENDPOINTS.STOCK.TRANSFERS, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function createOpeningStock(payload, idempotencyKey) {
  return apiRequest(API_ENDPOINTS.STOCK.OPENING_STOCK, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function createAdjustment(payload, idempotencyKey) {
  return apiRequest(API_ENDPOINTS.STOCK.ADJUSTMENTS, {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function submitAdjustment(id, payload = {}) {
  return apiRequest(`${API_ENDPOINTS.STOCK.ADJUSTMENTS}/${id}/submit`, {
    method: 'POST',
    body: payload,
  });
}

export async function approveAdjustment(id, payload = {}) {
  return apiRequest(`${API_ENDPOINTS.STOCK.ADJUSTMENTS}/${id}/approve`, {
    method: 'POST',
    body: payload,
  });
}

export async function rejectAdjustment(id, payload) {
  return apiRequest(`${API_ENDPOINTS.STOCK.ADJUSTMENTS}/${id}/reject`, {
    method: 'POST',
    body: payload,
  });
}

export async function returnAdjustment(id, payload) {
  return apiRequest(`${API_ENDPOINTS.STOCK.ADJUSTMENTS}/${id}/return`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchStockDocuments(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.STOCK.DOCUMENTS}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function fetchStockDocumentById(id) {
  return apiRequest(`${API_ENDPOINTS.STOCK.DOCUMENTS}/${id}`, { method: 'GET' });
}

export async function reverseStockDocument(id, payload) {
  return apiRequest(`${API_ENDPOINTS.STOCK.DOCUMENTS}/${id}/reverse`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchThresholds(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.STOCK.THRESHOLDS}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function upsertThreshold(payload) {
  return apiRequest(API_ENDPOINTS.STOCK.THRESHOLDS, {
    method: 'PUT',
    body: payload,
  });
}

export async function fetchAlerts(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.STOCK.ALERTS}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function runAlertsCheck() {
  return apiRequest(API_ENDPOINTS.STOCK.ALERTS_CHECK, { method: 'POST' });
}

export async function acknowledgeAlert(id) {
  return apiRequest(`${API_ENDPOINTS.STOCK.ALERTS}/${id}/acknowledge`, { method: 'POST' });
}

export async function fetchInventorySettings() {
  return apiRequest(API_ENDPOINTS.STOCK.SETTINGS, { method: 'GET' });
}

export async function updateInventorySettings(payload) {
  return apiRequest(API_ENDPOINTS.STOCK.SETTINGS, {
    method: 'PUT',
    body: payload,
  });
}

export async function listProductionBatches(params = {}) {
  const res = await apiRequest(
    `${API_ENDPOINTS.PRODUCTION.BATCHES}${buildQueryString(params)}`,
    { method: 'GET', returnMeta: true }
  );
  const list = res?.items || res?.data || [];
  return { items: Array.isArray(list) ? list : [], meta: res?.meta || { page: 1, pageSize: 25, total: 0 } };
}

export async function createProductionBatch(payload, idempotencyKey) {
  return apiRequest(API_ENDPOINTS.PRODUCTION.BATCHES, {
    method: 'POST',
    body: payload,
    headers: {
      'Idempotency-Key':
        idempotencyKey || `mbt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    },
  });
}

export const inventoryService = {
  listProductionBatches,
  createProductionBatch,
  saveProductionBatch: createProductionBatch,
};
