import { createAsyncThunk } from '@reduxjs/toolkit';
import * as salesFinanceService from '@/services/salesFinanceService';
import { extractErrorInfo } from '@/services/apiClient';
import { addActivityLog, pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
    status: err?.status || null,
  });
}

// =========================================================================
// SALES INVOICES
// =========================================================================

export const fetchSalesInvoicesThunk = createAsyncThunk(
  'salesFinance/fetchInvoices',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchSalesInvoices(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load sales invoices');
    }
  }
);

export const fetchSalesInvoiceByIdThunk = createAsyncThunk(
  'salesFinance/fetchInvoiceById',
  async (id, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchSalesInvoiceById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load invoice details');
    }
  }
);

export const saveSalesInvoiceThunk = createAsyncThunk(
  'salesFinance/saveInvoice',
  async ({ isEdit, id, idempotencyKey, submitAfterSave, comment, overrideCreditLimit, overrideReason, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      let saved = isEdit && id
        ? await salesFinanceService.updateSalesInvoice(id, payload)
        : await salesFinanceService.createSalesInvoice(payload, idempotencyKey);

      if (submitAfterSave && saved?.id) {
        saved = await salesFinanceService.submitSalesInvoice(saved.id, {
          comment,
          overrideCreditLimit,
          overrideReason,
        });
      }

      dispatch(addActivityLog({
        action: submitAfterSave ? 'Invoice Submitted' : isEdit ? 'Invoice Updated' : 'Invoice Saved',
        entity: 'sales_invoice',
        entityId: saved.id,
        details: `${saved.invoiceNumber} (${saved.status})`,
      }));
      dispatch(pushToast({
        type: 'success',
        title: submitAfterSave ? 'Invoice Submitted' : 'Invoice Saved',
        message: `${saved.invoiceNumber} (${saved.status})`,
      }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save sales invoice');
    }
  }
);

export const submitSalesInvoiceThunk = createAsyncThunk(
  'salesFinance/submitInvoice',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.submitSalesInvoice(id, payload);
      dispatch(pushToast({ type: 'success', title: 'Invoice Submitted', message: updated.invoiceNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit invoice');
    }
  }
);

export const approveSalesInvoiceThunk = createAsyncThunk(
  'salesFinance/approveInvoice',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.approveSalesInvoice(id, payload);
      dispatch(pushToast({ type: 'success', title: 'Invoice Approved', message: `${updated.invoiceNumber} posted to ledger.` }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve invoice');
    }
  }
);

export const rejectSalesInvoiceThunk = createAsyncThunk(
  'salesFinance/rejectInvoice',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.rejectSalesInvoice(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Invoice Rejected', message: updated.invoiceNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject invoice');
    }
  }
);

export const returnSalesInvoiceThunk = createAsyncThunk(
  'salesFinance/returnInvoice',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.returnSalesInvoice(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Returned for Changes', message: updated.invoiceNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to return invoice');
    }
  }
);

export const cancelInvoiceThunk = createAsyncThunk(
  'salesFinance/cancelInvoice',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.cancelSalesInvoice(id, { reason, reversalDate });
      dispatch(addActivityLog({ action: 'Invoice Cancelled', entity: 'sales_invoice', entityId: id, details: `${updated.invoiceNumber}: ${reason}` }));
      dispatch(pushToast({ type: 'info', title: 'Invoice Cancelled', message: `${updated.invoiceNumber} cancelled.` }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel invoice');
    }
  }
);

export const cloneSalesInvoiceThunk = createAsyncThunk(
  'salesFinance/cloneInvoice',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      const cloned = await salesFinanceService.cloneSalesInvoice(id);
      dispatch(pushToast({ type: 'success', title: 'Invoice Cloned', message: cloned.invoiceNumber }));
      return cloned;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to clone invoice');
    }
  }
);

// =========================================================================
// CUSTOMER RECEIPTS
// =========================================================================

export const fetchReceiptsThunk = createAsyncThunk(
  'salesFinance/fetchReceipts',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchReceipts(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load receipts');
    }
  }
);

export const fetchReceiptByIdThunk = createAsyncThunk(
  'salesFinance/fetchReceiptById',
  async (id, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchReceiptById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load receipt details');
    }
  }
);

