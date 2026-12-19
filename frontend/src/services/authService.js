import { apiRequest } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

export const authService = {
  async login({ identifier, password }) {
    return apiRequest(API_ENDPOINTS.AUTH.LOGIN, {
      method: 'POST',
      body: {
        identifier: String(identifier || '').trim(),
        password,
      },
      auth: false,
      skipRefresh: true,
    });
  },

  async refresh() {
    return apiRequest(API_ENDPOINTS.AUTH.REFRESH, {
      method: 'POST',
      auth: false,
      skipRefresh: true,
    });
  },

  async logout() {
    return apiRequest(API_ENDPOINTS.AUTH.LOGOUT, {
      method: 'POST',
      auth: false,
      skipRefresh: true,
    });
  },

  async forgotPassword({ email }) {
    return apiRequest(API_ENDPOINTS.AUTH.FORGOT_PASSWORD, {
      method: 'POST',
      body: { email: String(email || '').trim() },
      auth: false,
      skipRefresh: true,
    });
  },

  async verifyResetOtp({ email, otp }) {
    return apiRequest(API_ENDPOINTS.AUTH.VERIFY_RESET_OTP, {
      method: 'POST',
      body: {
        email: String(email || '').trim(),
        otp: String(otp || '').trim(),
      },
      auth: false,
      skipRefresh: true,
    });
  },

  async resetPassword({ token, email, otp, newPassword }) {
    const body = token
      ? { token: String(token).trim(), newPassword }
      : { email: String(email || '').trim(), otp: String(otp || '').trim(), newPassword };

    return apiRequest(API_ENDPOINTS.AUTH.RESET_PASSWORD, {
      method: 'POST',
      body,
      auth: false,
      skipRefresh: true,
    });
  },

  async changePassword({ currentPassword, newPassword }) {
    return apiRequest(API_ENDPOINTS.AUTH.CHANGE_PASSWORD, {
      method: 'POST',
      body: { currentPassword, newPassword },
      auth: true,
    });
  },

  async getMe() {
    return apiRequest(API_ENDPOINTS.AUTH.ME, {
      method: 'GET',
      auth: true,
    });
  },

  async updateMe({ name, mobile }) {
    return apiRequest(API_ENDPOINTS.AUTH.ME, {
      method: 'PATCH',
      body: { name: String(name || '').trim(), mobile: String(mobile || '').trim() },
      auth: true,
    });
  },
};
