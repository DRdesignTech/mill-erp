import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { inventoryService } from '@/services/inventoryService';
import { resetDemoAction } from '@/store/actions';
import {
  fetchStockOverviewThunk,
  fetchStockByWarehouseThunk,
  fetchProductStockDetailThunk,
  fetchStockLedgerThunk,
  fetchMovementSummaryThunk,
  verifyStockBalancesThunk,
  createDispatchThunk,
  createTransferThunk,
  createOpeningStockThunk,
  createAdjustmentThunk,
  submitAdjustmentThunk,
  approveAdjustmentThunk,
  rejectAdjustmentThunk,
  returnAdjustmentThunk,
  fetchStockDocumentsThunk,
  fetchStockDocumentByIdThunk,
  reverseStockDocumentThunk,
  fetchThresholdsThunk,
  upsertThresholdThunk,
  fetchAlertsThunk,
  runAlertsCheckThunk,
  acknowledgeAlertThunk,
  fetchInventorySettingsThunk,
  updateInventorySettingsThunk,
} from '@/store/thunks/inventoryThunks';

const getInitialState = () => ({
  // Live Production Batches (Milling Module)
  openingStock: [],
  stockMovements: [],
  productionBatches: [],
  productionBatchesMeta: { page: 1, pageSize: 25, total: 0 },

  // M5 Real API State
  stockOverview: [],
  stockOverviewMeta: { page: 1, pageSize: 25, total: 0 },
  byWarehouse: [],
  byWarehouseMeta: { page: 1, pageSize: 25, total: 0 },
  productDetail: null,
  ledger: [],
  ledgerMeta: { page: 1, pageSize: 25, total: 0 },
  movementSummary: null,
  verifyResult: null,
  documents: [],
  documentsMeta: { page: 1, pageSize: 25, total: 0 },
  selectedDocument: null,
  thresholds: [],
  thresholdsMeta: { page: 1, pageSize: 25, total: 0 },
  alerts: [],
  alertsMeta: { page: 1, pageSize: 25, total: 0 },
  inventorySettings: null,

  loading: false,
  saving: false,
  error: null,
});

export const fetchProductionBatchesThunk = createAsyncThunk(
  'inventory/fetchProductionBatches',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await inventoryService.listProductionBatches(params);
    } catch (err) {
      return rejectWithValue({ message: err?.message || 'Failed to load production batches' });
    }
  }
);

export const saveProductionBatchThunk = createAsyncThunk(
  'inventory/saveProductionBatch',
  async (batch, { rejectWithValue }) => {
    try {
      return await inventoryService.createProductionBatch(batch);
    } catch (err) {
      return rejectWithValue({ message: err?.message || 'Failed to record production batch' });
    }
  }
);

function upsertDocument(state, doc) {
  if (!doc) return;
  const idx = state.documents.findIndex((d) => d.id === doc.id);
  if (idx >= 0) {
    state.documents[idx] = { ...state.documents[idx], ...doc };
  } else {
    state.documents.unshift(doc);
  }
  if (state.selectedDocument?.id === doc.id) {
    state.selectedDocument = doc;
  }
}

