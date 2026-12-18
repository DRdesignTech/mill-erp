import { createSlice } from '@reduxjs/toolkit';
import { resetDemoAction } from '@/store/actions';
import {
  uploadBankStatementThunk,
  fetchBankStatementsThunk,
  fetchBankStatementDetailThunk,
  fetchBankStatementRowsThunk,
  fetchBankMatchesThunk,
  fetchReconciliationReportThunk,
  fetchReconciliationSummaryThunk,
  fetchBankTemplatesThunk,
  fetchBankAliasesThunk,
  commitBankStatementThunk,
  discardBankStatementThunk,
} from '@/store/thunks/bankReconciliationThunks';
import {
  fetchAccountGroupsThunk,
  fetchAccountsThunk,
  fetchAccountDetailThunk,
  saveAccountThunk,
  fetchFinancialYearsThunk,
  createFinancialYearThunk,
  closeFinancialYearThunk,
  reopenFinancialYearThunk,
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
  fetchDayBookThunk,
  fetchCashBookThunk,
  fetchBankBookThunk,
  fetchGeneralLedgerThunk,
  fetchAccountStatementThunk,
  suggestStockValuationThunk,
  fetchStockValuationsThunk,
  createStockValuationThunk,
  fetchProfitAndLossThunk,
  fetchProfitAndLossDrilldownThunk,
  fetchBalanceSheetThunk,
  fetchGstSalesRegisterThunk,
  fetchGstPurchaseRegisterThunk,
  fetchGstHsnSummaryThunk,
  fetchGstSummaryThunk,
} from '@/store/thunks/accountingThunks';

const getInitialState = () => ({
  // Compatibility arrays (populated dynamically; no dummy seeds)
  accounts: [],
  journalVouchers: [],
  bankStatements: [],
  bankStatementsMeta: { page: 1, pageSize: 25, total: 0 },
  selectedBankStatement: null,
  bankStatementRows: [],
  bankStatementRowsMeta: { page: 1, pageSize: 50, total: 0 },
  bankMatches: [],
  reconciliationReport: null,
  reconciliationSummary: null,
  bankTemplates: [],
  bankAliases: [],

  // M2 / M7 live backend state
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

  // M7 Books, Stock Valuation, Financial Statements & GST
  dayBook: null,
  dayBookMeta: { page: 1, pageSize: 50, total: 0 },
  cashBook: null,
  cashBookMeta: { page: 1, pageSize: 50, total: 0 },
  bankBook: null,
  bankBookMeta: { page: 1, pageSize: 50, total: 0 },
  generalLedger: null,
  accountStatement: null,
  accountStatementMeta: { page: 1, pageSize: 50, total: 0 },

  stockValuations: [],
  stockValuationSuggestion: null,
  profitAndLoss: null,
  pnlDrilldown: null,
  pnlDrilldownMeta: { page: 1, pageSize: 50, total: 0 },
  balanceSheet: null,

  gstSalesRegister: null,
  gstSalesRegisterMeta: { page: 1, pageSize: 50, total: 0 },
  gstPurchaseRegister: null,
  gstPurchaseRegisterMeta: { page: 1, pageSize: 50, total: 0 },
  gstHsnSummary: null,
  gstSummary: null,

  loading: false,
  reportsLoading: false,
  openingLoading: false,
  error: null,
});

