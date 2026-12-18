import { createSlice } from '@reduxjs/toolkit';
import { resetDemoAction } from '@/store/actions';
import {
  fetchSalesInvoicesThunk,
  fetchSalesInvoiceByIdThunk,
  saveSalesInvoiceThunk,
  submitSalesInvoiceThunk,
  approveSalesInvoiceThunk,
  rejectSalesInvoiceThunk,
  returnSalesInvoiceThunk,
  cancelInvoiceThunk,
  cloneSalesInvoiceThunk,
  fetchReceiptsThunk,
  fetchReceiptByIdThunk,
  saveReceiptThunk,
  submitReceiptThunk,
  approveReceiptThunk,
  rejectReceiptThunk,
  cancelReceiptThunk,
  allocateReceiptThunk,
  deallocateReceiptThunk,
  uploadReceiptAttachmentThunk,
  deleteReceiptAttachmentThunk,
  fetchPaymentsThunk,
  fetchPaymentByIdThunk,
  savePaymentThunk,
  submitPaymentThunk,
  approvePaymentThunk,
  rejectPaymentThunk,
  cancelPaymentThunk,
  allocatePaymentThunk,
  fetchExpenseCategoriesThunk,
  createExpenseCategoryThunk,
  fetchExpensesThunk,
  saveExpenseThunk,
  submitExpenseThunk,
  approveExpenseThunk,
  rejectExpenseThunk,
  cancelExpenseThunk,
  fetchNotesThunk,
  createNoteThunk,
  submitNoteThunk,
  approveNoteThunk,
  rejectNoteThunk,
  cancelNoteThunk,
  fetchSalesReturnsThunk,
  createSalesReturnThunk,
  submitSalesReturnThunk,
  approveSalesReturnThunk,
  rejectSalesReturnThunk,
  cancelSalesReturnThunk,
  fetchPaymentModeRulesThunk,
  updatePaymentModeRulesThunk,
  fetchFinanceCompanyProfileThunk,
  updateFinanceCompanyProfileThunk,
} from '@/store/thunks/salesFinanceThunks';

const getInitialState = () => ({
  invoices: [],
  invoicesMeta: { page: 1, pageSize: 25, total: 0 },
  selectedInvoice: null,

  receipts: [],
  receiptsMeta: { page: 1, pageSize: 25, total: 0 },
  selectedReceipt: null,

  payments: [],
  paymentsMeta: { page: 1, pageSize: 25, total: 0 },
  selectedPayment: null,

  expenseCategories: [],
  expenses: [],
  expensesMeta: { page: 1, pageSize: 25, total: 0 },

  notes: [],
  notesMeta: { page: 1, pageSize: 25, total: 0 },
  salesReturns: [],
  salesReturnsMeta: { page: 1, pageSize: 25, total: 0 },
  salesNotes: [],

  paymentModeRules: [],
  companyProfile: null,

  loading: false,
  saving: false,
  error: null,
});

function upsertById(list, item) {
  if (!item?.id) return;
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...item };
  } else {
    list.unshift(item);
  }
}

function rebuildCombinedSalesNotes(state) {
  state.salesNotes = [...state.salesReturns, ...state.notes];
}

