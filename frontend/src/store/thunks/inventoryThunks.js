import { createAsyncThunk } from '@reduxjs/toolkit';
import * as inventoryService from '@/services/inventoryService';
import { extractErrorInfo } from '@/services/apiClient';
import { addActivityLog, pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
    status: err?.status || null,
  });
}

export const fetchStockOverviewThunk = createAsyncThunk(
  'inventory/fetchStockOverview',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchStockOverview(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load stock overview');
    }
  }
);

export const fetchStockByWarehouseThunk = createAsyncThunk(
  'inventory/fetchStockByWarehouse',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchStockByWarehouse(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load warehouse stock');
    }
  }
);

export const fetchProductStockDetailThunk = createAsyncThunk(
  'inventory/fetchProductDetail',
  async (productId, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchProductStockDetail(productId);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load product stock detail');
    }
  }
);

export const fetchStockLedgerThunk = createAsyncThunk(
  'inventory/fetchStockLedger',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchStockLedger(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load stock ledger');
    }
  }
);

export const fetchMovementSummaryThunk = createAsyncThunk(
  'inventory/fetchMovementSummary',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchMovementSummary(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load movement summary');
    }
  }
);

export const verifyStockBalancesThunk = createAsyncThunk(
  'inventory/verifyBalances',
  async (_, { dispatch, rejectWithValue }) => {
    try {
      const res = await inventoryService.verifyStockBalances();
      dispatch(pushToast({
        title: res.matched ? 'Ledger Verified' : 'Balance Mismatch Detected',
        message: res.matched ? `All ${res.checkedPairs} product/godown pairs match.` : `${res.mismatchCount} mismatch(es) found.`,
        variant: res.matched ? 'success' : 'error',
      }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to verify balances');
    }
  }
);

export const createDispatchThunk = createAsyncThunk(
  'inventory/createDispatch',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.createDispatch(payload, idempotencyKey);
      dispatch(addActivityLog({
        action: 'Stock Dispatched',
        entity: 'stock_document',
        entityId: doc.id,
        details: `${doc.documentNumber} (${doc.totalWeightKg} KG)`,
      }));
      dispatch(pushToast({ title: 'Dispatch Posted', message: `${doc.documentNumber} (${doc.totalWeightKg} KG)`, variant: 'success' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to post dispatch');
    }
  }
);

export const createTransferThunk = createAsyncThunk(
  'inventory/createTransfer',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.createTransfer(payload, idempotencyKey);
      dispatch(addActivityLog({
        action: 'Godown Transfer',
        entity: 'stock_document',
        entityId: doc.id,
        details: `${doc.documentNumber} (${doc.totalWeightKg} KG)`,
      }));
      dispatch(pushToast({ title: 'Transfer Posted', message: `${doc.documentNumber} (${doc.totalWeightKg} KG)`, variant: 'success' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to post transfer');
    }
  }
);

export const createOpeningStockThunk = createAsyncThunk(
  'inventory/createOpeningStock',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.createOpeningStock(payload, idempotencyKey);
      dispatch(addActivityLog({
        action: 'Opening Stock Posted',
        entity: 'stock_document',
        entityId: doc.id,
        details: `${doc.documentNumber} (${doc.totalWeightKg} KG)`,
      }));
      dispatch(pushToast({ title: 'Opening Stock Posted', message: `${doc.documentNumber} (${doc.totalWeightKg} KG)`, variant: 'success' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to post opening stock');
    }
  }
);

export const createAdjustmentThunk = createAsyncThunk(
  'inventory/createAdjustment',
  async ({ idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.createAdjustment(payload, idempotencyKey);
      dispatch(addActivityLog({
        action: doc.status === 'PENDING_APPROVAL' ? 'Adjustment Submitted' : 'Adjustment Drafted',
        entity: 'stock_document',
        entityId: doc.id,
        details: `${doc.documentNumber || 'Draft'} (${doc.direction} ${doc.totalWeightKg} KG)`,
      }));
      dispatch(pushToast({
        title: doc.status === 'PENDING_APPROVAL' ? 'Adjustment Submitted' : 'Adjustment Saved',
        message: `${doc.documentNumber || 'Draft'} (${doc.direction} ${doc.totalWeightKg} KG)`,
        variant: 'success',
      }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save adjustment');
    }
  }
);

export const submitAdjustmentThunk = createAsyncThunk(
  'inventory/submitAdjustment',
  async ({ id, comment }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.submitAdjustment(id, { comment });
      dispatch(pushToast({ title: 'Adjustment Submitted', message: doc.documentNumber, variant: 'success' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to submit adjustment');
    }
  }
);

export const approveAdjustmentThunk = createAsyncThunk(
  'inventory/approveAdjustment',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.approveAdjustment(id, { comment, expectedLevelNo });
      dispatch(pushToast({
        title: doc.status === 'POSTED' ? 'Adjustment Approved & Posted' : 'Approval Recorded',
        message: doc.documentNumber,
        variant: 'success',
      }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve adjustment');
    }
  }
);

export const rejectAdjustmentThunk = createAsyncThunk(
  'inventory/rejectAdjustment',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.rejectAdjustment(id, { comment, expectedLevelNo });
      dispatch(pushToast({ title: 'Adjustment Rejected', message: doc.documentNumber, variant: 'warning' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject adjustment');
    }
  }
);

export const returnAdjustmentThunk = createAsyncThunk(
  'inventory/returnAdjustment',
  async ({ id, comment, expectedLevelNo }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.returnAdjustment(id, { comment, expectedLevelNo });
      dispatch(pushToast({ title: 'Adjustment Sent Back', message: doc.documentNumber, variant: 'info' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to return adjustment');
    }
  }
);

export const fetchStockDocumentsThunk = createAsyncThunk(
  'inventory/fetchDocuments',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchStockDocuments(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load stock documents');
    }
  }
);

export const fetchStockDocumentByIdThunk = createAsyncThunk(
  'inventory/fetchDocumentById',
  async (id, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchStockDocumentById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load stock document');
    }
  }
);

export const reverseStockDocumentThunk = createAsyncThunk(
  'inventory/reverseDocument',
  async ({ id, reason, reversalDate }, { dispatch, rejectWithValue }) => {
    try {
      const doc = await inventoryService.reverseStockDocument(id, { reason, reversalDate });
      dispatch(addActivityLog({
        action: 'Stock Document Reversed',
        entity: 'stock_document',
        entityId: doc.id,
        details: `${doc.documentNumber} reversed: ${reason}`,
      }));
      dispatch(pushToast({ title: 'Document Reversed', message: doc.documentNumber, variant: 'warning' }));
      return doc;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reverse document');
    }
  }
);

export const fetchThresholdsThunk = createAsyncThunk(
  'inventory/fetchThresholds',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchThresholds(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load stock thresholds');
    }
  }
);

export const upsertThresholdThunk = createAsyncThunk(
  'inventory/upsertThreshold',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const thr = await inventoryService.upsertThreshold(payload);
      dispatch(pushToast({ title: 'Threshold Saved', message: `Min Stock: ${thr.minStockKg} KG`, variant: 'success' }));
      return thr;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to update threshold');
    }
  }
);

export const fetchAlertsThunk = createAsyncThunk(
  'inventory/fetchAlerts',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchAlerts(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load low-stock alerts');
    }
  }
);

export const runAlertsCheckThunk = createAsyncThunk(
  'inventory/runAlertsCheck',
  async (_, { dispatch, rejectWithValue }) => {
    try {
      const res = await inventoryService.runAlertsCheck();
      dispatch(pushToast({
        title: 'Stock Alerts Checked',
        message: `${res.openAlertsCount} open alert(s) (${res.triggeredCount} new, ${res.resolvedCount} resolved)`,
        variant: 'info',
      }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to run alerts check');
    }
  }
);

export const acknowledgeAlertThunk = createAsyncThunk(
  'inventory/acknowledgeAlert',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      const updated = await inventoryService.acknowledgeAlert(id);
      dispatch(pushToast({ title: 'Alert Acknowledged', variant: 'info' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to acknowledge alert');
    }
  }
);

export const fetchInventorySettingsThunk = createAsyncThunk(
  'inventory/fetchSettings',
  async (_, { rejectWithValue }) => {
    try {
      return await inventoryService.fetchInventorySettings();
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load inventory settings');
    }
  }
);

export const updateInventorySettingsThunk = createAsyncThunk(
  'inventory/updateSettings',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const updated = await inventoryService.updateInventorySettings(payload);
      dispatch(pushToast({ title: 'Inventory & Pickup Settings Saved', variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to update inventory settings');
    }
  }
);
