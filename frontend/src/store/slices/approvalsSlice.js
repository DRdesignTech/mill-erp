import { createSlice } from '@reduxjs/toolkit';
import { resetDemoAction } from '@/store/actions';
import {
  fetchApprovalInboxThunk,
  fetchApprovalInboxCountThunk,
  fetchApprovalHistoryThunk,
  fetchApprovalPoliciesThunk,
  saveApprovalPolicyThunk,
  deleteApprovalPolicyThunk,
} from '@/store/thunks/approvalThunks';

const getInitialState = () => ({
  inbox: [],
  inboxMeta: { page: 1, pageSize: 50, total: 0 },
  inboxCount: { total: 0, byEntityType: {} },
  history: [],
  historyMeta: { page: 1, pageSize: 50, total: 0 },
  policies: [],
  loading: false,
  policiesLoading: false,
  saving: false,
  error: null,
});

const approvalsSlice = createSlice({
  name: 'approvals',
  initialState: getInitialState(),
  reducers: {
    clearApprovalsError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(resetDemoAction, () => getInitialState())
      .addCase(fetchApprovalInboxThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchApprovalInboxThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.inbox = action.payload.items || [];
        state.inboxMeta = action.payload.meta || state.inboxMeta;
      })
      .addCase(fetchApprovalInboxCountThunk.fulfilled, (state, action) => {
        state.inboxCount = action.payload || { total: 0, byEntityType: {} };
      })
      .addCase(fetchApprovalHistoryThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchApprovalHistoryThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.history = action.payload.items || [];
        state.historyMeta = action.payload.meta || state.historyMeta;
      })
      .addCase(fetchApprovalPoliciesThunk.pending, (state) => {
        state.policiesLoading = true;
      })
      .addCase(fetchApprovalPoliciesThunk.fulfilled, (state, action) => {
        state.policiesLoading = false;
        state.policies = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(saveApprovalPolicyThunk.pending, (state) => {
        state.saving = true;
      })
      .addCase(saveApprovalPolicyThunk.fulfilled, (state, action) => {
        state.saving = false;
        const saved = action.payload;
        const idx = state.policies.findIndex((p) => p.id === saved.id);
        if (idx >= 0) state.policies[idx] = saved;
        else state.policies.push(saved);
      })
      .addCase(deleteApprovalPolicyThunk.fulfilled, (state, action) => {
        state.policies = state.policies.filter((p) => p.id !== action.payload);
      })
      .addMatcher(
        (action) => action.type.startsWith('approvals/') && action.type.endsWith('/rejected'),
        (state, action) => {
          state.loading = false;
          state.policiesLoading = false;
          state.saving = false;
          state.error = action.payload?.message || action.error?.message || 'Approval request failed';
        }
      );
  },
});

export const { clearApprovalsError } = approvalsSlice.actions;
export default approvalsSlice.reducer;
