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

// ---- M7 Year Closing & Reopen ----
export const closeFinancialYearThunk = createAsyncThunk(
  'accounting/closeFinancialYear',
  async ({ id, note }, { rejectWithValue }) => {
    try {
      return await accountingService.closeFinancialYear(id, note ? { note } : {});
    } catch (err) {
      return rejectError(err, 'Failed to close financial year', rejectWithValue);
    }
  }
);

export const reopenFinancialYearThunk = createAsyncThunk(
  'accounting/reopenFinancialYear',
  async ({ id, reason }, { rejectWithValue }) => {
    try {
      return await accountingService.reopenFinancialYear(id, reason);
    } catch (err) {
      return rejectError(err, 'Failed to reopen financial year', rejectWithValue);
    }
  }
);

// ---- M7 Books ----
export const fetchDayBookThunk = createAsyncThunk(
  'accounting/fetchDayBook',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getDayBook(params);
    } catch (err) {
      return rejectError(err, 'Failed to load Day Book', rejectWithValue);
    }
  }
);

export const fetchCashBookThunk = createAsyncThunk(
  'accounting/fetchCashBook',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getCashBook(params);
    } catch (err) {
      return rejectError(err, 'Failed to load Cash Book', rejectWithValue);
    }
  }
);

export const fetchBankBookThunk = createAsyncThunk(
  'accounting/fetchBankBook',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getBankBook(params);
    } catch (err) {
      return rejectError(err, 'Failed to load Bank Book', rejectWithValue);
    }
  }
);

export const fetchGeneralLedgerThunk = createAsyncThunk(
  'accounting/fetchGeneralLedger',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getGeneralLedger(params);
    } catch (err) {
      return rejectError(err, 'Failed to load General Ledger', rejectWithValue);
    }
  }
);

export const fetchAccountStatementThunk = createAsyncThunk(
  'accounting/fetchAccountStatement',
  async ({ accountId, ...params }, { rejectWithValue }) => {
    try {
      return await accountingService.getAccountStatement(accountId, params);
    } catch (err) {
      return rejectError(err, 'Failed to load Account Statement', rejectWithValue);
    }
  }
);

// ---- M7 Stock Valuation ----
export const suggestStockValuationThunk = createAsyncThunk(
  'accounting/suggestStockValuation',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.suggestStockValuation(params);
    } catch (err) {
      return rejectError(err, 'Failed to suggest stock valuation', rejectWithValue);
    }
  }
);

export const fetchStockValuationsThunk = createAsyncThunk(
  'accounting/fetchStockValuations',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.listStockValuations(params);
    } catch (err) {
      return rejectError(err, 'Failed to load stock valuations', rejectWithValue);
    }
  }
);

export const createStockValuationThunk = createAsyncThunk(
  'accounting/createStockValuation',
  async (payload, { rejectWithValue }) => {
    try {
      return await accountingService.createStockValuation(payload);
    } catch (err) {
      return rejectError(err, 'Failed to save stock valuation', rejectWithValue);
    }
  }
);

// ---- M7 Financial Statements ----
export const fetchProfitAndLossThunk = createAsyncThunk(
  'accounting/fetchProfitAndLoss',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getProfitAndLoss(params);
    } catch (err) {
      return rejectError(err, 'Failed to load Profit & Loss', rejectWithValue);
    }
  }
);

export const fetchProfitAndLossDrilldownThunk = createAsyncThunk(
  'accounting/fetchProfitAndLossDrilldown',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getProfitAndLossDrilldown(params);
    } catch (err) {
      return rejectError(err, 'Failed to load P&L drill-down', rejectWithValue);
    }
  }
);

export const fetchBalanceSheetThunk = createAsyncThunk(
  'accounting/fetchBalanceSheet',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getBalanceSheet(params);
    } catch (err) {
      return rejectError(err, 'Failed to load Balance Sheet', rejectWithValue);
    }
  }
);

// ---- M7 GST Reports ----
export const fetchGstSalesRegisterThunk = createAsyncThunk(
  'accounting/fetchGstSalesRegister',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getGstSalesRegister(params);
    } catch (err) {
      return rejectError(err, 'Failed to load GST Sales Register', rejectWithValue);
    }
  }
);

export const fetchGstPurchaseRegisterThunk = createAsyncThunk(
  'accounting/fetchGstPurchaseRegister',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getGstPurchaseRegister(params);
    } catch (err) {
      return rejectError(err, 'Failed to load GST Purchase Register', rejectWithValue);
    }
  }
);

export const fetchGstHsnSummaryThunk = createAsyncThunk(
  'accounting/fetchGstHsnSummary',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getGstHsnSummary(params);
    } catch (err) {
      return rejectError(err, 'Failed to load HSN Summary', rejectWithValue);
    }
  }
);

export const fetchGstSummaryThunk = createAsyncThunk(
  'accounting/fetchGstSummary',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await accountingService.getGstSummary(params);
    } catch (err) {
      return rejectError(err, 'Failed to load GST Summary', rejectWithValue);
    }
  }
);
