import { apiDownload, apiRequest, buildQueryString, generateId, triggerBlobDownload } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

const FILE_STATUS_DISPLAY = {
  UPLOADED: 'Uploaded',
  QUEUED: 'Queued',
  PROCESSING: 'Processing',
  NEEDS_MAPPING: 'Needs Mapping',
  READY_FOR_REVIEW: 'Ready for Review',
  PARTIALLY_APPROVED: 'Partially Approved',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};

const GROUP_STATUS_DISPLAY = {
  DRAFT_STAGED: 'Draft Staged',
  VALID: 'Valid',
  WARNING: 'Warning',
  ERROR: 'Error',
  SKIPPED: 'Skipped',
  REJECTED: 'Rejected',
  IMPORTED: 'Imported',
  FAILED: 'Failed',
};

export function toDisplayImportFileStatus(status) {
  return FILE_STATUS_DISPLAY[status] || status || 'Uploaded';
}

export function toDisplayImportGroupStatus(status) {
  return GROUP_STATUS_DISPLAY[status] || status || 'Draft Staged';
}

export function normalizeImportFile(file) {
  if (!file) return null;
  return {
    ...file,
    fileName: file.originalName || file.fileName,
    status: toDisplayImportFileStatus(file.status),
    rawStatus: file.status,
    uploadedAt: file.createdAt || file.startedAt || file.uploadedAt,
  };
}

export function normalizeImportGroup(group) {
  if (!group) return null;
  return {
    ...group,
    status: toDisplayImportGroupStatus(group.status),
    rawStatus: group.status,
  };
}

export async function fetchImportLimits() {
  return apiRequest(API_ENDPOINTS.PURCHASE_IMPORTS.LIMITS);
}

export async function downloadSampleImportTemplate(templateId = null, filename = null) {
  const qs = templateId ? buildQueryString({ templateId }) : '';
  const { blob, filename: serverFilename } = await apiDownload(
    `${API_ENDPOINTS.PURCHASE_IMPORTS.SAMPLE_TEMPLATE}${qs}`,
    filename || 'purchase_import_sample.xlsx'
  );
  triggerBlobDownload(blob, filename || serverFilename || 'purchase_import_sample.xlsx');
  return { filename: filename || serverFilename || 'purchase_import_sample.xlsx' };
}

export async function uploadPurchaseImportBatch(
  { files, vendorId, templateId, defaultDate, groupingMode, note, confirmDuplicateFile },
  idempotencyKey
) {
  const formData = new FormData();
  (files || []).forEach((file) => {
    formData.append('files', file);
  });
  if (vendorId) formData.append('vendorId', vendorId);
  if (templateId) formData.append('templateId', templateId);
  if (defaultDate) formData.append('defaultDate', defaultDate);
  if (groupingMode) formData.append('groupingMode', groupingMode);
  if (note) formData.append('note', note);
  if (confirmDuplicateFile) formData.append('confirmDuplicateFile', 'true');

  return apiRequest(API_ENDPOINTS.PURCHASE_IMPORTS.UPLOAD, {
    method: 'POST',
    body: formData,
    headers: { 'Idempotency-Key': idempotencyKey || generateId('idemp') },
  });
}

export async function fetchImportBatches(params = {}) {
  const qs = buildQueryString({
    page: params.page || 1,
    pageSize: params.pageSize || 25,
    ...params,
  });
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.BATCHES}${qs}`, { returnMeta: true });
  const items = (res.data || []).map((batch) => ({
    ...batch,
    files: (batch.files || []).map(normalizeImportFile),
  }));
  return {
    items,
    meta: res.meta || { page: 1, pageSize: 25, total: items.length },
  };
}

export async function fetchImportBatchById(id) {
  const batch = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.BATCHES}/${id}`);
  return {
    ...batch,
    files: (batch.files || []).map(normalizeImportFile),
  };
}

export async function fetchImportFileById(id) {
  const file = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}`);
  return normalizeImportFile(file);
}

export async function fetchImportFilePreview(id, params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/preview${qs}`);
}

export async function applyImportFileMapping(id, payload) {
  const file = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/mapping`, {
    method: 'POST',
    body: payload,
  });
  return normalizeImportFile(file);
}

export async function reprocessImportFile(id, payload = {}) {
  const file = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/reprocess`, {
    method: 'POST',
    body: payload,
  });
  return normalizeImportFile(file);
}

