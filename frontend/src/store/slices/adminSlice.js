import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_APPROVAL_RULES } from '@/dummyData/company';
import { SEED_NOTIFICATIONS } from '@/dummyData/auditNotifications';
import { adminService } from '@/services/adminService';
import { extractErrorInfo, generateId } from '@/services/apiClient';
import { resetDemoAction, addActivityLog, addNotification, pushToast, dismissToast } from '@/store/actions';

const getInitialState = () => ({
  users: [],
  usersLoading: false,
  usersError: null,
  usersErrorFields: [],
  roles: [],
  permissionsList: [],
  rolesLoading: false,
  rolesError: null,
  rolesSaving: false,
  rolePermissions: {},
  approvalRules: SEED_APPROVAL_RULES,
  companySettings: null,
  settingsLoading: false,
  settingsError: null,
  settingsSaving: false,
  activityLogs: [],
  activityLoading: false,
  activityError: null,
  notifications: SEED_NOTIFICATIONS,
  toasts: [],
  loading: false,
  error: null,
});

export const fetchUsersThunk = createAsyncThunk(
  'admin/fetchUsers',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await adminService.listUsers(params);
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to load users'));
    }
  },
);

export const saveUserThunk = createAsyncThunk(
  'admin/saveUser',
  async (user, { rejectWithValue }) => {
    try {
      const payload = {
        name: user.name?.trim(),
        email: user.email?.trim(),
        mobile: user.mobile?.trim(),
        roleCode: user.roleCode,
        designation: user.designation?.trim() || null,
      };
      if (user.id) {
        if (user.version) payload.version = user.version;
        return await adminService.updateUser(user.id, payload);
      }
      if (user.password) {
        payload.password = user.password;
      }
      return await adminService.createUser(payload);
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to save user'));
    }
  },
);

export const toggleUserStatusThunk = createAsyncThunk(
  'admin/toggleUserStatus',
  async ({ id, isActive }, { rejectWithValue }) => {
    try {
      return isActive
        ? await adminService.activateUser(id)
        : await adminService.deactivateUser(id);
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to update user status'));
    }
  },
);

export const resetUserPasswordThunk = createAsyncThunk(
  'admin/resetUserPassword',
  async ({ id, password }, { rejectWithValue }) => {
    try {
      return await adminService.resetUserPassword(id, password);
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to reset user password'));
    }
  },
);
export const fetchRolesAndPermissionsThunk = createAsyncThunk(
  'admin/fetchRolesAndPermissions',
  async (_, { rejectWithValue }) => {
    try {
      const [roles, permissions] = await Promise.all([
        adminService.listRoles(),
        adminService.listPermissions(),
      ]);
      return { roles, permissions };
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to load roles and permissions'));
    }
  },
);

export const saveRolePermissionsThunk = createAsyncThunk(
  'admin/saveRolePermissions',
  async ({ roleId, permissions }, { rejectWithValue }) => {
    try {
      return await adminService.saveRolePermissions({ roleId, permissions });
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to save role permissions'));
    }
  },
);
export const saveApprovalRulesThunk = createAsyncThunk('admin/saveApprovalRules', async (rules) =>
  adminService.saveApprovalRules(rules)
);

export const fetchActivityLogsThunk = createAsyncThunk(
  'admin/fetchActivityLogs',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await adminService.listActivity(params);
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to load activity logs'));
    }
  },
);

export const fetchCompanySettingsThunk = createAsyncThunk(
  'admin/fetchCompanySettings',
  async (_, { rejectWithValue }) => {
    try {
      return await adminService.getCompanySettings();
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to load company settings'));
    }
  },
);

