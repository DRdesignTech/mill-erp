import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_USERS } from '@/dummyData/users';
import { SEED_COMPANY_SETTINGS, SEED_APPROVAL_RULES } from '@/dummyData/company';
import { SEED_ACTIVITY_LOGS, SEED_NOTIFICATIONS } from '@/dummyData/auditNotifications';
import { DEFAULT_ROLE_PERMISSIONS } from '@/utils/permissions';
import { adminService } from '@/services/adminService';
import { generateId } from '@/services/apiClient';
import { resetDemoAction, addActivityLog, addNotification, pushToast, dismissToast } from '@/store/actions';

const getInitialState = () => ({
  users: SEED_USERS,
  rolePermissions: DEFAULT_ROLE_PERMISSIONS,
  approvalRules: SEED_APPROVAL_RULES,
  companySettings: SEED_COMPANY_SETTINGS,
  activityLogs: SEED_ACTIVITY_LOGS,
  notifications: SEED_NOTIFICATIONS,
  toasts: [],
  loading: false,
  error: null,
});

export const saveUserThunk = createAsyncThunk('admin/saveUser', async (user) => adminService.saveUser(user));
export const toggleUserStatusThunk = createAsyncThunk('admin/toggleUserStatus', async (payload) =>
  adminService.updateUserStatus(payload)
);
export const saveRolePermissionsThunk = createAsyncThunk('admin/saveRolePermissions', async (payload) =>
  adminService.saveRolePermissions(payload)
);
export const saveApprovalRulesThunk = createAsyncThunk('admin/saveApprovalRules', async (rules) =>
  adminService.saveApprovalRules(rules)
);
export const saveCompanySettingsThunk = createAsyncThunk('admin/saveCompanySettings', async (settings) =>
  adminService.saveCompanySettings(settings)
);

const adminSlice = createSlice({
  name: 'admin',
  initialState: getInitialState(),
  reducers: {
    markNotificationRead(state, action) {
      const n = state.notifications.find((item) => item.id === action.payload);
      if (n) n.read = true;
    },
    markAllNotificationsRead(state) {
      state.notifications.forEach((n) => {
        n.read = true;
      });
    },
    updateUserProfile(state, action) {
      const idx = state.users.findIndex((u) => u.id === action.payload.id);
      if (idx >= 0) {
        state.users[idx] = { ...state.users[idx], ...action.payload };
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(saveUserThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveUserThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.users.findIndex((u) => u.id === action.payload.id);
        if (idx >= 0) state.users[idx] = action.payload;
        else state.users.unshift(action.payload);
      })
      .addCase(toggleUserStatusThunk.fulfilled, (state, action) => {
        const u = state.users.find((item) => item.id === action.payload.id);
        if (u) u.status = action.payload.status;
      })
      .addCase(saveRolePermissionsThunk.fulfilled, (state, action) => {
        state.rolePermissions[action.payload.roleCode] = action.payload.permissions;
      })
      .addCase(saveApprovalRulesThunk.fulfilled, (state, action) => {
        state.approvalRules = action.payload;
      })
      .addCase(saveCompanySettingsThunk.fulfilled, (state, action) => {
        state.companySettings = action.payload;
      })
      .addCase(addActivityLog, (state, action) => {
        state.activityLogs.unshift({
          id: generateId('act'),
          timestamp: new Date().toISOString(),
          ...action.payload,
        });
      })
      .addCase(addNotification, (state, action) => {
        state.notifications.unshift({
          id: generateId('ntf'),
          createdAt: new Date().toISOString(),
          read: false,
          roles: ['OW'],
          ...action.payload,
        });
      })
      .addCase(pushToast, (state, action) => {
        state.toasts.push({
          id: generateId('toast'),
          type: 'success',
          ...action.payload,
        });
      })
      .addCase(dismissToast, (state, action) => {
        state.toasts = state.toasts.filter((t) => t.id !== action.payload);
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export const { markNotificationRead, markAllNotificationsRead, updateUserProfile } = adminSlice.actions;
export default adminSlice.reducer;
