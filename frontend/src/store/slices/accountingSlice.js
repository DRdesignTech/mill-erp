import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_ACCOUNTS } from '@/dummyData/accounts';
import { SEED_JOURNAL_VOUCHERS, SEED_BANK_STATEMENTS } from '@/dummyData/accountingOps';
import { accountingService } from '@/services/accountingService';
import { resetDemoAction } from '@/store/actions';
import { approveBankMatchThunk } from '@/store/thunks/bankReconciliationThunks';
import {
  fetchAccountGroupsThunk,
  fetchAccountsThunk,
  fetchAccountDetailThunk,
  saveAccountThunk,
  fetchFinancialYearsThunk,
  createFinancialYearThunk,
  fetchAccountingSettingsThunk,
  updateLockDateThunk,
  fetchJournalEntriesThunk,
  fetchJournalDetailThunk,
  saveJournalVoucherThunk,
  reverseJournalEntryThunk,
  previewOpeningBalancesThunk,
  postOpeningBalancesThunk,
  fetchLedgerReportThunk,
  fetchPartyStatementThunk,
  fetchTrialBalanceThunk,
} from '@/store/thunks/accountingThunks';

const getInitialState = () => ({
  // Demo / M2+ fallback state preserved for BooksPage, BankStatementsPage, erpSelectors
  accounts: SEED_ACCOUNTS,
  journalVouchers: SEED_JOURNAL_VOUCHERS,
  bankStatements: SEED_BANK_STATEMENTS,
  nextJournalSeq: 3,
  nextContraSeq: 3,

  // M2 live backend state
  accountGroups: [],
  ledgerAccounts: [],
  selectedAccountDetail: null,
  financialYears: [],
  accountingSettings: null,
  journalEntries: [],
  journalMeta: { page: 1, pageSize: 25, total: 0 },
  selectedJournal: null,
  openingPreview: null,
  ledgerReport: null,
  ledgerReportMeta: { page: 1, pageSize: 50, total: 0 },
  trialBalance: null,

  loading: false,
  reportsLoading: false,
  openingLoading: false,
  error: null,
});

export const uploadBankStatementThunk = createAsyncThunk('accounting/uploadBankStatement', async (stmt) =>
  accountingService.uploadBankStatement(stmt)
);

