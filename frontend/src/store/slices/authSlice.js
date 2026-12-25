import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { authService } from '@/services/authService';
import {
  extractErrorInfo,
  setStoredSession,
  clearStoredSession,
  getStoredSession,
} from '@/services/apiClient';
import { ROLES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';

const initialState = {
  currentUser: null,
  accessToken: null,
  permissions: [],
  sessionExpired: false,
  themeByUser: {}, // { [userId]: 'light' | 'dark' }
  guestTheme: 'light',
  loading: false,
  forgotLoading: false,
  resetLoading: false,
  changePasswordLoading: false,
  error: null,
  errorFields: [],
};

function resolveRole(roleCode) {
  return ROLES.find((r) => r.code === roleCode) || { code: roleCode, landing: '/dashboard' };
}

export const loginUser = createAsyncThunk(
  'auth/login',
  async ({ identifier, password }, { rejectWithValue }) => {
    try {
      const res = await authService.login({ identifier, password });
      setStoredSession({
        currentUser: res.user,
        accessToken: res.accessToken,
        roleCode: res.roleCode,
        permissions: res.permissions || [],
      });
      return {
        ...res,
        role: resolveRole(res.roleCode || res.user?.roleCode),
      };
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Login failed'));
    }
  },
);

export const refreshSession = createAsyncThunk(
  'auth/refresh',
  async (_, { rejectWithValue }) => {
    try {
      const res = await authService.refresh();
      setStoredSession({
        currentUser: res.user,
        accessToken: res.accessToken,
        roleCode: res.roleCode,
        permissions: res.permissions || [],
      });
      return {
        ...res,
        role: resolveRole(res.roleCode || res.user?.roleCode),
      };
    } catch (err) {
      clearStoredSession();
      return rejectWithValue(extractErrorInfo(err, 'Session refresh failed'));
    }
  },
);

export const fetchMe = createAsyncThunk(
  'auth/me',
  async (_, { rejectWithValue }) => {
    try {
      const res = await authService.getMe();
      const existing = getStoredSession() || {};
      setStoredSession({
        ...existing,
        currentUser: res.user,
        roleCode: res.roleCode,
        permissions: res.permissions || [],
      });
      return res;
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to load profile'));
    }
  },
);

export const logoutUser = createAsyncThunk('auth/logoutUser', async () => {
  try {
    await authService.logout();
  } catch {
    // Always clear local session even if network/logout request fails
  } finally {
    clearStoredSession();
  }
  return { loggedOut: true };
});

export const forgotPasswordThunk = createAsyncThunk(
  'auth/forgotPassword',
  async ({ email }, { rejectWithValue }) => {
    try {
      return await authService.forgotPassword({ email });
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to send reset instructions'));
    }
  },
);

export const verifyResetOtpThunk = createAsyncThunk(
  'auth/verifyResetOtp',
  async ({ email, otp }, { rejectWithValue }) => {
    try {
      return await authService.verifyResetOtp({ email, otp });
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'OTP verification failed'));
    }
  },
);

export const resetPasswordThunk = createAsyncThunk(
  'auth/resetPassword',
  async ({ token, email, otp, newPassword }, { rejectWithValue }) => {
    try {
      return await authService.resetPassword({ token, email, otp, newPassword });
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to reset password'));
    }
  },
);