const salesFinanceSlice = createSlice({
  name: 'salesFinance',
  initialState: getInitialState(),
  reducers: {
    clearSelectedInvoice(state) {
      state.selectedInvoice = null;
    },
    clearSelectedReceipt(state) {
      state.selectedReceipt = null;
    },
    clearSelectedPayment(state) {
      state.selectedPayment = null;
    },
    clearSalesFinanceError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(resetDemoAction, () => getInitialState())

      // Sales Invoices
      .addCase(fetchSalesInvoicesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchSalesInvoicesThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.invoices = action.payload.items || [];
        state.invoicesMeta = action.payload.meta || state.invoicesMeta;
      })
      .addCase(fetchSalesInvoicesThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchSalesInvoiceByIdThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchSalesInvoiceByIdThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedInvoice = action.payload || null;
        upsertById(state.invoices, action.payload);
      })
      .addCase(fetchSalesInvoiceByIdThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveSalesInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        state.selectedInvoice = action.payload;
        upsertById(state.invoices, action.payload);
      })
      .addCase(submitSalesInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        if (state.selectedInvoice?.id === action.payload?.id) state.selectedInvoice = action.payload;
        upsertById(state.invoices, action.payload);
      })
      .addCase(approveSalesInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        if (state.selectedInvoice?.id === action.payload?.id) state.selectedInvoice = action.payload;
        upsertById(state.invoices, action.payload);
      })
      .addCase(rejectSalesInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        if (state.selectedInvoice?.id === action.payload?.id) state.selectedInvoice = action.payload;
        upsertById(state.invoices, action.payload);
      })
      .addCase(returnSalesInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        if (state.selectedInvoice?.id === action.payload?.id) state.selectedInvoice = action.payload;
        upsertById(state.invoices, action.payload);
      })
      .addCase(cancelInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        if (state.selectedInvoice?.id === action.payload?.id) state.selectedInvoice = action.payload;
        upsertById(state.invoices, action.payload);
      })
      .addCase(cloneSalesInvoiceThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertById(state.invoices, action.payload);
      })

      // Customer Receipts
      .addCase(fetchReceiptsThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchReceiptsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.receipts = action.payload.items || [];
        state.receiptsMeta = action.payload.meta || state.receiptsMeta;
      })
      .addCase(fetchReceiptsThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchReceiptByIdThunk.fulfilled, (state, action) => {
        state.selectedReceipt = action.payload || null;
        upsertById(state.receipts, action.payload);
      })
      .addCase(saveReceiptThunk.fulfilled, (state, action) => {
        state.saving = false;
        state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(submitReceiptThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(approveReceiptThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(rejectReceiptThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(cancelReceiptThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(allocateReceiptThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(deallocateReceiptThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(uploadReceiptAttachmentThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })
      .addCase(deleteReceiptAttachmentThunk.fulfilled, (state, action) => {
        if (state.selectedReceipt?.id === action.payload?.id) state.selectedReceipt = action.payload;
        upsertById(state.receipts, action.payload);
      })

      // Payments
      .addCase(fetchPaymentsThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPaymentsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.payments = action.payload.items || [];
        state.paymentsMeta = action.payload.meta || state.paymentsMeta;
      })
      .addCase(fetchPaymentsThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchPaymentByIdThunk.fulfilled, (state, action) => {
        state.selectedPayment = action.payload || null;
        upsertById(state.payments, action.payload);
      })
      .addCase(savePaymentThunk.fulfilled, (state, action) => {
        state.selectedPayment = action.payload;
        upsertById(state.payments, action.payload);
      })
      .addCase(submitPaymentThunk.fulfilled, (state, action) => {
        upsertById(state.payments, action.payload);
      })
      .addCase(approvePaymentThunk.fulfilled, (state, action) => {
        upsertById(state.payments, action.payload);
      })
      .addCase(rejectPaymentThunk.fulfilled, (state, action) => {
        upsertById(state.payments, action.payload);
      })
      .addCase(cancelPaymentThunk.fulfilled, (state, action) => {
        upsertById(state.payments, action.payload);
      })
      .addCase(allocatePaymentThunk.fulfilled, (state, action) => {
        upsertById(state.payments, action.payload);
      })

      // Expenses & Categories
      .addCase(fetchExpenseCategoriesThunk.fulfilled, (state, action) => {
        state.expenseCategories = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createExpenseCategoryThunk.fulfilled, (state, action) => {
        if (action.payload) state.expenseCategories.push(action.payload);
      })
      .addCase(fetchExpensesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchExpensesThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.expenses = action.payload.items || [];
        state.expensesMeta = action.payload.meta || state.expensesMeta;
      })
      .addCase(fetchExpensesThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveExpenseThunk.fulfilled, (state, action) => {
        upsertById(state.expenses, action.payload);
      })
      .addCase(submitExpenseThunk.fulfilled, (state, action) => {
        upsertById(state.expenses, action.payload);
      })
      .addCase(approveExpenseThunk.fulfilled, (state, action) => {
        upsertById(state.expenses, action.payload);
      })
      .addCase(rejectExpenseThunk.fulfilled, (state, action) => {
        upsertById(state.expenses, action.payload);
      })
      .addCase(cancelExpenseThunk.fulfilled, (state, action) => {
        upsertById(state.expenses, action.payload);
      })

      // Notes & Sales Returns
      .addCase(fetchNotesThunk.fulfilled, (state, action) => {
        state.notes = action.payload.items || [];
        state.notesMeta = action.payload.meta || state.notesMeta;
        rebuildCombinedSalesNotes(state);
      })
      .addCase(createNoteThunk.fulfilled, (state, action) => {
        upsertById(state.notes, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(submitNoteThunk.fulfilled, (state, action) => {
        upsertById(state.notes, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(approveNoteThunk.fulfilled, (state, action) => {
        upsertById(state.notes, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(rejectNoteThunk.fulfilled, (state, action) => {
        upsertById(state.notes, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(cancelNoteThunk.fulfilled, (state, action) => {
        upsertById(state.notes, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(fetchSalesReturnsThunk.fulfilled, (state, action) => {
        state.salesReturns = action.payload.items || [];
        state.salesReturnsMeta = action.payload.meta || state.salesReturnsMeta;
        rebuildCombinedSalesNotes(state);
      })
      .addCase(createSalesReturnThunk.fulfilled, (state, action) => {
        upsertById(state.salesReturns, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(submitSalesReturnThunk.fulfilled, (state, action) => {
        upsertById(state.salesReturns, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(approveSalesReturnThunk.fulfilled, (state, action) => {
        upsertById(state.salesReturns, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(rejectSalesReturnThunk.fulfilled, (state, action) => {
        upsertById(state.salesReturns, action.payload);
        rebuildCombinedSalesNotes(state);
      })
      .addCase(cancelSalesReturnThunk.fulfilled, (state, action) => {
        upsertById(state.salesReturns, action.payload);
        rebuildCombinedSalesNotes(state);
      })

      // Finance Settings
      .addCase(fetchPaymentModeRulesThunk.fulfilled, (state, action) => {
        state.paymentModeRules = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(updatePaymentModeRulesThunk.fulfilled, (state, action) => {
        state.paymentModeRules = Array.isArray(action.payload) ? action.payload : state.paymentModeRules;
      })
      .addCase(fetchFinanceCompanyProfileThunk.fulfilled, (state, action) => {
        state.companyProfile = action.payload || null;
      })
      .addCase(updateFinanceCompanyProfileThunk.fulfilled, (state, action) => {
        state.companyProfile = action.payload || null;
      });
  },
});

export const {
  clearSelectedInvoice,
  clearSelectedReceipt,
  clearSelectedPayment,
  clearSalesFinanceError,
} = salesFinanceSlice.actions;

export default salesFinanceSlice.reducer;
