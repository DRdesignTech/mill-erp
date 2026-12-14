import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_INVOICES, SEED_SALES_NOTES } from '@/dummyData/invoices';
import { SEED_RECEIPTS } from '@/dummyData/receipts';
import { SEED_PAYMENTS, SEED_EXPENSES } from '@/dummyData/paymentsExpenses';
import { salesFinanceService } from '@/services/salesFinanceService';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';
import {
  cancelInvoiceThunk,
  approveReceiptThunk,
  cancelReceiptThunk,
  approvePaymentThunk,
  cancelPaymentThunk,
  approveExpenseThunk,
} from '@/store/thunks/salesFinanceThunks';
import { approveBankMatchThunk } from '@/store/thunks/bankReconciliationThunks';

const getInitialState = () => ({
  invoices: SEED_INVOICES,
  salesNotes: SEED_SALES_NOTES,
  receipts: SEED_RECEIPTS,
  payments: SEED_PAYMENTS,
  expenses: SEED_EXPENSES,
  nextInvoiceSeq: SEED_INVOICES.length + 1,
  nextReceiptSeq: SEED_RECEIPTS.length + 1,
  nextPaymentSeq: SEED_PAYMENTS.length + 1,
  nextExpenseSeq: SEED_EXPENSES.length + 1,
  nextNoteSeq: 5,
  loading: false,
  error: null,
});

export const saveInvoiceThunk = createAsyncThunk('salesFinance/saveInvoice', async (inv, { getState }) => {
  const seq = getState().salesFinance.nextInvoiceSeq;
  return salesFinanceService.saveInvoice({
    ...inv,
    invoiceNumber: inv.invoiceNumber || formatVoucherNumber(VOUCHER_PREFIXES.invoice, seq),
  });
});

export const saveSalesNoteThunk = createAsyncThunk('salesFinance/saveSalesNote', async (note, { getState }) => {
  const seq = getState().salesFinance.nextNoteSeq;
  const prefix =
    note.noteType === 'Debit Note'
      ? VOUCHER_PREFIXES.debitNote
      : note.noteType === 'Credit Note'
      ? VOUCHER_PREFIXES.creditNote
      : VOUCHER_PREFIXES.salesReturn;
  return salesFinanceService.saveSalesNote({
    ...note,
    noteNumber: note.noteNumber || formatVoucherNumber(prefix, seq),
  });
});

export const saveReceiptThunk = createAsyncThunk('salesFinance/saveReceipt', async (rct, { getState }) => {
  const seq = getState().salesFinance.nextReceiptSeq;
  return salesFinanceService.saveReceipt({
    ...rct,
    receiptNumber: rct.receiptNumber || formatVoucherNumber(VOUCHER_PREFIXES.receipt, seq),
  });
});

export const savePaymentThunk = createAsyncThunk('salesFinance/savePayment', async (pay, { getState }) => {
  const seq = getState().salesFinance.nextPaymentSeq;
  return salesFinanceService.savePayment({
    ...pay,
    voucherNumber: pay.voucherNumber || formatVoucherNumber(VOUCHER_PREFIXES.payment, seq),
  });
});

export const saveExpenseThunk = createAsyncThunk('salesFinance/saveExpense', async (exp, { getState }) => {
  const seq = getState().salesFinance.nextExpenseSeq;
  return salesFinanceService.saveExpense({
    ...exp,
    voucherNumber: exp.voucherNumber || formatVoucherNumber(VOUCHER_PREFIXES.expense, seq),
  });
});

function recomputeInvoiceStatus(state, invoiceId) {
  if (!invoiceId) return;
  const inv = state.invoices.find((i) => i.id === invoiceId);
  if (!inv || inv.status === 'Draft' || inv.status === 'Cancelled') return;
  const paid = state.receipts
    .filter((r) => r.invoiceId === invoiceId && r.status === 'Approved')
    .reduce((sum, r) => sum + (Number(r.amountPaise) || 0), 0);
  if (paid >= inv.grandTotalPaise) inv.status = 'Paid';
  else if (paid > 0) inv.status = 'Partially Paid';
  else inv.status = 'Issued';
}

