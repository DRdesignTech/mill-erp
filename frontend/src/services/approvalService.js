import { apiRequest, buildQueryString } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

export async function fetchApprovalInbox(params = {}) {
  const qs = buildQueryString({
    page: params.page || 1,
    pageSize: params.pageSize || 50,
    ...params,
  });
  const res = await apiRequest(`${API_ENDPOINTS.APPROVALS.INBOX}${qs}`, { returnMeta: true });
  return {
    items: res.data || [],
    meta: res.meta || { page: 1, pageSize: 50, total: (res.data || []).length },
  };
}

export async function fetchApprovalInboxCount() {
  return apiRequest(API_ENDPOINTS.APPROVALS.INBOX_COUNT);
}

export async function fetchApprovalHistory(params = {}) {
  const qs = buildQueryString({
    page: params.page || 1,
    pageSize: params.pageSize || 50,
    ...params,
  });
  const res = await apiRequest(`${API_ENDPOINTS.APPROVALS.HISTORY}${qs}`, { returnMeta: true });
  return {
    items: res.data || [],
    meta: res.meta || { page: 1, pageSize: 50, total: (res.data || []).length },
  };
}

export async function fetchApprovalPolicies(params = {}) {
  const qs = buildQueryString(params);
  return apiRequest(`${API_ENDPOINTS.APPROVALS.POLICIES}${qs}`);
}

export async function createApprovalPolicy(payload) {
  return apiRequest(API_ENDPOINTS.APPROVALS.POLICIES, {
    method: 'POST',
    body: payload,
  });
}

export async function updateApprovalPolicy(id, payload) {
  return apiRequest(`${API_ENDPOINTS.APPROVALS.POLICIES}/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteApprovalPolicy(id) {
  return apiRequest(`${API_ENDPOINTS.APPROVALS.POLICIES}/${id}`, {
    method: 'DELETE',
  });
}