export const saveCompanySettingsThunk = createAsyncThunk(
  'admin/saveCompanySettings',
  async (payload, { rejectWithValue }) => {
    try {
      return await adminService.saveCompanySettings(payload);
    } catch (err) {
      return rejectWithValue(extractErrorInfo(err, 'Failed to save company settings'));
    }
  },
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
      .addCase(fetchUsersThunk.pending, (state) => {
        state.usersLoading = true;
        state.usersError = null;
      })
      .addCase(fetchUsersThunk.fulfilled, (state, action) => {
        state.usersLoading = false;
        state.users = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(fetchUsersThunk.rejected, (state, action) => {
        state.usersLoading = false;
        state.usersError = action.payload?.message || action.error.message || 'Failed to load users';
      })
      .addCase(saveUserThunk.pending, (state) => {
        state.loading = true;
        state.usersErrorFields = [];
      })
      .addCase(saveUserThunk.fulfilled, (state, action) => {
        state.loading = false;
        const saved = action.payload?.user || action.payload;
        if (!saved?.id) return;
        const idx = state.users.findIndex((u) => u.id === saved.id);
        if (idx >= 0) state.users[idx] = saved;
        else state.users.unshift(saved);
      })
      .addCase(saveUserThunk.rejected, (state, action) => {
        state.loading = false;
        state.usersErrorFields = action.payload?.fields || [];
      })
      .addCase(toggleUserStatusThunk.fulfilled, (state, action) => {
        const updated = action.payload;
        if (!updated?.id) return;
        const idx = state.users.findIndex((item) => item.id === updated.id);
        if (idx >= 0) {
          state.users[idx] = { ...state.users[idx], ...updated };
        }
      })
      .addCase(fetchRolesAndPermissionsThunk.pending, (state) => {
        state.rolesLoading = true;
        state.rolesError = null;
      })
      .addCase(fetchRolesAndPermissionsThunk.fulfilled, (state, action) => {
        state.rolesLoading = false;
        const roles = Array.isArray(action.payload?.roles) ? action.payload.roles : [];
        const perms = Array.isArray(action.payload?.permissions) ? action.payload.permissions : [];
        state.roles = roles;
        state.permissionsList = perms;
        const map = {};
        roles.forEach((r) => {
          if (r?.code) map[r.code] = Array.isArray(r.permissions) ? r.permissions : [];
        });
        state.rolePermissions = map;
      })
      .addCase(fetchRolesAndPermissionsThunk.rejected, (state, action) => {
        state.rolesLoading = false;
        state.rolesError = action.payload?.message || action.error.message || 'Failed to load roles and permissions';
      })
      .addCase(saveRolePermissionsThunk.pending, (state) => {
        state.rolesSaving = true;
      })
      .addCase(saveRolePermissionsThunk.fulfilled, (state, action) => {
        state.rolesSaving = false;
        const updated = action.payload;
        if (!updated?.id) return;
        const idx = state.roles.findIndex((r) => r.id === updated.id);
        if (idx >= 0) state.roles[idx] = updated;
        if (updated.code) {
          state.rolePermissions[updated.code] = Array.isArray(updated.permissions) ? updated.permissions : [];
        }
      })
      .addCase(saveRolePermissionsThunk.rejected, (state) => {
        state.rolesSaving = false;
      })
      .addCase(saveApprovalRulesThunk.fulfilled, (state, action) => {
        state.approvalRules = action.payload;
      })
      .addCase(fetchActivityLogsThunk.pending, (state) => {
        state.activityLoading = true;
        state.activityError = null;
      })
      .addCase(fetchActivityLogsThunk.fulfilled, (state, action) => {
        state.activityLoading = false;
        state.activityLogs = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(fetchActivityLogsThunk.rejected, (state, action) => {
        state.activityLoading = false;
        state.activityError = action.payload?.message || action.error.message || 'Failed to load activity logs';
      })
      .addCase(fetchCompanySettingsThunk.pending, (state) => {
        state.settingsLoading = true;
        state.settingsError = null;
      })
      .addCase(fetchCompanySettingsThunk.fulfilled, (state, action) => {
        state.settingsLoading = false;
        state.companySettings = action.payload || null;
      })
      .addCase(fetchCompanySettingsThunk.rejected, (state, action) => {
        state.settingsLoading = false;
        state.settingsError = action.payload?.message || action.error.message || 'Failed to load company settings';
      })
      .addCase(saveCompanySettingsThunk.pending, (state) => {
        state.settingsSaving = true;
      })
      .addCase(saveCompanySettingsThunk.fulfilled, (state, action) => {
        state.settingsSaving = false;
        state.companySettings = action.payload;
      })
      .addCase(saveCompanySettingsThunk.rejected, (state) => {
        state.settingsSaving = false;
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
      .addCase(resetDemoAction, () => getInitialState())
      .addMatcher(
        (action) => action.type.endsWith('/fulfilled') && Boolean(action.payload?.metaFeedback),
        (state, action) => {
          const { activityLog, notification, toast } = action.payload.metaFeedback;
          if (activityLog) {
            state.activityLogs.unshift({
              id: generateId('act'),
              createdAt: new Date().toISOString(),
              ...activityLog,
            });
          }
          if (notification) {
            state.notifications.unshift({
              id: generateId('ntf'),
              read: false,
              createdAt: new Date().toISOString(),
              ...notification,
            });
          }
          if (toast) {
            state.toasts.push({
              id: generateId('toast'),
              type: 'success',
              ...toast,
            });
          }
        }
      );
  },
});

export const { markNotificationRead, markAllNotificationsRead, updateUserProfile } = adminSlice.actions;
export default adminSlice.reducer;
