import { apiRequest, simulateApi } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const adminService = {
  listUsers: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.USERS}${buildQuery(params)}`, { method: 'GET' }),

  getUser: (id) =>
    apiRequest(`${API_ENDPOINTS.USERS}/${id}`, { method: 'GET' }),

  createUser: (payload) =>
    apiRequest(API_ENDPOINTS.USERS, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `usr-create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    }),

  updateUser: (id, payload) =>
    apiRequest(`${API_ENDPOINTS.USERS}/${id}`, {
      method: 'PATCH',
      body: payload,
    }),

  activateUser: (id) =>
    apiRequest(`${API_ENDPOINTS.USERS}/${id}/activate`, { method: 'POST' }),

  deactivateUser: (id) =>
    apiRequest(`${API_ENDPOINTS.USERS}/${id}/deactivate`, { method: 'POST' }),

  resetUserPassword: (id, password) =>
    apiRequest(`${API_ENDPOINTS.USERS}/${id}/reset-password`, {
      method: 'POST',
      body: password ? { password } : {},
    }),

  listRoles: () =>
    apiRequest(API_ENDPOINTS.ROLES, { method: 'GET' }),

  getRole: (id) =>
    apiRequest(`${API_ENDPOINTS.ROLES}/${id}`, { method: 'GET' }),

  listPermissions: () =>
    apiRequest(API_ENDPOINTS.PERMISSIONS, { method: 'GET' }),

  saveRolePermissions: ({ roleId, permissions }) =>
    apiRequest(`${API_ENDPOINTS.ROLES}/${roleId}/permissions`, {
      method: 'PUT',
      body: { permissions },
    }),

  listActivity: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.ACTIVITY}${buildQuery(params)}`, { method: 'GET' }),

  getCompanySettings: () =>
    apiRequest(API_ENDPOINTS.SETTINGS, { method: 'GET' }),

  saveCompanySettings: (payload) =>
    apiRequest(API_ENDPOINTS.SETTINGS, {
      method: 'PUT',
      body: payload,
    }),

  checkHealth: () =>
    apiRequest(API_ENDPOINTS.HEALTH, { method: 'GET', auth: false }),

  checkHealthReady: () =>
    apiRequest(API_ENDPOINTS.HEALTH_READY, { method: 'GET', auth: false }),

  saveApprovalRules: (rules) => simulateApi(() => rules),
};