export const saveReceiptThunk = createAsyncThunk(
  'salesFinance/saveReceipt',
  async ({ isEdit, id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await salesFinanceService.updateReceipt(id, payload)
        : await salesFinanceService.createReceipt(payload, idempotencyKey);
      dispatch(pushToast({ type: 'success', title: 'Receipt Saved', message: `${saved.receiptNumber} (${saved.status})` }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save receipt');
    }
  }
);

export const submitReceiptThunk = createAsyncThunk(
  'salesFinance/submitReceipt',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.submitReceipt(id, { comment });
      dispatch(pushToast({ type: 'success', title: 'Receipt Submitted', message: updated.receiptNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit receipt');
    }
  }
);

export const approveReceiptThunk = createAsyncThunk(
  'salesFinance/approveReceipt',
  async (arg, { dispatch, rejectWithValue }) => {
    const id = typeof arg === 'string' ? arg : arg.id;
    const body = typeof arg === 'object' ? { comment: arg.comment, expectedLevelNo: arg.expectedLevelNo } : {};
    try {
      const updated = await salesFinanceService.approveReceipt(id, body);
      dispatch(pushToast({ type: 'success', title: 'Receipt Approved', message: `${updated.receiptNumber} posted to ledger.` }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve receipt');
    }
  }
);

export const rejectReceiptThunk = createAsyncThunk(
  'salesFinance/rejectReceipt',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.rejectReceipt(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Receipt Rejected', message: updated.receiptNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject receipt');
    }
  }
);

export const cancelReceiptThunk = createAsyncThunk(
  'salesFinance/cancelReceipt',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.cancelReceipt(id, { reason, reversalDate });
      dispatch(pushToast({ type: 'info', title: 'Receipt Cancelled', message: updated.receiptNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel receipt');
    }
  }
);

export const allocateReceiptThunk = createAsyncThunk(
  'salesFinance/allocateReceipt',
  async ({ id, allocations }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.allocateReceipt(id, allocations);
      dispatch(pushToast({ type: 'success', title: 'Receipt Allocated', message: updated.receiptNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to allocate receipt');
    }
  }
);

export const deallocateReceiptThunk = createAsyncThunk(
  'salesFinance/deallocateReceipt',
  async ({ id, settlementId, reason }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.deallocateReceipt(id, { settlementId, reason });
      dispatch(pushToast({ type: 'info', title: 'Allocation Reversed', message: updated.receiptNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to deallocate receipt');
    }
  }
);

export const uploadReceiptAttachmentThunk = createAsyncThunk(
  'salesFinance/uploadReceiptAttachment',
  async ({ receiptId, file, kind }, { dispatch, rejectWithValue }) => {
    try {
      await salesFinanceService.uploadReceiptAttachment(receiptId, file, kind);
      const refreshed = await salesFinanceService.fetchReceiptById(receiptId);
      dispatch(pushToast({ type: 'success', title: 'Screenshot Uploaded', message: file.name }));
      return refreshed;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to upload screenshot');
    }
  }
);

export const deleteReceiptAttachmentThunk = createAsyncThunk(
  'salesFinance/deleteReceiptAttachment',
  async ({ receiptId, attId }, { dispatch, rejectWithValue }) => {
    try {
      await salesFinanceService.deleteReceiptAttachment(receiptId, attId);
      const refreshed = await salesFinanceService.fetchReceiptById(receiptId);
      dispatch(pushToast({ type: 'info', title: 'Attachment Removed', message: 'Proof removed.' }));
      return refreshed;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete attachment');
    }
  }
);

// =========================================================================
// VENDOR PAYMENTS & CUSTOMER REFUNDS
// =========================================================================

export const fetchPaymentsThunk = createAsyncThunk(
  'salesFinance/fetchPayments',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchPayments(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load payments');
    }
  }
);

export const fetchPaymentByIdThunk = createAsyncThunk(
  'salesFinance/fetchPaymentById',
  async (id, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchPaymentById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load payment details');
    }
  }
);

export const savePaymentThunk = createAsyncThunk(
  'salesFinance/savePayment',
  async ({ isEdit, id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await salesFinanceService.updatePayment(id, payload)
        : await salesFinanceService.createPayment(payload, idempotencyKey);
      dispatch(pushToast({ type: 'success', title: 'Payment Saved', message: `${saved.paymentNumber} (${saved.status})` }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save payment');
    }
  }
);

export const submitPaymentThunk = createAsyncThunk(
  'salesFinance/submitPayment',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.submitPayment(id, { comment });
      dispatch(pushToast({ type: 'success', title: 'Payment Submitted', message: updated.paymentNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit payment');
    }
  }
);

export const approvePaymentThunk = createAsyncThunk(
  'salesFinance/approvePayment',
  async (arg, { dispatch, rejectWithValue }) => {
    const id = typeof arg === 'string' ? arg : arg.id;
    const body = typeof arg === 'object' ? { comment: arg.comment, expectedLevelNo: arg.expectedLevelNo } : {};
    try {
      const updated = await salesFinanceService.approvePayment(id, body);
      dispatch(pushToast({ type: 'success', title: 'Payment Approved', message: `${updated.paymentNumber} posted.` }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve payment');
    }
  }
);

export const rejectPaymentThunk = createAsyncThunk(
  'salesFinance/rejectPayment',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.rejectPayment(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Payment Rejected', message: updated.paymentNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject payment');
    }
  }
);

export const cancelPaymentThunk = createAsyncThunk(
  'salesFinance/cancelPayment',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.cancelPayment(id, { reason, reversalDate });
      dispatch(pushToast({ type: 'info', title: 'Payment Cancelled', message: updated.paymentNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel payment');
    }
  }
);

export const allocatePaymentThunk = createAsyncThunk(
  'salesFinance/allocatePayment',
  async ({ id, allocations }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.allocatePayment(id, allocations);
      dispatch(pushToast({ type: 'success', title: 'Payment Allocated', message: updated.paymentNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to allocate payment');
    }
  }
);

// =========================================================================
// EXPENSES & CATEGORIES
// =========================================================================

export const fetchExpenseCategoriesThunk = createAsyncThunk(
  'salesFinance/fetchExpenseCategories',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchExpenseCategories(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load expense categories');
    }
  }
);

export const createExpenseCategoryThunk = createAsyncThunk(
  'salesFinance/createExpenseCategory',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const created = await salesFinanceService.createExpenseCategory(payload);
      dispatch(pushToast({ type: 'success', title: 'Category Created', message: created.name }));
      return created;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create expense category');
    }
  }
);

export const fetchExpensesThunk = createAsyncThunk(
  'salesFinance/fetchExpenses',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchExpenses(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load expenses');
    }
  }
);

export const saveExpenseThunk = createAsyncThunk(
  'salesFinance/saveExpense',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const created = await salesFinanceService.createExpense(payload, idempotencyKey);
      dispatch(pushToast({ type: 'success', title: 'Expense Recorded', message: `${created.expenseNumber} (${created.status})` }));
      return created;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save expense');
    }
  }
);

export const submitExpenseThunk = createAsyncThunk(
  'salesFinance/submitExpense',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.submitExpense(id, { comment });
      dispatch(pushToast({ type: 'success', title: 'Expense Submitted', message: updated.expenseNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit expense');
    }
  }
);

export const approveExpenseThunk = createAsyncThunk(
  'salesFinance/approveExpense',
  async (arg, { dispatch, rejectWithValue }) => {
    const id = typeof arg === 'string' ? arg : arg.id;
    const body = typeof arg === 'object' ? { comment: arg.comment, expectedLevelNo: arg.expectedLevelNo } : {};
    try {
      const updated = await salesFinanceService.approveExpense(id, body);
      dispatch(pushToast({ type: 'success', title: 'Expense Approved', message: `${updated.expenseNumber} posted.` }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve expense');
    }
  }
);

export const rejectExpenseThunk = createAsyncThunk(
  'salesFinance/rejectExpense',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.rejectExpense(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Expense Rejected', message: updated.expenseNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject expense');
    }
  }
);

export const cancelExpenseThunk = createAsyncThunk(
  'salesFinance/cancelExpense',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.cancelExpense(id, { reason, reversalDate });
      dispatch(pushToast({ type: 'info', title: 'Expense Cancelled', message: updated.expenseNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel expense');
    }
  }
);

// =========================================================================
// NOTES & SALES RETURNS
// =========================================================================

export const fetchNotesThunk = createAsyncThunk(
  'salesFinance/fetchNotes',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchNotes(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load credit/debit notes');
    }
  }
);

export const createNoteThunk = createAsyncThunk(
  'salesFinance/createNote',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const created = await salesFinanceService.createNote(payload, idempotencyKey);
      dispatch(pushToast({ type: 'success', title: 'Note Saved', message: `${created.noteNumber} (${created.status})` }));
      return created;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save credit/debit note');
    }
  }
);

export const submitNoteThunk = createAsyncThunk(
  'salesFinance/submitNote',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.submitNote(id, { comment });
      dispatch(pushToast({ type: 'success', title: 'Note Submitted', message: updated.noteNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit note');
    }
  }
);

export const approveNoteThunk = createAsyncThunk(
  'salesFinance/approveNote',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.approveNote(id, payload);
      dispatch(pushToast({ type: 'success', title: 'Note Approved', message: updated.noteNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve note');
    }
  }
);

export const rejectNoteThunk = createAsyncThunk(
  'salesFinance/rejectNote',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.rejectNote(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Note Rejected', message: updated.noteNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject note');
    }
  }
);

export const cancelNoteThunk = createAsyncThunk(
  'salesFinance/cancelNote',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.cancelNote(id, { reason, reversalDate });
      dispatch(pushToast({ type: 'info', title: 'Note Cancelled', message: updated.noteNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel note');
    }
  }
);

export const fetchSalesReturnsThunk = createAsyncThunk(
  'salesFinance/fetchSalesReturns',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchSalesReturns(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load sales returns');
    }
  }
);

export const createSalesReturnThunk = createAsyncThunk(
  'salesFinance/createSalesReturn',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const created = await salesFinanceService.createSalesReturn(payload, idempotencyKey);
      dispatch(pushToast({ type: 'success', title: 'Sales Return Saved', message: `${created.returnNumber} (${created.status})` }));
      return created;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create sales return');
    }
  }
);

export const submitSalesReturnThunk = createAsyncThunk(
  'salesFinance/submitSalesReturn',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.submitSalesReturn(id, { comment });
      dispatch(pushToast({ type: 'success', title: 'Sales Return Submitted', message: updated.returnNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit sales return');
    }
  }
);

export const approveSalesReturnThunk = createAsyncThunk(
  'salesFinance/approveSalesReturn',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.approveSalesReturn(id, payload);
      dispatch(pushToast({ type: 'success', title: 'Sales Return Approved', message: updated.returnNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve sales return');
    }
  }
);

export const rejectSalesReturnThunk = createAsyncThunk(
  'salesFinance/rejectSalesReturn',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.rejectSalesReturn(id, { comment, expectedLevelNo });
      dispatch(pushToast({ type: 'info', title: 'Sales Return Rejected', message: updated.returnNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject sales return');
    }
  }
);

export const cancelSalesReturnThunk = createAsyncThunk(
  'salesFinance/cancelSalesReturn',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.cancelSalesReturn(id, { reason, reversalDate });
      dispatch(pushToast({ type: 'info', title: 'Sales Return Cancelled', message: updated.returnNumber }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel sales return');
    }
  }
);

// =========================================================================
// FINANCE SETTINGS & OUTSTANDING
// =========================================================================

export const fetchPaymentModeRulesThunk = createAsyncThunk(
  'salesFinance/fetchPaymentModeRules',
  async (_, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchPaymentModeRules();
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load payment mode rules');
    }
  }
);

export const updatePaymentModeRulesThunk = createAsyncThunk(
  'salesFinance/updatePaymentModeRules',
  async (rules, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.updatePaymentModeRules(rules);
      dispatch(pushToast({ type: 'success', title: 'Payment Mode Rules Saved' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to update payment mode rules');
    }
  }
);

export const fetchFinanceCompanyProfileThunk = createAsyncThunk(
  'salesFinance/fetchCompanyProfile',
  async (_, { rejectWithValue }) => {
    try {
      return await salesFinanceService.fetchFinanceCompanyProfile();
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load company profile');
    }
  }
);

export const updateFinanceCompanyProfileThunk = createAsyncThunk(
  'salesFinance/updateCompanyProfile',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const updated = await salesFinanceService.updateFinanceCompanyProfile(payload);
      dispatch(pushToast({ type: 'success', title: 'Invoice & GST Profile Saved' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to update company profile');
    }
  }
);

export const runOverdueCheckThunk = createAsyncThunk(
  'salesFinance/runOverdueCheck',
  async (asOfDate, { dispatch, rejectWithValue }) => {
    try {
      const res = await salesFinanceService.runOverdueCheck(asOfDate);
      dispatch(pushToast({ type: 'success', title: 'Overdue Check Complete', message: 'Overdue statuses refreshed.' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to run overdue check');
    }
  }
);