export const changePasswordThunk = createAsyncThunk(
  'auth/changePassword',
  async ({ currentPassword, newPassword }, { rejectWithValue }) => {
    try {
      return await authService.changePassword({ currentPassword, newPassword });
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to change password'));
    }
  },
);

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    logout(state) {
      clearStoredSession();
      state.currentUser = null;
      state.accessToken = null;
      state.permissions = [];
      state.sessionExpired = false;
      state.error = null;
      state.errorFields = [];
    },
    expireSession(state) {
      clearStoredSession();
      state.currentUser = null;
      state.accessToken = null;
      state.permissions = [];
      state.sessionExpired = true;
    },
    clearAuthError(state) {
      state.error = null;
      state.errorFields = [];
    },
    toggleTheme(state) {
      const uid = state.currentUser?.id;
      if (uid) {
        const cur = state.themeByUser[uid] || 'light';
        state.themeByUser[uid] = cur === 'dark' ? 'light' : 'dark';
      } else {
        state.guestTheme = state.guestTheme === 'dark' ? 'light' : 'dark';
      }
    },
    updateOwnProfile(state, action) {
      if (state.currentUser) {
        state.currentUser = { ...state.currentUser, ...action.payload };
      }
    },
    setHydratedSession(state, action) {
      const payload = action.payload || {};
      state.currentUser = payload.currentUser || null;
      state.accessToken = payload.accessToken || null;
      state.permissions = Array.isArray(payload.permissions) ? payload.permissions : [];
      state.sessionExpired = false;
      state.error = null;
      state.errorFields = [];
    },
  },
  extraReducers: (builder) => {
    builder
      // Login
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
        state.errorFields = [];
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        state.currentUser = action.payload.user;
        state.accessToken = action.payload.accessToken;
        state.permissions = action.payload.permissions || [];
        state.sessionExpired = false;
        state.error = null;
        state.errorFields = [];
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error.message || 'Login failed';
        state.errorFields = action.payload?.fields || [];
      })
      // Refresh session
      .addCase(refreshSession.fulfilled, (state, action) => {
        state.currentUser = action.payload.user;
        state.accessToken = action.payload.accessToken;
        state.permissions = action.payload.permissions || [];
        state.sessionExpired = false;
      })
      .addCase(refreshSession.rejected, (state) => {
        state.currentUser = null;
        state.accessToken = null;
        state.permissions = [];
      })
      // Fetch current user
      .addCase(fetchMe.fulfilled, (state, action) => {
        state.currentUser = action.payload.user;
        state.permissions = action.payload.permissions || [];
      })
      // Logout
      .addCase(logoutUser.fulfilled, (state) => {
        state.currentUser = null;
        state.accessToken = null;
        state.permissions = [];
        state.sessionExpired = false;
        state.error = null;
        state.errorFields = [];
      })
      // Forgot Password
      .addCase(forgotPasswordThunk.pending, (state) => {
        state.forgotLoading = true;
        state.error = null;
        state.errorFields = [];
      })
      .addCase(forgotPasswordThunk.fulfilled, (state) => {
        state.forgotLoading = false;
      })
      .addCase(forgotPasswordThunk.rejected, (state, action) => {
        state.forgotLoading = false;
        state.error = action.payload?.message || action.error.message || 'Failed to send reset instructions';
        state.errorFields = action.payload?.fields || [];
      })
      // Verify Reset OTP
      .addCase(verifyResetOtpThunk.pending, (state) => {
        state.resetLoading = true;
        state.error = null;
        state.errorFields = [];
      })
      .addCase(verifyResetOtpThunk.fulfilled, (state) => {
        state.resetLoading = false;
      })
      .addCase(verifyResetOtpThunk.rejected, (state, action) => {
        state.resetLoading = false;
        state.error = action.payload?.message || action.error.message || 'OTP verification failed';
        state.errorFields = action.payload?.fields || [];
      })
      // Reset Password
      .addCase(resetPasswordThunk.pending, (state) => {
        state.resetLoading = true;
        state.error = null;
        state.errorFields = [];
      })
      .addCase(resetPasswordThunk.fulfilled, (state) => {
        state.resetLoading = false;
      })
      .addCase(resetPasswordThunk.rejected, (state, action) => {
        state.resetLoading = false;
        state.error = action.payload?.message || action.error.message || 'Failed to reset password';
        state.errorFields = action.payload?.fields || [];
      })
      // Change Password
      .addCase(changePasswordThunk.pending, (state) => {
        state.changePasswordLoading = true;
      })
      .addCase(changePasswordThunk.fulfilled, (state) => {
        state.changePasswordLoading = false;
      })
      .addCase(changePasswordThunk.rejected, (state) => {
        state.changePasswordLoading = false;
      })
      .addCase(resetDemoAction, () => {
        clearStoredSession();
        return initialState;
      });
  },
});

export const { logout, expireSession, clearAuthError, toggleTheme, updateOwnProfile, setHydratedSession } = authSlice.actions;

export const selectCurrentRoleObj = (state) => {
  const code = state.auth.currentUser?.roleCode;
  return ROLES.find((r) => r.code === code) || null;
};

export const selectTheme = (state) => {
  const uid = state.auth.currentUser?.id;
  if (uid) return state.auth.themeByUser[uid] || 'light';
  return state.auth.guestTheme || 'light';
};

export default authSlice.reducer;
