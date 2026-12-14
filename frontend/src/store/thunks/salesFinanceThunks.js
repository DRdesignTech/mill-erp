import { createAsyncThunk } from '@reduxjs/toolkit';
import { getActorMeta } from '@/store/thunks/actorHelper';
import { delay } from '@/services/apiClient';

export const cancelInvoiceThunk = createAsyncThunk(
  'salesFinance/cancelInvoice',
  async ({ id, reason }, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const invoice = getState().salesFinance.invoices.find((i) => i.id === id);
      const label = invoice?.invoiceNumber || 'Invoice';
      return {
        id,
        status: 'Cancelled',
        cancelReason: reason,
        metaFeedback: {
          activityLog: { ...actor, module: 'Sales Invoice', action: 'Cancelled', details: `Cancelled ${invoice?.invoiceNumber || id}: ${reason}` },
          toast: { type: 'info', title: 'Invoice Cancelled', message: `${label} cancelled & stock/ledger reversed.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to cancel invoice');
    }
  }
);

export const approveReceiptThunk = createAsyncThunk(
  'salesFinance/approveReceipt',
  async (id, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const receipt = getState().salesFinance.receipts.find((r) => r.id === id);
      const label = receipt?.receiptNumber || 'Receipt';
      return {
        id,
        status: 'Approved',
        approvedBy: actor.userId,
        approvedAt: new Date().toISOString(),
        metaFeedback: {
          activityLog: { ...actor, module: 'Receipt', action: 'Approved', details: `Approved receipt ${receipt?.receiptNumber || id}` },
          toast: { type: 'success', title: 'Receipt Approved', message: `${label} approved & customer balance updated.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to approve receipt');
    }
  }
);

export const cancelReceiptThunk = createAsyncThunk(
  'salesFinance/cancelReceipt',
  async ({ id, reason }, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const receipt = getState().salesFinance.receipts.find((r) => r.id === id);
      const label = receipt?.receiptNumber || 'Receipt';
      return {
        id,
        status: 'Cancelled',
        cancelReason: reason,
        metaFeedback: {
          activityLog: { ...actor, module: 'Receipt', action: 'Cancelled', details: `Cancelled ${receipt?.receiptNumber || id}: ${reason}` },
          toast: { type: 'info', title: 'Receipt Cancelled', message: `${label} cancelled.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to cancel receipt');
    }
  }
);

export const approvePaymentThunk = createAsyncThunk(
  'salesFinance/approvePayment',
  async (id, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const payment = getState().salesFinance.payments.find((p) => p.id === id);
      const label = payment?.voucherNumber || 'Payment';
      return {
        id,
        status: 'Approved',
        approvedBy: actor.userId,
        approvedAt: new Date().toISOString(),
        metaFeedback: {
          activityLog: { ...actor, module: 'Payment', action: 'Approved', details: `Approved payment ${payment?.voucherNumber || id}` },
          toast: { type: 'success', title: 'Payment Approved', message: `${label} approved.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to approve payment');
    }
  }
);

export const cancelPaymentThunk = createAsyncThunk(
  'salesFinance/cancelPayment',
  async ({ id, reason }, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const payment = getState().salesFinance.payments.find((p) => p.id === id);
      const label = payment?.voucherNumber || 'Payment';
      return {
        id,
        status: 'Cancelled',
        cancelReason: reason,
        metaFeedback: {
          activityLog: { ...actor, module: 'Payment', action: 'Cancelled', details: `Cancelled ${payment?.voucherNumber || id}: ${reason}` },
          toast: { type: 'info', title: 'Payment Cancelled', message: `${label} cancelled.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to cancel payment');
    }
  }
);

export const approveExpenseThunk = createAsyncThunk(
  'salesFinance/approveExpense',
  async (id, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const expense = getState().salesFinance.expenses.find((e) => e.id === id);
      const label = expense?.voucherNumber || 'Expense';
      return {
        id,
        status: 'Approved',
        approvedBy: actor.userId,
        metaFeedback: {
          activityLog: { ...actor, module: 'Expense', action: 'Approved', details: `Approved expense ${expense?.voucherNumber || id}` },
          toast: { type: 'success', title: 'Expense Approved', message: `${label} approved.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to approve expense');
    }
  }
);
