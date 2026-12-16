import { createAsyncThunk } from '@reduxjs/toolkit';
import * as approvalService from '@/services/approvalService';
import { extractErrorInfo } from '@/services/apiClient';
import { pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
  });
}

export const fetchApprovalInboxThunk = createAsyncThunk(
  'approvals/fetchInbox',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await approvalService.fetchApprovalInbox(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load approvals inbox');
    }
  }
);

export const fetchApprovalInboxCountThunk = createAsyncThunk(
  'approvals/fetchInboxCount',
  async (_, { rejectWithValue }) => {
    try {
      return await approvalService.fetchApprovalInboxCount();
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load inbox count');
    }
  }
);

export const fetchApprovalHistoryThunk = createAsyncThunk(
  'approvals/fetchHistory',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await approvalService.fetchApprovalHistory(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load approval history');
    }
  }
);

export const fetchApprovalPoliciesThunk = createAsyncThunk(
  'approvals/fetchPolicies',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await approvalService.fetchApprovalPolicies(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load approval policies');
    }
  }
);

export const saveApprovalPolicyThunk = createAsyncThunk(
  'approvals/savePolicy',
  async ({ isEdit, id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await approvalService.updateApprovalPolicy(id, payload)
        : await approvalService.createApprovalPolicy(payload);
      dispatch(pushToast({
        title: isEdit ? 'Approval policy updated' : 'Approval policy created',
        message: saved.name,
        variant: 'success',
      }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save approval policy');
    }
  }
);

export const deleteApprovalPolicyThunk = createAsyncThunk(
  'approvals/deletePolicy',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      await approvalService.deleteApprovalPolicy(id);
      dispatch(pushToast({ title: 'Approval policy deleted', variant: 'info' }));
      return id;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete approval policy');
    }
  }
);
