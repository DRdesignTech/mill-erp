import { API_BASE_URL, API_ENDPOINTS } from '@/services/apiEndpoints';

export const SESSION_AUTH_KEY = 'mill_erp_session_v1';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN_ERROR', fields = [], requestId = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = Array.isArray(fields) ? fields : [];
    this.requestId = requestId;
  }
}

export function getStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function setStoredSession(session) {
  try {
    if (session && session.accessToken && session.currentUser) {
      sessionStorage.setItem(SESSION_AUTH_KEY, JSON.stringify(session));
    } else {
      sessionStorage.removeItem(SESSION_AUTH_KEY);
    }
  } catch {
    // Ignore sessionStorage errors gracefully
  }
}

export function clearStoredSession() {
  try {
    sessionStorage.removeItem(SESSION_AUTH_KEY);
  } catch {
    // Ignore sessionStorage errors gracefully
  }
}

export function getAccessToken() {
  return getStoredSession()?.accessToken || null;
}

function buildUrl(endpoint) {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  if (!API_BASE_URL) {
    throw new ApiError('API base URL is not configured. Check VITE_API_BASE_URL in .env.', {
      code: 'CONFIG_ERROR',
    });
  }
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE_URL}${path}`;
}

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toApiError(response, payload) {
  const errObj = payload?.error;
  const message =
    errObj?.message ||
    payload?.message ||
    `Request failed with status ${response.status}`;

  return new ApiError(message, {
    status: response.status,
    code: errObj?.code || 'HTTP_ERROR',
    fields: errObj?.fields || [],
    requestId: errObj?.requestId || null,
  });
}

let refreshPromise = null;

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch(buildUrl(API_ENDPOINTS.AUTH.REFRESH), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const payload = await parseJsonSafe(response);
      if (!response.ok) {
        clearStoredSession();
        throw toApiError(response, payload);
      }
      const data = payload?.data || payload;
      const existing = getStoredSession() || {};
      setStoredSession({
        ...existing,
        currentUser: data.user,
        accessToken: data.accessToken,
        roleCode: data.roleCode,
        permissions: data.permissions,
      });
      return data.accessToken;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiRequest(endpoint, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    auth = true,
    skipRefresh = false,
  } = options;

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const reqHeaders = { ...headers };

  if (body !== undefined && !isFormData && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getAccessToken();
    if (token && !reqHeaders.Authorization) {
      reqHeaders.Authorization = `Bearer ${token}`;
    }
  }

  const fetchOptions = {
    method,
    credentials: 'include',
    headers: reqHeaders,
    ...(body !== undefined ? { body: isFormData ? body : JSON.stringify(body) } : {}),
  };

  let response;
  try {
    response = await fetch(buildUrl(endpoint), fetchOptions);
  } catch {
    throw new ApiError('Unable to connect to the server. Please check that the backend is running.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  }

  if (response.status === 401 && auth && !skipRefresh) {
    try {
      const nextToken = await refreshAccessToken();
      if (nextToken) {
        reqHeaders.Authorization = `Bearer ${nextToken}`;
        const retryResponse = await fetch(buildUrl(endpoint), {
          ...fetchOptions,
          headers: reqHeaders,
        });
        const retryPayload = await parseJsonSafe(retryResponse);
        if (!retryResponse.ok) {
          throw toApiError(retryResponse, retryPayload);
        }
        return retryPayload?.data !== undefined ? retryPayload.data : retryPayload;
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError('Your session has expired. Please sign in again.', {
        status: 401,
        code: 'UNAUTHENTICATED',
      });
    }
  }

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw toApiError(response, payload);
  }

  return payload?.data !== undefined ? payload.data : payload;
}

export function extractErrorInfo(err, fallbackMessage = 'Something went wrong') {
  if (!err) return { message: fallbackMessage, code: 'UNKNOWN_ERROR', fields: [], status: 0 };
  if (typeof err === 'string') return { message: err, code: 'UNKNOWN_ERROR', fields: [], status: 0 };
  return {
    message: err.message || fallbackMessage,
    code: err.code || 'UNKNOWN_ERROR',
    fields: Array.isArray(err.fields) ? err.fields : [],
    status: err.status || 0,
  };
}

// Legacy helpers retained for other ERP modules not yet connected to backend APIs
export function delay(ms) {
  const wait = typeof ms === 'number' ? ms : 220 + Math.floor(Math.random() * 180);
  return new Promise((resolve) => setTimeout(resolve, wait));
}

export async function simulateApi(fn, ms) {
  await delay(ms);
  return typeof fn === 'function' ? fn() : fn;
}

export function generateId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
