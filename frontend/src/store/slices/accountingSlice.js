import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_ACCOUNTS } from '@/dummyData/accounts';
import { SEED_JOURNAL_VOUCHERS, SEED_BANK_STATEMENTS } from '@/dummyData/accountingOps';
import { accountingService } from '@/services/accountingService';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';
import { approveBankMatchThunk } from '@/store/thunks/bankReconciliationThunks';

const getInitialState = () => ({
  accounts: SEED_ACCOUNTS,
  journalVouchers: SEED_JOURNAL_VOUCHERS,
  bankStatements: SEED_BANK_STATEMENTS,
  nextJournalSeq: 3,
  nextContraSeq: 3,
  loading: false,
  error: null,
});

export const saveAccountThunk = createAsyncThunk('accounting/saveAccount', async (acc) =>
  accountingService.saveAccount(acc)
);

export const saveJournalVoucherThunk = createAsyncThunk('accounting/saveJournal', async (jv, { getState }) => {
  const isContra = jv.voucherType === 'Contra';
  const seq = isContra ? getState().accounting.nextContraSeq : getState().accounting.nextJournalSeq;
  const prefix = isContra ? VOUCHER_PREFIXES.contra : VOUCHER_PREFIXES.journal;
  return accountingService.saveJournalVoucher({
    ...jv,
    voucherNumber: jv.voucherNumber || formatVoucherNumber(prefix, seq),
  });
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
  },
  extraReducers: (builder) => {
    builder
      .addCase(saveAccountThunk.fulfilled, (state, action) => {
        const idx = state.accounts.findIndex((a) => a.id === action.payload.id);
        if (idx >= 0) state.accounts[idx] = action.payload;
        else state.accounts.push(action.payload);
      })
      .addCase(saveJournalVoucherThunk.fulfilled, (state, action) => {
        state.journalVouchers.unshift(action.payload);
        if (action.payload.voucherType === 'Contra') state.nextContraSeq += 1;
        else state.nextJournalSeq += 1;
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

export const { updateBankRowMatch } = accountingSlice.actions;
export default accountingSlice.reducer;
