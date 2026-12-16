import { createAsyncThunk } from '@reduxjs/toolkit';
import * as purchaseService from '@/services/purchaseService';
import { extractErrorInfo } from '@/services/apiClient';
import { addActivityLog, pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
    status: err?.status || null,
  });
}

export const calculatePurchaseTotalsThunk = createAsyncThunk(
  'purchases/calculateTotals',
  async (payload, { rejectWithValue }) => {
    try {
      return await purchaseService.calculatePurchaseTotals(payload);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to calculate totals');
    }
  }
);

export const fetchPurchaseSummaryThunk = createAsyncThunk(
  'purchases/fetchSummary',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchPurchaseSummary(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchase summary');
    }
  }
);

export const fetchPurchasesThunk = createAsyncThunk(
  'purchases/fetchList',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchPurchases(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchases');
    }
  }
);

export const fetchPurchaseByIdThunk = createAsyncThunk(
  'purchases/fetchById',
  async (id, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchPurchaseById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchase details');
    }
  }
);

export const savePurchaseThunk = createAsyncThunk(
  'purchases/savePurchase',
  async ({ isEdit, id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await purchaseService.updatePurchase(id, payload)
        : await purchaseService.createPurchase(payload, idempotencyKey);

      dispatch(addActivityLog({
        action: isEdit ? 'Purchase Updated' : 'Purchase Created',
        entity: 'purchase',
        entityId: saved.id,
        details: `${saved.voucherNumber} saved (${saved.status})`,
      }));
      dispatch(pushToast({
        title: isEdit ? 'Purchase updated' : 'Purchase saved as draft',
        message: saved.voucherNumber,
        variant: 'success',
      }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save purchase');
    }
  }
);

export const submitPurchaseThunk = createAsyncThunk(
  'purchases/submit',
  async ({ id, comment, confirmDuplicate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.submitPurchase(id, { comment, confirmDuplicate });
      dispatch(addActivityLog({
        action: 'Purchase Submitted',
        entity: 'purchase',
        entityId: updated.id,
        details: `${updated.voucherNumber} submitted for approval`,
      }));
      dispatch(pushToast({
        title: 'Submitted for approval',
        message: updated.voucherNumber,
        variant: 'success',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit purchase');
    }
  }
);

export const approvePurchaseThunk = createAsyncThunk(
  'purchases/approve',
  async (arg, { dispatch, rejectWithValue }) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const comment = typeof arg === 'object' ? arg?.comment : undefined;
    const expectedLevelNo = typeof arg === 'object' ? arg?.expectedLevelNo : undefined;
    try {
      const updated = await purchaseService.approvePurchase(id, { comment, expectedLevelNo });
      dispatch(addActivityLog({
        action: 'Purchase Approved',
        entity: 'purchase',
        entityId: updated.id,
        details: `${updated.voucherNumber} (${updated.status})`,
      }));
      dispatch(pushToast({
        title: updated.status === 'Approved' ? 'Purchase approved & posted' : 'Approval step recorded',
        message: updated.voucherNumber,
        variant: 'success',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve purchase');
    }
  }
);

export const rejectPurchaseThunk = createAsyncThunk(
  'purchases/reject',
  async ({ id, comment, reason, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.rejectPurchase(id, {
        comment: comment || reason,
        expectedLevelNo,
      });
      dispatch(addActivityLog({
        action: 'Purchase Rejected',
        entity: 'purchase',
        entityId: updated.id,
        details: `${updated.voucherNumber}: ${comment || reason}`,
      }));
      dispatch(pushToast({
        title: 'Purchase rejected',
        message: updated.voucherNumber,
        variant: 'warning',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject purchase');
    }
  }
);

export const returnPurchaseForChangesThunk = createAsyncThunk(
  'purchases/returnForChanges',
  async ({ id, comment, reason, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.returnPurchaseForChanges(id, {
        comment: comment || reason,
        expectedLevelNo,
      });
      dispatch(pushToast({
        title: 'Purchase returned for changes',
        message: updated.voucherNumber,
        variant: 'info',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to return purchase for changes');
    }
  }
);

export const cancelPurchaseThunk = createAsyncThunk(
  'purchases/cancel',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.cancelPurchase(id, { reason, reversalDate });
      dispatch(addActivityLog({
        action: 'Purchase Cancelled',
        entity: 'purchase',
        entityId: updated.id,
        details: `${updated.voucherNumber}: ${reason}`,
      }));
      dispatch(pushToast({
        title: 'Purchase cancelled',
        message: updated.voucherNumber,
        variant: 'warning',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel purchase');
    }
  }
);

export const clonePurchaseThunk = createAsyncThunk(
  'purchases/clone',
  async ({ id, idempotencyKey }, { dispatch, rejectWithValue }) => {
    try {
      const cloned = await purchaseService.clonePurchase(id, idempotencyKey);
      dispatch(pushToast({
        title: 'Purchase cloned as draft',
        message: cloned.voucherNumber || 'New draft created',
        variant: 'success',
      }));
      return cloned;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to clone purchase');
    }
  }
);

export const uploadPurchaseAttachmentThunk = createAsyncThunk(
  'purchases/uploadAttachment',
  async ({ purchaseId, file }, { dispatch, rejectWithValue }) => {
    try {
      const attachment = await purchaseService.uploadPurchaseAttachment(purchaseId, file);
      dispatch(pushToast({
        title: 'Bill uploaded',
        message: attachment.originalName || file.name,
        variant: 'success',
      }));
      return { purchaseId, attachment };
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to upload attachment');
    }
  }
);

export const deletePurchaseAttachmentThunk = createAsyncThunk(
  'purchases/deleteAttachment',
  async ({ purchaseId, attachmentId }, { dispatch, rejectWithValue }) => {
    try {
      await purchaseService.deletePurchaseAttachment(purchaseId, attachmentId);
      dispatch(pushToast({ title: 'Attachment removed', variant: 'info' }));
      return { purchaseId, attachmentId };
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to remove attachment');
    }
  }
);

export const downloadPurchaseAttachmentThunk = createAsyncThunk(
  'purchases/downloadAttachment',
  async ({ purchaseId, attachmentId }, { rejectWithValue }) => {
    try {
      return await purchaseService.getPurchaseAttachmentDownloadUrl(purchaseId, attachmentId);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to get download URL');
    }
  }
);

// Purchase Returns
export const fetchPurchaseReturnsThunk = createAsyncThunk(
  'purchases/fetchReturns',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchPurchaseReturns(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchase returns');
    }
  }
);

export const fetchPurchaseReturnByIdThunk = createAsyncThunk(
  'purchases/fetchReturnById',
  async (id, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchPurchaseReturnById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchase return');
    }
  }
);

export const savePurchaseReturnThunk = createAsyncThunk(
  'purchases/saveReturn',
  async ({ isEdit, id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await purchaseService.updatePurchaseReturn(id, payload)
        : await purchaseService.createPurchaseReturn(payload, idempotencyKey);
      dispatch(pushToast({
        title: isEdit ? 'Purchase return updated' : 'Purchase return saved',
        message: saved.voucherNumber,
        variant: 'success',
      }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save purchase return');
    }
  }
);

export const submitPurchaseReturnThunk = createAsyncThunk(
  'purchases/submitReturn',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.submitPurchaseReturn(id, { comment });
      dispatch(pushToast({ title: 'Purchase return submitted', message: updated.voucherNumber, variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit purchase return');
    }
  }
);

export const approvePurchaseReturnThunk = createAsyncThunk(
  'purchases/approveReturn',
  async (arg, { dispatch, rejectWithValue }) => {
    const id = typeof arg === 'string' ? arg : arg?.id;
    const comment = typeof arg === 'object' ? arg?.comment : undefined;
    const expectedLevelNo = typeof arg === 'object' ? arg?.expectedLevelNo : undefined;
    try {
      const updated = await purchaseService.approvePurchaseReturn(id, { comment, expectedLevelNo });
      dispatch(pushToast({ title: 'Purchase return approved', message: updated.voucherNumber, variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve purchase return');
    }
  }
);

export const rejectPurchaseReturnThunk = createAsyncThunk(
  'purchases/rejectReturn',
  async ({ id, comment, reason, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.rejectPurchaseReturn(id, {
        comment: comment || reason,
        expectedLevelNo,
      });
      dispatch(pushToast({ title: 'Purchase return rejected', message: updated.voucherNumber, variant: 'warning' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject purchase return');
    }
  }
);

export const returnPurchaseReturnForChangesThunk = createAsyncThunk(
  'purchases/returnReturnForChanges',
  async ({ id, comment, reason, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.returnPurchaseReturnForChanges(id, {
        comment: comment || reason,
        expectedLevelNo,
      });
      dispatch(pushToast({ title: 'Purchase return sent back for changes', message: updated.voucherNumber, variant: 'info' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to send back purchase return');
    }
  }
);

export const cancelPurchaseReturnThunk = createAsyncThunk(
  'purchases/cancelReturn',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await purchaseService.cancelPurchaseReturn(id, { reason, reversalDate });
      dispatch(pushToast({ title: 'Purchase return cancelled', message: updated.voucherNumber, variant: 'warning' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel purchase return');
    }
  }
);

export const fetchVendorPurchaseHistoryThunk = createAsyncThunk(
  'purchases/fetchVendorHistory',
  async ({ vendorId, params = {} }, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchVendorPurchaseHistory(vendorId, params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load vendor purchase history');
    }
  }
);

export const fetchProductPurchaseHistoryThunk = createAsyncThunk(
  'purchases/fetchProductHistory',
  async ({ productId, params = {} }, { rejectWithValue }) => {
    try {
      return await purchaseService.fetchProductPurchaseHistory(productId, params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load product purchase history');
    }
  }
);