const accountingSlice = createSlice({
  name: 'accounting',
  initialState: getInitialState(),
  reducers: {
    updateBankRowMatch(state, action) {
      const { statementId, rowId, patch } = action.payload;
      const stmt = state.bankStatements.find((s) => s.id === statementId);
      if (!stmt) return;
      const row = stmt.rows.find((r) => r.id === rowId);
      if (row) {
        Object.assign(row, patch);
      }
    },
    clearOpeningPreview(state) {
      state.openingPreview = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchAccountGroupsThunk.fulfilled, (state, action) => {
        state.accountGroups = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(fetchAccountsThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchAccountsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.ledgerAccounts = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(fetchAccountsThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchAccountDetailThunk.fulfilled, (state, action) => {
        state.selectedAccountDetail = action.payload || null;
      })
      .addCase(saveAccountThunk.fulfilled, (state, action) => {
        const saved = action.payload;
        if (!saved) return;
        const idx = state.ledgerAccounts.findIndex((a) => a.id === saved.id);
        if (idx >= 0) state.ledgerAccounts[idx] = saved;
        else state.ledgerAccounts.push(saved);
      })
      .addCase(fetchFinancialYearsThunk.fulfilled, (state, action) => {
        state.financialYears = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createFinancialYearThunk.fulfilled, (state, action) => {
        if (action.payload) {
          state.financialYears.push(action.payload);
        }
      })
      .addCase(fetchAccountingSettingsThunk.fulfilled, (state, action) => {
        state.accountingSettings = action.payload || null;
      })
      .addCase(updateLockDateThunk.fulfilled, (state, action) => {
        state.accountingSettings = action.payload || null;
      })
      .addCase(fetchJournalEntriesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchJournalEntriesThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.journalEntries = action.payload?.items || [];
        state.journalMeta = action.payload?.meta || { page: 1, pageSize: 25, total: 0 };
      })
      .addCase(fetchJournalEntriesThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchJournalDetailThunk.fulfilled, (state, action) => {
        state.selectedJournal = action.payload || null;
      })
      .addCase(saveJournalVoucherThunk.fulfilled, (state, action) => {
        if (action.payload) {
          state.journalEntries.unshift(action.payload);
          state.journalMeta.total = (state.journalMeta.total || 0) + 1;
        }
      })
      .addCase(reverseJournalEntryThunk.fulfilled, (state, action) => {
        const reversal = action.payload;
        if (!reversal) return;
        state.journalEntries.unshift(reversal);
        state.journalMeta.total = (state.journalMeta.total || 0) + 1;
        if (reversal.reversesEntryId) {
          const orig = state.journalEntries.find((e) => e.id === reversal.reversesEntryId);
          if (orig) {
            orig.isReversed = true;
            orig.reversedByEntryId = reversal.id;
            orig.reversedByEntryNumber = reversal.entryNumber;
          }
          if (state.selectedJournal?.id === reversal.reversesEntryId) {
            state.selectedJournal = {
              ...state.selectedJournal,
              isReversed: true,
              reversedByEntryId: reversal.id,
              reversedByEntryNumber: reversal.entryNumber,
            };
          }
        }
      })
      .addCase(previewOpeningBalancesThunk.pending, (state) => {
        state.openingLoading = true;
      })
      .addCase(previewOpeningBalancesThunk.fulfilled, (state, action) => {
        state.openingLoading = false;
        state.openingPreview = action.payload || null;
      })
      .addCase(previewOpeningBalancesThunk.rejected, (state) => {
        state.openingLoading = false;
      })
      .addCase(postOpeningBalancesThunk.pending, (state) => {
        state.openingLoading = true;
      })
      .addCase(postOpeningBalancesThunk.fulfilled, (state, action) => {
        state.openingLoading = false;
        if (state.accountingSettings && action.payload?.openingBalancesPostedAt) {
          state.accountingSettings.openingBalancesPostedAt = action.payload.openingBalancesPostedAt;
        }
      })
      .addCase(postOpeningBalancesThunk.rejected, (state) => {
        state.openingLoading = false;
      })
      .addCase(fetchLedgerReportThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchLedgerReportThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.ledgerReport = action.payload?.report || null;
        state.ledgerReportMeta = action.payload?.meta || { page: 1, pageSize: 50, total: 0 };
      })
      .addCase(fetchLedgerReportThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchPartyStatementThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchPartyStatementThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.ledgerReport = action.payload?.report || null;
        state.ledgerReportMeta = action.payload?.meta || { page: 1, pageSize: 50, total: 0 };
      })
      .addCase(fetchPartyStatementThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchTrialBalanceThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchTrialBalanceThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.trialBalance = action.payload || null;
      })
      .addCase(fetchTrialBalanceThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(uploadBankStatementThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(uploadBankStatementThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.bankStatements.unshift(action.payload);
      })
      .addCase(approveBankMatchThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(approveBankMatchThunk.fulfilled, (state, action) => {
        state.loading = false;
        const { statementId, rowId, patch } = action.payload;
        const stmt = state.bankStatements.find((s) => s.id === statementId);
        if (stmt) {
          const row = stmt.rows.find((r) => r.id === rowId);
          if (row) Object.assign(row, patch);
        }
      })
      .addCase(approveBankMatchThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export {
  fetchAccountGroupsThunk,
  fetchAccountsThunk,
  fetchAccountDetailThunk,
  saveAccountThunk,
  fetchFinancialYearsThunk,
  createFinancialYearThunk,
  fetchAccountingSettingsThunk,
  updateLockDateThunk,
  fetchJournalEntriesThunk,
  fetchJournalDetailThunk,
  saveJournalVoucherThunk,
  reverseJournalEntryThunk,
  previewOpeningBalancesThunk,
  postOpeningBalancesThunk,
  fetchLedgerReportThunk,
  fetchPartyStatementThunk,
  fetchTrialBalanceThunk,
};

export const { updateBankRowMatch, clearOpeningPreview } = accountingSlice.actions;
export default accountingSlice.reducer;