const accountingSlice = createSlice({
  name: 'accounting',
  initialState: getInitialState(),
  reducers: {
    clearOpeningPreview(state) {
      state.openingPreview = null;
    },
    clearPnlDrilldown(state) {
      state.pnlDrilldown = null;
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
        const rows = Array.isArray(action.payload) ? action.payload : [];
        state.ledgerAccounts = rows;
        state.accounts = rows;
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
        state.accounts = state.ledgerAccounts;
      })
      .addCase(fetchFinancialYearsThunk.fulfilled, (state, action) => {
        state.financialYears = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createFinancialYearThunk.fulfilled, (state, action) => {
        if (action.payload) state.financialYears.push(action.payload);
      })
      .addCase(closeFinancialYearThunk.fulfilled, (state, action) => {
        const fy = action.payload?.financialYear || action.payload;
        if (!fy?.id) return;
        const idx = state.financialYears.findIndex((f) => f.id === fy.id);
        if (idx >= 0) state.financialYears[idx] = { ...state.financialYears[idx], ...fy, isClosed: true };
      })
      .addCase(reopenFinancialYearThunk.fulfilled, (state, action) => {
        const fy = action.payload?.financialYear || action.payload;
        if (!fy?.id) return;
        const idx = state.financialYears.findIndex((f) => f.id === fy.id);
        if (idx >= 0) state.financialYears[idx] = { ...state.financialYears[idx], ...fy, isClosed: false };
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
        state.journalVouchers = action.payload?.items || [];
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
          state.journalVouchers.unshift(action.payload);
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

      // M7 Books
      .addCase(fetchDayBookThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchDayBookThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.dayBook = action.payload?.report || null;
        state.dayBookMeta = action.payload?.meta || state.dayBookMeta;
      })
      .addCase(fetchDayBookThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchCashBookThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchCashBookThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.cashBook = action.payload?.report || null;
        state.cashBookMeta = action.payload?.meta || state.cashBookMeta;
      })
      .addCase(fetchCashBookThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchBankBookThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchBankBookThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.bankBook = action.payload?.report || null;
        state.bankBookMeta = action.payload?.meta || state.bankBookMeta;
      })
      .addCase(fetchBankBookThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchGeneralLedgerThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchGeneralLedgerThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.generalLedger = action.payload || null;
      })
      .addCase(fetchGeneralLedgerThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchAccountStatementThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchAccountStatementThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.accountStatement = action.payload?.report || null;
        state.accountStatementMeta = action.payload?.meta || state.accountStatementMeta;
      })
      .addCase(fetchAccountStatementThunk.rejected, (state) => {
        state.reportsLoading = false;
      })

      // M7 Stock Valuation
      .addCase(suggestStockValuationThunk.fulfilled, (state, action) => {
        state.stockValuationSuggestion = action.payload || null;
      })
      .addCase(fetchStockValuationsThunk.fulfilled, (state, action) => {
        state.stockValuations = action.payload?.items || [];
      })
      .addCase(createStockValuationThunk.fulfilled, (state, action) => {
        if (action.payload) state.stockValuations.unshift(action.payload);
      })

      // M7 Financial Statements
      .addCase(fetchProfitAndLossThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchProfitAndLossThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.profitAndLoss = action.payload || null;
      })
      .addCase(fetchProfitAndLossThunk.rejected, (state) => {
        state.reportsLoading = false;
      })
      .addCase(fetchProfitAndLossDrilldownThunk.fulfilled, (state, action) => {
        state.pnlDrilldown = action.payload?.report || null;
        state.pnlDrilldownMeta = action.payload?.meta || state.pnlDrilldownMeta;
      })
      .addCase(fetchBalanceSheetThunk.pending, (state) => {
        state.reportsLoading = true;
      })
      .addCase(fetchBalanceSheetThunk.fulfilled, (state, action) => {
        state.reportsLoading = false;
        state.balanceSheet = action.payload || null;
      })
      .addCase(fetchBalanceSheetThunk.rejected, (state) => {
        state.reportsLoading = false;
      })

      // M7 GST
      .addCase(fetchGstSalesRegisterThunk.fulfilled, (state, action) => {
        state.gstSalesRegister = action.payload?.report || null;
        state.gstSalesRegisterMeta = action.payload?.meta || state.gstSalesRegisterMeta;
      })
      .addCase(fetchGstPurchaseRegisterThunk.fulfilled, (state, action) => {
        state.gstPurchaseRegister = action.payload?.report || null;
        state.gstPurchaseRegisterMeta = action.payload?.meta || state.gstPurchaseRegisterMeta;
      })
      .addCase(fetchGstHsnSummaryThunk.fulfilled, (state, action) => {
        state.gstHsnSummary = action.payload || null;
      })
      .addCase(fetchGstSummaryThunk.fulfilled, (state, action) => {
        state.gstSummary = action.payload || null;
      })

      // M7 Bank Reconciliation
      .addCase(uploadBankStatementThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(uploadBankStatementThunk.fulfilled, (state, action) => {
        state.loading = false;
        if (action.payload) state.bankStatements.unshift(action.payload);
      })
      .addCase(uploadBankStatementThunk.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchBankStatementsThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchBankStatementsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.bankStatements = action.payload?.items || [];
        state.bankStatementsMeta = action.payload?.meta || state.bankStatementsMeta;
      })
      .addCase(fetchBankStatementsThunk.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchBankStatementDetailThunk.fulfilled, (state, action) => {
        state.selectedBankStatement = action.payload || null;
      })
      .addCase(fetchBankStatementRowsThunk.fulfilled, (state, action) => {
        state.bankStatementRows = action.payload?.items || [];
        state.bankStatementRowsMeta = action.payload?.meta || state.bankStatementRowsMeta;
      })
      .addCase(fetchBankMatchesThunk.fulfilled, (state, action) => {
        state.bankMatches = Array.isArray(action.payload) ? action.payload : action.payload?.items || [];
      })
      .addCase(commitBankStatementThunk.fulfilled, (state, action) => {
        if (action.payload && state.selectedBankStatement?.id === action.payload.id) {
          state.selectedBankStatement = { ...state.selectedBankStatement, ...action.payload };
        }
      })
      .addCase(discardBankStatementThunk.fulfilled, (state, action) => {
        if (action.payload && state.selectedBankStatement?.id === action.payload.id) {
          state.selectedBankStatement = { ...state.selectedBankStatement, ...action.payload };
        }
      })
      .addCase(fetchReconciliationReportThunk.fulfilled, (state, action) => {
        state.reconciliationReport = action.payload || null;
      })
      .addCase(fetchReconciliationSummaryThunk.fulfilled, (state, action) => {
        state.reconciliationSummary = action.payload || null;
      })
      .addCase(fetchBankTemplatesThunk.fulfilled, (state, action) => {
        state.bankTemplates = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(fetchBankAliasesThunk.fulfilled, (state, action) => {
        state.bankAliases = Array.isArray(action.payload) ? action.payload : [];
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
  closeFinancialYearThunk,
  reopenFinancialYearThunk,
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
  fetchDayBookThunk,
  fetchCashBookThunk,
  fetchBankBookThunk,
  fetchGeneralLedgerThunk,
  fetchAccountStatementThunk,
  suggestStockValuationThunk,
  fetchStockValuationsThunk,
  createStockValuationThunk,
  fetchProfitAndLossThunk,
  fetchProfitAndLossDrilldownThunk,
  fetchBalanceSheetThunk,
  fetchGstSalesRegisterThunk,
  fetchGstPurchaseRegisterThunk,
  fetchGstHsnSummaryThunk,
  fetchGstSummaryThunk,
};

export const { clearOpeningPreview, clearPnlDrilldown } = accountingSlice.actions;
export default accountingSlice.reducer;
