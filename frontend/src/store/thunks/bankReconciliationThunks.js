import { createAsyncThunk } from '@reduxjs/toolkit';
import { bankService } from '@/services/bankService';
import { extractErrorInfo } from '@/services/apiClient';
import { pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
    status: err?.status || null,
  });
}

export const uploadBankStatementThunk = createAsyncThunk(
  'bank/uploadStatement',
  async ({ file, companyBankAccountId, templateId, pdfPassword }, { dispatch, rejectWithValue }) => {
    try {
      const created = await bankService.uploadStatement({ file, companyBankAccountId, templateId, pdfPassword });
      dispatch(pushToast({ type: 'success', title: 'Bank Statement Uploaded', message: `${file.name} queued for extraction.` }));
      return created;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to upload bank statement');
    }
  }
);

export const fetchBankStatementsThunk = createAsyncThunk(
  'bank/fetchStatements',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await bankService.listStatements(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load bank statements');
    }
  }
);

export const fetchBankStatementDetailThunk = createAsyncThunk(
  'bank/fetchStatementDetail',
  async (id, { rejectWithValue }) => {
    try {
      return await bankService.getStatement(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load bank statement');
    }
  }
);

export const fetchBankStatementRowsThunk = createAsyncThunk(
  'bank/fetchStatementRows',
  async ({ id, ...params }, { rejectWithValue }) => {
    try {
      return await bankService.listStatementRows(id, params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load statement rows');
    }
  }
);

export const reprocessBankStatementThunk = createAsyncThunk(
  'bank/reprocessStatement',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.reprocessStatement(id, payload);
      dispatch(pushToast({ type: 'success', title: 'Statement Reprocessed' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reprocess statement');
    }
  }
);

export const runBankMatchingThunk = createAsyncThunk(
  'bank/runMatching',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.runMatching(id);
      dispatch(pushToast({ type: 'success', title: 'Auto-Matching Complete' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to run auto-matching');
    }
  }
);

export const fetchBankMatchesThunk = createAsyncThunk(
  'bank/fetchMatches',
  async ({ id, ...params }, { rejectWithValue }) => {
    try {
      return await bankService.listMatches(id, params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load bank matches');
    }
  }
);

export const commitBankStatementThunk = createAsyncThunk(
  'bank/commitStatement',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.commitStatement(id);
      dispatch(pushToast({ type: 'success', title: 'Statement Committed', message: 'Reconciliation finalized.' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to commit statement');
    }
  }
);

export const discardBankStatementThunk = createAsyncThunk(
  'bank/discardStatement',
  async ({ id, reason }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.discardStatement(id, reason);
      dispatch(pushToast({ type: 'info', title: 'Statement Discarded' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to discard statement');
    }
  }
);

export const editBankRowThunk = createAsyncThunk(
  'bank/editRow',
  async ({ rowId, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.editRow(rowId, payload);
      dispatch(pushToast({ type: 'success', title: 'Row Updated' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to edit row');
    }
  }
);

export const ignoreBankRowThunk = createAsyncThunk(
  'bank/ignoreRow',
  async ({ rowId, reason }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.ignoreRow(rowId, reason);
      dispatch(pushToast({ type: 'info', title: 'Row Marked Ignored' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to ignore row');
    }
  }
);

export const createVoucherFromBankRowThunk = createAsyncThunk(
  'bank/createVoucherFromRow',
  async ({ rowId, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.createVoucherFromRow(rowId, payload);
      dispatch(pushToast({ type: 'success', title: 'Voucher Created & Matched' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create voucher from bank row');
    }
  }
);

export const manualBankMatchThunk = createAsyncThunk(
  'bank/manualMatch',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.manualMatch(payload);
      dispatch(pushToast({ type: 'success', title: 'Manual Match Created & Approved' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create manual match');
    }
  }
);

export const approveBankMatchThunk = createAsyncThunk(
  'bank/approveMatch',
  async (arg, { dispatch, rejectWithValue }) => {
    const matchId = typeof arg === 'string' ? arg : arg.matchId || arg.id;
    try {
      const res = await bankService.approveMatch(matchId);
      dispatch(pushToast({ type: 'success', title: 'Match Approved', message: 'Ledger item marked bank reconciled.' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve bank match');
    }
  }
);

export const rejectBankMatchThunk = createAsyncThunk(
  'bank/rejectMatch',
  async ({ matchId, reason }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.rejectMatch(matchId, reason);
      dispatch(pushToast({ type: 'info', title: 'Suggested Match Rejected' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject match');
    }
  }
);

export const unmatchBankMatchThunk = createAsyncThunk(
  'bank/unmatch',
  async ({ matchId, reason }, { dispatch, rejectWithValue }) => {
    try {
      const res = await bankService.unmatch(matchId, reason);
      dispatch(pushToast({ type: 'info', title: 'Unmatched', message: 'Reconciliation reversed.' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to unmatch');
    }
  }
);

export const fetchReconciliationReportThunk = createAsyncThunk(
  'bank/fetchReconciliationReport',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await bankService.getReconciliationReport(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load reconciliation report');
    }
  }
);

export const fetchReconciliationSummaryThunk = createAsyncThunk(
  'bank/fetchReconciliationSummary',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await bankService.getReconciliationSummary(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load reconciliation summary');
    }
  }
);

export const fetchBankTemplatesThunk = createAsyncThunk(
  'bank/fetchTemplates',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await bankService.listTemplates(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load bank templates');
    }
  }
);

export const fetchBankAliasesThunk = createAsyncThunk(
  'bank/fetchAliases',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await bankService.listAliases(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load bank party aliases');
    }
  }
);
