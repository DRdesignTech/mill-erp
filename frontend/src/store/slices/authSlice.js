import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { authService } from '@/services/authService';
import { ROLES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';

const initialState = {
  currentUser: null,
  sessionToken: null,
  sessionExpired: false,
  themeByUser: {}, // { [userId]: 'light' | 'dark' }
  guestTheme: 'light',
  loading: false,
  error: null,
};

export const loginUser = createAsyncThunk('auth/login', async ({ email, password }, { getState }) => {
  const users = getState().admin.users;
  return authService.login({ email, password, users });
});

export const switchDemoRole = createAsyncThunk('auth/switchRole', async (roleCode, { getState }) => {
  const users = getState().admin.users;
  return authService.switchRole({ roleCode, users });
});

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    logout(state) {
      state.currentUser = null;
      state.sessionToken = null;
      state.sessionExpired = false;
      state.error = null;
    },
    expireSession(state) {
      state.currentUser = null;
      state.sessionToken = null;
      state.sessionExpired = true;
    },
    clearAuthError(state) {
      state.error = null;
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
  },
  extraReducers: (builder) => {
    builder
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        state.currentUser = action.payload.user;
        state.sessionToken = action.payload.sessionToken;
        state.sessionExpired = false;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || 'Login failed';
      })
      .addCase(switchDemoRole.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(switchDemoRole.fulfilled, (state, action) => {
        state.loading = false;
        state.currentUser = action.payload.user;
        state.sessionToken = action.payload.sessionToken;
        state.sessionExpired = false;
      })
      .addCase(switchDemoRole.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message;
      })
      .addCase(resetDemoAction, () => initialState);
  },
});

export const { logout, expireSession, clearAuthError, toggleTheme, updateOwnProfile } = authSlice.actions;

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