const inventorySlice = createSlice({
  name: 'inventory',
  initialState: getInitialState(),
  reducers: {
    clearSelectedDocument(state) {
      state.selectedDocument = null;
    },
    clearProductDetail(state) {
      state.productDetail = null;
    },
    clearInventoryError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(resetDemoAction, () => getInitialState())
      .addCase(fetchProductionBatchesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchProductionBatchesThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.productionBatches = action.payload.items || [];
        state.productionBatchesMeta = action.payload.meta || state.productionBatchesMeta;
      })
      .addCase(fetchProductionBatchesThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveProductionBatchThunk.fulfilled, (state, action) => {
        state.saving = false;
        const idx = state.productionBatches.findIndex((b) => b.id === action.payload.id);
        if (idx >= 0) {
          state.productionBatches[idx] = action.payload;
        } else {
          state.productionBatches.unshift(action.payload);
        }
      })
      .addCase(fetchStockOverviewThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchStockOverviewThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.stockOverview = action.payload.items || [];
        state.stockOverviewMeta = action.payload.meta || state.stockOverviewMeta;
      })
      .addCase(fetchStockOverviewThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchStockByWarehouseThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.byWarehouse = action.payload.items || [];
        state.byWarehouseMeta = action.payload.meta || state.byWarehouseMeta;
      })
      .addCase(fetchProductStockDetailThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.productDetail = action.payload;
      })
      .addCase(fetchStockLedgerThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchStockLedgerThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.ledger = action.payload?.items || action.payload?.data || (Array.isArray(action.payload) ? action.payload : []);
        state.ledgerMeta = action.payload?.meta || state.ledgerMeta;
      })
      .addCase(fetchStockLedgerThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchMovementSummaryThunk.fulfilled, (state, action) => {
        state.movementSummary = action.payload;
      })
      .addCase(verifyStockBalancesThunk.fulfilled, (state, action) => {
        state.verifyResult = action.payload;
      })
      .addCase(createDispatchThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(createTransferThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(createOpeningStockThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(createAdjustmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(submitAdjustmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(approveAdjustmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(rejectAdjustmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(returnAdjustmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(fetchStockDocumentsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.documents = action.payload.items || [];
        state.documentsMeta = action.payload.meta || state.documentsMeta;
      })
      .addCase(fetchStockDocumentByIdThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedDocument = action.payload;
        upsertDocument(state, action.payload);
      })
      .addCase(reverseStockDocumentThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertDocument(state, action.payload);
      })
      .addCase(fetchThresholdsThunk.fulfilled, (state, action) => {
        state.thresholds = action.payload.items || [];
        state.thresholdsMeta = action.payload.meta || state.thresholdsMeta;
      })
      .addCase(upsertThresholdThunk.fulfilled, (state, action) => {
        state.saving = false;
        const idx = state.thresholds.findIndex((t) => t.id === action.payload.id);
        if (idx >= 0) state.thresholds[idx] = action.payload;
        else state.thresholds.unshift(action.payload);
      })
      .addCase(fetchAlertsThunk.fulfilled, (state, action) => {
        state.alerts = action.payload.items || [];
        state.alertsMeta = action.payload.meta || state.alertsMeta;
      })
      .addCase(runAlertsCheckThunk.fulfilled, (state) => {
        state.saving = false;
      })
      .addCase(acknowledgeAlertThunk.fulfilled, (state, action) => {
        state.saving = false;
        const idx = state.alerts.findIndex((a) => a.id === action.payload.id);
        if (idx >= 0) state.alerts[idx] = action.payload;
      })
      .addCase(fetchInventorySettingsThunk.fulfilled, (state, action) => {
        state.inventorySettings = action.payload;
      })
      .addCase(updateInventorySettingsThunk.fulfilled, (state, action) => {
        state.saving = false;
        state.inventorySettings = action.payload;
      })
      .addMatcher(
        (action) =>
          action.type.startsWith('inventory/') &&
          !action.type.startsWith('inventory/fetch') &&
          action.type.endsWith('/pending'),
        (state) => {
          state.saving = true;
          state.error = null;
        }
      )
      .addMatcher(
        (action) =>
          action.type.startsWith('inventory/') &&
          !action.type.startsWith('inventory/fetch') &&
          action.type.endsWith('/rejected'),
        (state, action) => {
          state.saving = false;
          state.error = action.payload?.message || action.error?.message;
        }
      )
      .addMatcher(
        (action) =>
          action.type.startsWith('inventory/') &&
          !action.type.startsWith('inventory/fetch') &&
          action.type.endsWith('/fulfilled'),
        (state) => {
          state.saving = false;
        }
      );
  },
});

export const { clearSelectedDocument, clearProductDetail, clearInventoryError } = inventorySlice.actions;
export default inventorySlice.reducer;
