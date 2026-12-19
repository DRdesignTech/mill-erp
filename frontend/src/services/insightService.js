import { apiRequest, apiDownload, buildQueryString, getAccessToken } from '@/services/apiClient';
import { API_BASE_URL, API_ENDPOINTS } from '@/services/apiEndpoints';

function idempHeaders(prefix = 'm8') {
  return {
    'Idempotency-Key': `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

export const insightService = {
  // ---- Notifications ----
  async listNotifications(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.NOTIFICATIONS.ROOT}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta || { page: 1, pageSize: 25, total: 0 } };
  },

  getNotificationCounts: () =>
    apiRequest(API_ENDPOINTS.NOTIFICATIONS.COUNT, { method: 'GET' }),

  markNotificationRead: (id) =>
    apiRequest(`${API_ENDPOINTS.NOTIFICATIONS.ROOT}/${id}/read`, { method: 'POST' }),

  markAllNotificationsRead: (category = null) =>
    apiRequest(API_ENDPOINTS.NOTIFICATIONS.READ_ALL, {
      method: 'POST',
      body: category ? { category } : {},
    }),

  dismissNotification: (id) =>
    apiRequest(`${API_ENDPOINTS.NOTIFICATIONS.ROOT}/${id}/dismiss`, { method: 'POST' }),

  getNotificationPreferences: () =>
    apiRequest(API_ENDPOINTS.NOTIFICATIONS.PREFERENCES, { method: 'GET' }),

  updateNotificationPreferences: (preferences) =>
    apiRequest(API_ENDPOINTS.NOTIFICATIONS.PREFERENCES, {
      method: 'PATCH',
      body: { preferences },
    }),

  listNotificationRules: () =>
    apiRequest(API_ENDPOINTS.NOTIFICATIONS.RULES, { method: 'GET' }),

  updateNotificationRule: (id, payload) =>
    apiRequest(`${API_ENDPOINTS.NOTIFICATIONS.RULES}/${id}`, {
      method: 'PATCH',
      body: payload,
    }),

  // ---- Approvals Completion ----
  getApprovalOverview: () =>
    apiRequest(API_ENDPOINTS.APPROVALS.OVERVIEW, { method: 'GET' }),

  getPendingApprovalSummary: () =>
    apiRequest(API_ENDPOINTS.APPROVALS.PENDING_SUMMARY, { method: 'GET' }),

  // ---- Document Centre ----
  async listDocuments(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.DOCUMENTS.ROOT}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta || { page: 1, pageSize: 25, total: 0, totalBytes: 0 } };
  },

  getDocumentById: (id) =>
    apiRequest(`${API_ENDPOINTS.DOCUMENTS.ROOT}/${encodeURIComponent(id)}`, { method: 'GET' }),

  previewDocument: (id) =>
    apiRequest(`${API_ENDPOINTS.DOCUMENTS.ROOT}/${encodeURIComponent(id)}/preview`, { method: 'GET' }),

  downloadDocument: (id) =>
    apiRequest(`${API_ENDPOINTS.DOCUMENTS.ROOT}/${encodeURIComponent(id)}/download`, { method: 'GET' }),

  getDocumentsByEntity: (type, id) =>
    apiRequest(API_ENDPOINTS.DOCUMENTS.BY_ENTITY(type, id), { method: 'GET' }),

  getVendorDocuments: (id) =>
    apiRequest(API_ENDPOINTS.DOCUMENTS.BY_VENDOR(id), { method: 'GET' }),

  getCustomerDocuments: (id) =>
    apiRequest(API_ENDPOINTS.DOCUMENTS.BY_CUSTOMER(id), { method: 'GET' }),

  getDocumentsSummary: () =>
    apiRequest(API_ENDPOINTS.DOCUMENTS.SUMMARY, { method: 'GET' }),

  // ---- Dashboard ----
  getDashboard: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.DASHBOARD.ROOT}${buildQueryString(params)}`, { method: 'GET' }),

  getDashboardAnalytics: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.DASHBOARD.ANALYTICS}${buildQueryString(params)}`, { method: 'GET' }),

  getDashboardWidget: (key, params = {}) =>
    apiRequest(`${API_ENDPOINTS.DASHBOARD.WIDGET(key)}${buildQueryString(params)}`, { method: 'GET' }),

  // ---- Unified Reports & Exports ----
  listReports: () =>
    apiRequest('/reports', { method: 'GET' }),

  runReport: (key, params = {}) =>
    apiRequest(`/reports/${key}${buildQueryString(params)}`, { method: 'GET', returnMeta: true }),

  async exportReport(key, format, filters = {}) {
    const token = getAccessToken();
    const res = await fetch(`${API_BASE_URL}/reports/${key}/export`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...idempHeaders('rep-exp'),
      },
      body: JSON.stringify({ format, sync: true, filters }),
    });
    if (!res.ok) {
      let msg = 'Export failed';
      try {
        const err = await res.json();
        msg = err?.error?.message || msg;
      } catch {
        // ignore parse failure
      }
      throw new Error(msg);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await res.json();
      return { async: true, exportRecord: json?.data || json };
    }
    const blob = await res.blob();
    const disp = res.headers.get('content-disposition') || '';
    const match = disp.match(/filename="?([^"]+)"?/i);
    return { async: false, blob, filename: match?.[1] || `${key}.${format}` };
  },

  getExportStatus: (id) =>
    apiRequest(`${API_ENDPOINTS.REPORT_EXPORTS.ROOT}/${id}`, { method: 'GET' }),

  downloadExportFile: (id, fallbackFilename = 'export.xlsx') =>
    apiDownload(`${API_ENDPOINTS.REPORT_EXPORTS.ROOT}/${id}/download`, fallbackFilename),

  // ---- Voucher PDFs ----
  downloadReceiptPdf: (id, fallbackFilename = 'receipt-voucher.pdf') =>
    apiDownload(`${API_ENDPOINTS.RECEIPTS}/${id}/pdf`, fallbackFilename),

  downloadPaymentPdf: (id, fallbackFilename = 'payment-voucher.pdf') =>
    apiDownload(`${API_ENDPOINTS.PAYMENTS}/${id}/pdf`, fallbackFilename),
};