const salesFinanceSlice = createSlice({
  name: 'salesFinance',
  initialState: getInitialState(),
  reducers: {
    updateInvoiceStatus(state, action) {
      const { id, status, cancelReason, approvedBy } = action.payload;
      const inv = state.invoices.find((i) => i.id === id);
      if (inv) {
        inv.status = status;
        if (cancelReason !== undefined) inv.cancelReason = cancelReason;
        if (approvedBy) inv.approvedBy = approvedBy;
      }
    },
    updateReceiptStatus(state, action) {
      const { id, status, approvedBy, approvedAt, cancelReason, reconciled } = action.payload;
      const rct = state.receipts.find((r) => r.id === id);
      if (rct) {
        if (status !== undefined) rct.status = status;
        if (approvedBy) rct.approvedBy = approvedBy;
        if (approvedAt) rct.approvedAt = approvedAt;
        if (cancelReason !== undefined) rct.cancelReason = cancelReason;
        if (reconciled !== undefined) rct.reconciled = reconciled;
        recomputeInvoiceStatus(state, rct.invoiceId);
      }
    },
    updatePaymentStatus(state, action) {
      const { id, status, approvedBy, approvedAt, cancelReason, reconciled } = action.payload;
      const pay = state.payments.find((p) => p.id === id);
      if (pay) {
        if (status !== undefined) pay.status = status;
        if (approvedBy) pay.approvedBy = approvedBy;
        if (approvedAt) pay.approvedAt = approvedAt;
        if (cancelReason !== undefined) pay.cancelReason = cancelReason;
        if (reconciled !== undefined) pay.reconciled = reconciled;
      }
    },
    updateExpenseStatus(state, action) {
      const { id, status, approvedBy, cancelReason } = action.payload;
      const exp = state.expenses.find((e) => e.id === id);
      if (exp) {
        exp.status = status;
        if (approvedBy) exp.approvedBy = approvedBy;
        if (cancelReason !== undefined) exp.cancelReason = cancelReason;
      }
    },
    syncInvoiceStatusForReceipt(state, action) {
      recomputeInvoiceStatus(state, action.payload);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(saveInvoiceThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveInvoiceThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.invoices.findIndex((i) => i.id === action.payload.id);
        if (idx >= 0) {
          state.invoices[idx] = action.payload;
        } else {
          state.invoices.unshift(action.payload);
          state.nextInvoiceSeq += 1;
        }
        recomputeInvoiceStatus(state, action.payload.id);
      })
      .addCase(saveSalesNoteThunk.fulfilled, (state, action) => {
        state.salesNotes.unshift(action.payload);
        state.nextNoteSeq += 1;
      })
      .addCase(saveReceiptThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveReceiptThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.receipts.findIndex((r) => r.id === action.payload.id);
        if (idx >= 0) {
          state.receipts[idx] = action.payload;
        } else {
          state.receipts.unshift(action.payload);
          state.nextReceiptSeq += 1;
        }
        recomputeInvoiceStatus(state, action.payload.invoiceId);
      })
      .addCase(savePaymentThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(savePaymentThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.payments.findIndex((p) => p.id === action.payload.id);
        if (idx >= 0) {
          state.payments[idx] = action.payload;
        } else {
          state.payments.unshift(action.payload);
          state.nextPaymentSeq += 1;
        }
      })
      .addCase(saveExpenseThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveExpenseThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.expenses.findIndex((e) => e.id === action.payload.id);
        if (idx >= 0) {
          state.expenses[idx] = action.payload;
        } else {
          state.expenses.unshift(action.payload);
          state.nextExpenseSeq += 1;
        }
      })
      .addCase(cancelInvoiceThunk.fulfilled, (state, action) => {
        const { id, status, cancelReason } = action.payload;
        const inv = state.invoices.find((i) => i.id === id);
        if (inv) {
          inv.status = status;
          inv.cancelReason = cancelReason;
        }
      })
      .addCase(approveReceiptThunk.fulfilled, (state, action) => {
        const { id, status, approvedBy, approvedAt } = action.payload;
        const rct = state.receipts.find((r) => r.id === id);
        if (rct) {
          rct.status = status;
          rct.approvedBy = approvedBy;
          rct.approvedAt = approvedAt;
          recomputeInvoiceStatus(state, rct.invoiceId);
        }
      })
      .addCase(cancelReceiptThunk.fulfilled, (state, action) => {
        const { id, status, cancelReason } = action.payload;
        const rct = state.receipts.find((r) => r.id === id);
        if (rct) {
          rct.status = status;
          rct.cancelReason = cancelReason;
          recomputeInvoiceStatus(state, rct.invoiceId);
        }
      })
      .addCase(approvePaymentThunk.fulfilled, (state, action) => {
        const { id, status, approvedBy, approvedAt } = action.payload;
        const pay = state.payments.find((p) => p.id === id);
        if (pay) {
          pay.status = status;
          pay.approvedBy = approvedBy;
          pay.approvedAt = approvedAt;
        }
      })
      .addCase(cancelPaymentThunk.fulfilled, (state, action) => {
        const { id, status, cancelReason } = action.payload;
        const pay = state.payments.find((p) => p.id === id);
        if (pay) {
          pay.status = status;
          pay.cancelReason = cancelReason;
        }
      })
      .addCase(approveExpenseThunk.fulfilled, (state, action) => {
        const { id, status, approvedBy } = action.payload;
        const exp = state.expenses.find((e) => e.id === id);
        if (exp) {
          exp.status = status;
          exp.approvedBy = approvedBy;
        }
      })
      .addCase(approveBankMatchThunk.fulfilled, (state, action) => {
        const { matchedType, matchedId } = action.payload;
        if (matchedType === 'Receipt') {
          const rct = state.receipts.find((r) => r.id === matchedId);
          if (rct) rct.reconciled = true;
        } else if (matchedType === 'Payment') {
          const pay = state.payments.find((p) => p.id === matchedId);
          if (pay) pay.reconciled = true;
        }
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export const {
  updateInvoiceStatus,
  updateReceiptStatus,
  updatePaymentStatus,
  updateExpenseStatus,
  syncInvoiceStatusForReceipt,
} = salesFinanceSlice.actions;

export default salesFinanceSlice.reducer;