export async function cancelImportFile(id) {
  const file = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/cancel`, {
    method: 'POST',
  });
  return normalizeImportFile(file);
}

export async function deleteImportFile(id) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchImportFileGroups(id, params = {}) {
  const qs = buildQueryString({
    page: params.page || 1,
    pageSize: params.pageSize || 50,
    ...params,
  });
  const res = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/groups${qs}`, { returnMeta: true });
  return {
    items: (res.data || []).map(normalizeImportGroup),
    meta: res.meta || { page: 1, pageSize: 50, total: (res.data || []).length },
  };
}

export async function fetchImportGroupById(groupId) {
  const group = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.GROUPS}/${groupId}`);
  return normalizeImportGroup(group);
}

export async function editImportRow(rowId, payload) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.ROWS}/${rowId}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function matchImportRowEntity(rowId, payload) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.ROWS}/${rowId}/match`, {
    method: 'POST',
    body: payload,
  });
}

export async function skipImportGroup(groupId) {
  const group = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.GROUPS}/${groupId}/skip`, { method: 'POST' });
  return normalizeImportGroup(group);
}

export async function unskipImportGroup(groupId) {
  const group = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.GROUPS}/${groupId}/unskip`, { method: 'POST' });
  return normalizeImportGroup(group);
}

export async function rejectImportGroup(groupId, { reason }) {
  const group = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.GROUPS}/${groupId}/reject`, {
    method: 'POST',
    body: { reason },
  });
  return normalizeImportGroup(group);
}

export async function revalidateImportGroup(groupId) {
  const group = await apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.GROUPS}/${groupId}/revalidate`, { method: 'POST' });
  return normalizeImportGroup(group);
}

export async function approveImportGroup(groupId, payload = {}, idempotencyKey) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.GROUPS}/${groupId}/approve`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey || generateId('idemp') },
  });
}

export async function bulkApproveImportFile(id, payload = {}, idempotencyKey) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/approve-bulk`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey || generateId('idemp') },
  });
}

export async function getImportFileOriginalDownloadUrl(id) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/original`);
}

export async function downloadImportFileErrorReport(id, filename) {
  const { blob, filename: serverFilename } = await apiDownload(
    `${API_ENDPOINTS.PURCHASE_IMPORTS.FILES}/${id}/error-report`,
    filename || 'import-error-report.xlsx'
  );
  triggerBlobDownload(blob, filename || serverFilename || 'import-error-report.xlsx');
  return { filename: filename || serverFilename || 'import-error-report.xlsx' };
}

export async function fetchImportTemplates(params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.TEMPLATES}${qs}`);
}

export async function createImportTemplate(payload) {
  return apiRequest(API_ENDPOINTS.PURCHASE_IMPORTS.TEMPLATES, {
    method: 'POST',
    body: payload,
  });
}

export async function updateImportTemplate(id, payload) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.TEMPLATES}/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteImportTemplate(id) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.TEMPLATES}/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchVendorAliases(params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.VENDOR_ALIASES}${qs}`);
}

export async function createVendorAlias(payload) {
  return apiRequest(API_ENDPOINTS.PURCHASE_IMPORTS.VENDOR_ALIASES, {
    method: 'POST',
    body: payload,
  });
}

export async function deleteVendorAlias(id) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.VENDOR_ALIASES}/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchProductAliases(params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.PRODUCT_ALIASES}${qs}`);
}

export async function createProductAlias(payload) {
  return apiRequest(API_ENDPOINTS.PURCHASE_IMPORTS.PRODUCT_ALIASES, {
    method: 'POST',
    body: payload,
  });
}

export async function deleteProductAlias(id) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.PRODUCT_ALIASES}/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchImportSynonyms(params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.SYNONYMS}${qs}`);
}

export async function createImportSynonym(payload) {
  return apiRequest(API_ENDPOINTS.PURCHASE_IMPORTS.SYNONYMS, {
    method: 'POST',
    body: payload,
  });
}

export async function deleteImportSynonym(id) {
  return apiRequest(`${API_ENDPOINTS.PURCHASE_IMPORTS.SYNONYMS}/${id}`, {
    method: 'DELETE',
  });
}
