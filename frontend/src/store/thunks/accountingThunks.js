import { createAsyncThunk } from '@reduxjs/toolkit';
import { accountingService } from '@/services/accountingService';
import { extractErrorInfo } from '@/services/apiClient';

function rejectError(err, fallback, rejectWithValue) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
  });
}

// ---- Chart of Accounts ----
export const fetchAccountGroupsThunk = createAsyncThunk(
  'accounting/fetchGroups',
  async (_, { rejectWithValue }) => {
    try {
      return await accountingService.listAccountGroups();
    } catch (err) {
      return rejectError(err, 'Failed to load account groups', rejectWithValue);
    }
  }
);

export const fetchAccountsThunk = createAsyncThunk(
  'accounting/fetchAccounts',
  async (params = {}, { rejectWithValue }) => {
    try {
      const res = await accountingService.listAccounts(params);
      return res.items;
    } catch (err) {
      return rejectError(err, 'Failed to load ledger accounts', rejectWithValue);
    }
  }
);

export const fetchAccountDetailThunk = createAsyncThunk(
  'accounting/fetchAccountDetail',
  async (id, { rejectWithValue }) => {
    try {
      return await accountingService.getAccount(id);
    } catch (err) {
      return rejectError(err, 'Failed to load account balance', rejectWithValue);
    }
  }
);

export const saveAccountThunk = createAsyncThunk(
  'accounting/saveAccount',
  async (account, { rejectWithValue }) => {
    try {
      return await accountingService.saveAccount(account);
    } catch (err) {
      return rejectError(err, 'Failed to save ledger account', rejectWithValue);
    }
  }
);

// ---- Financial Years & Lock Date ----
export const fetchFinancialYearsThunk = createAsyncThunk(
  'accounting/fetchFinancialYears',
  async (_, { rejectWithValue }) => {
    try {
      return await accountingService.listFinancialYears();
    } catch (err) {
      return rejectError(err, 'Failed to load financial years', rejectWithValue);
    }
  }
);

export const createFinancialYearThunk = createAsyncThunk(
  'accounting/createFinancialYear',
  async (payload = {}, { rejectWithValue }) => {
    try {
      return await accountingService.createFinancialYear(payload);
    } catch (err) {
      return rejectError(err, 'Failed to create financial year', rejectWithValue);
    }
  }
);

export const fetchAccountingSettingsThunk = createAsyncThunk(
  'accounting/fetchAccountingSettings',
  async (_, { rejectWithValue }) => {
    try {
      return await accountingService.getAccountingSettings();
    } catch (err) {
      return rejectError(err, 'Failed to load accounting settings', rejectWithValue);
    }
  }
);

export const updateLockDateThunk = createAsyncThunk(
  'accounting/updateLockDate',
  async (lockDate, { rejectWithValue }) => {
    try {
      return await accountingService.updateLockDate(lockDate);
    } catch (err) {
      return rejectError(err, 'Failed to update lock date', rejectWithValue);
    }
  }
);

// ---- Journal & Contra Vouchers ----
export const fetchJournalEntriesThunk = createAsyncThunk(
  'accounting/fetchJournalEntries',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.listJournalEntries(params);
    } catch (err) {
      return rejectError(err, 'Failed to load journal entries', rejectWithValue);
    }
  }
);

export const fetchJournalDetailThunk = createAsyncThunk(
  'accounting/fetchJournalDetail',
  async (id, { rejectWithValue }) => {
    try {
      return await accountingService.getJournalEntry(id);
    } catch (err) {
      return rejectError(err, 'Failed to load journal entry detail', rejectWithValue);
    }
  }
);

export const saveJournalVoucherThunk = createAsyncThunk(
  'accounting/saveJournal',
  async (payload, { rejectWithValue }) => {
    try {
      return await accountingService.createJournalEntry(payload);
    } catch (err) {
      return rejectError(err, 'Failed to post journal entry', rejectWithValue);
    }
  }
);

export const reverseJournalEntryThunk = createAsyncThunk(
  'accounting/reverseJournal',
  async ({ id, reversalDate, reason }, { rejectWithValue }) => {
    try {
      return await accountingService.reverseJournalEntry(id, { reversalDate, reason });
    } catch (err) {
      return rejectError(err, 'Failed to reverse journal entry', rejectWithValue);
    }
  }
);

// ---- Opening Balances ----
export const previewOpeningBalancesThunk = createAsyncThunk(
  'accounting/previewOpeningBalances',
  async (payload = {}, { rejectWithValue }) => {
    try {
      return await accountingService.previewOpeningBalances(payload);
    } catch (err) {
      return rejectError(err, 'Failed to preview opening balances', rejectWithValue);
    }
  }
);

export const postOpeningBalancesThunk = createAsyncThunk(
  'accounting/postOpeningBalances',
  async (payload = {}, { rejectWithValue }) => {
    try {
      return await accountingService.postOpeningBalances(payload);
    } catch (err) {
      return rejectError(err, 'Failed to post opening balances', rejectWithValue);
    }
  }
);

// ---- Reports ----
export const fetchLedgerReportThunk = createAsyncThunk(
  'accounting/fetchLedgerReport',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getAccountLedgerReport(params);
    } catch (err) {
      return rejectError(err, 'Failed to load account ledger report', rejectWithValue);
    }
  }
);

export const fetchPartyStatementThunk = createAsyncThunk(
  'accounting/fetchPartyStatement',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getPartyStatementReport(params);
    } catch (err) {
      return rejectError(err, 'Failed to load party statement', rejectWithValue);
    }
  }
);

export const fetchTrialBalanceThunk = createAsyncThunk(
  'accounting/fetchTrialBalance',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getTrialBalanceReport(params);
    } catch (err) {
      return rejectError(err, 'Failed to load trial balance', rejectWithValue);
    }
  }
);
