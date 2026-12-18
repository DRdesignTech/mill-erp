import { apiRequest, buildQueryString } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

function idempHeaders(idempotencyKey, prefix = 'bank') {
  return {
    'Idempotency-Key': idempotencyKey || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

export const bankService = {
  uploadStatement: ({ file, companyBankAccountId, templateId, pdfPassword }) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('companyBankAccountId', companyBankAccountId);
    if (templateId) fd.append('templateId', templateId);
    if (pdfPassword) fd.append('pdfPassword', pdfPassword);
    return apiRequest(API_ENDPOINTS.BANK.STATEMENTS, {
      method: 'POST',
      body: fd,
    });
  },

  async listStatements(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BANK.STATEMENTS}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta || { page: 1, pageSize: 25, total: 0 } };
  },

  getStatement: (id) =>
    apiRequest(`${API_ENDPOINTS.BANK.STATEMENTS}/${id}`, { method: 'GET' }),

  async listStatementRows(id, params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BANK.STATEMENTS}/${id}/rows${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta || { page: 1, pageSize: 50, total: 0 } };
  },

  reprocessStatement: (id, payload = {}) =>
    apiRequest(`${API_ENDPOINTS.BANK.STATEMENTS}/${id}/reprocess`, {
      method: 'POST',
      body: payload,
    }),

  runMatching: (id) =>
    apiRequest(`${API_ENDPOINTS.BANK.STATEMENTS}/${id}/match`, { method: 'POST' }),

  listMatches: (id, params = {}) =>
    apiRequest(`${API_ENDPOINTS.BANK.STATEMENTS}/${id}/matches${buildQueryString(params)}`, {
      method: 'GET',
    }),

  commitStatement: (id, idempotencyKey) =>
    apiRequest(`${API_ENDPOINTS.BANK.STATEMENTS}/${id}/commit`, {
      method: 'POST',
      headers: idempHeaders(idempotencyKey, 'bank-commit'),
    }),

  discardStatement: (id, reason) =>
    apiRequest(`${API_ENDPOINTS.BANK.STATEMENTS}/${id}/discard`, {
      method: 'POST',
      body: { reason },
    }),

  editRow: (rowId, payload) =>
    apiRequest(`${API_ENDPOINTS.BANK.ROWS}/${rowId}`, {
      method: 'PATCH',
      body: payload,
    }),

  ignoreRow: (rowId, reason) =>
    apiRequest(`${API_ENDPOINTS.BANK.ROWS}/${rowId}/ignore`, {
      method: 'POST',
      body: { reason },
    }),

  createVoucherFromRow: (rowId, payload, idempotencyKey) =>
    apiRequest(`${API_ENDPOINTS.BANK.ROWS}/${rowId}/create-voucher`, {
      method: 'POST',
      body: payload,
      headers: idempHeaders(idempotencyKey, 'bank-voucher'),
    }),

  manualMatch: (payload, idempotencyKey) =>
    apiRequest(API_ENDPOINTS.BANK.MANUAL_MATCH, {
      method: 'POST',
      body: payload,
      headers: idempHeaders(idempotencyKey, 'bank-manual-match'),
    }),

  approveMatch: (matchId, idempotencyKey) =>
    apiRequest(`${API_ENDPOINTS.BANK.MATCHES}/${matchId}/approve`, {
      method: 'POST',
      headers: idempHeaders(idempotencyKey, 'bank-approve'),
    }),

  rejectMatch: (matchId, reason) =>
    apiRequest(`${API_ENDPOINTS.BANK.MATCHES}/${matchId}/reject`, {
      method: 'POST',
      body: reason ? { reason } : {},
    }),

  unmatch: (matchId, reason) =>
    apiRequest(`${API_ENDPOINTS.BANK.MATCHES}/${matchId}/unmatch`, {
      method: 'POST',
      body: { reason },
      headers: idempHeaders(undefined, 'bank-unmatch'),
    }),

  getReconciliationReport: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.BANK.RECONCILIATION}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  getReconciliationSummary: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.BANK.RECONCILIATION_SUMMARY}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  async getBookItems(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BANK.RECONCILIATION_BOOK_ITEMS}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta };
  },

  async getBankItems(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BANK.RECONCILIATION_BANK_ITEMS}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta };
  },

  runAgingCheck: () =>
    apiRequest(API_ENDPOINTS.BANK.RECONCILIATION_AGING_CHECK, { method: 'POST' }),

  listTemplates: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.BANK.TEMPLATES}${buildQueryString(params)}`, { method: 'GET' }),

  createTemplate: (payload) =>
    apiRequest(API_ENDPOINTS.BANK.TEMPLATES, { method: 'POST', body: payload }),

  deleteTemplate: (id) =>
    apiRequest(`${API_ENDPOINTS.BANK.TEMPLATES}/${id}`, { method: 'DELETE' }),

  listAliases: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.BANK.PARTY_ALIASES}${buildQueryString(params)}`, { method: 'GET' }),

  createAlias: (payload) =>
    apiRequest(API_ENDPOINTS.BANK.PARTY_ALIASES, { method: 'POST', body: payload }),
};
