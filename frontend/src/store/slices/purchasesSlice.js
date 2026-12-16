import { createSlice } from '@reduxjs/toolkit';
import { resetDemoAction } from '@/store/actions';
import {
  calculatePurchaseTotalsThunk,
  fetchPurchaseSummaryThunk,
  fetchPurchasesThunk,
  fetchPurchaseByIdThunk,
  savePurchaseThunk,
  submitPurchaseThunk,
  approvePurchaseThunk,
  rejectPurchaseThunk,
  returnPurchaseForChangesThunk,
  cancelPurchaseThunk,
  clonePurchaseThunk,
  uploadPurchaseAttachmentThunk,
  deletePurchaseAttachmentThunk,
  fetchPurchaseReturnsThunk,
  fetchPurchaseReturnByIdThunk,
  savePurchaseReturnThunk,
  submitPurchaseReturnThunk,
  approvePurchaseReturnThunk,
  rejectPurchaseReturnThunk,
  returnPurchaseReturnForChangesThunk,
  cancelPurchaseReturnThunk,
  fetchVendorPurchaseHistoryThunk,
  fetchProductPurchaseHistoryThunk,
} from '@/store/thunks/purchaseThunks';

const getInitialState = () => ({
  purchases: [],
  purchasesMeta: { page: 1, pageSize: 50, total: 0 },
  selectedPurchase: null,
  purchaseSummary: null,
  calculatedTotals: null,

  purchaseReturns: [],
  purchaseReturnsMeta: { page: 1, pageSize: 50, total: 0 },
  selectedPurchaseReturn: null,

  vendorHistory: null,
  productHistory: null,

  // Legacy array keys retained as safe empty arrays for existing selectors
  excelImports: [],
  mappingTemplates: [],

  loading: false,
  saving: false,
  error: null,
});

function upsertPurchase(state, purchase) {
  if (!purchase) return;
  const idx = state.purchases.findIndex((p) => p.id === purchase.id);
  if (idx >= 0) state.purchases[idx] = { ...state.purchases[idx], ...purchase };
  else state.purchases.unshift(purchase);
  if (state.selectedPurchase?.id === purchase.id) {
    state.selectedPurchase = { ...state.selectedPurchase, ...purchase };
  }
}

function upsertPurchaseReturn(state, ret) {
  if (!ret) return;
  const idx = state.purchaseReturns.findIndex((r) => r.id === ret.id);
  if (idx >= 0) state.purchaseReturns[idx] = { ...state.purchaseReturns[idx], ...ret };
  else state.purchaseReturns.unshift(ret);
  if (state.selectedPurchaseReturn?.id === ret.id) {
    state.selectedPurchaseReturn = { ...state.selectedPurchaseReturn, ...ret };
  }
}

const purchasesSlice = createSlice({
  name: 'purchases',
  initialState: getInitialState(),
  reducers: {
    clearSelectedPurchase: (state) => {
      state.selectedPurchase = null;
      state.calculatedTotals = null;
    },
    clearPurchasesError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(resetDemoAction, () => getInitialState())
      .addCase(calculatePurchaseTotalsThunk.fulfilled, (state, action) => {
        state.calculatedTotals = action.payload;
      })
      .addCase(fetchPurchaseSummaryThunk.fulfilled, (state, action) => {
        state.purchaseSummary = action.payload;
      })
      .addCase(fetchPurchasesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPurchasesThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.purchases = action.payload.items || [];
        state.purchasesMeta = action.payload.meta || state.purchasesMeta;
      })
      .addCase(fetchPurchaseByIdThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPurchaseByIdThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedPurchase = action.payload;
        upsertPurchase(state, action.payload);
      })
      .addCase(savePurchaseThunk.pending, (state) => {
        state.saving = true;
        state.error = null;
      })
      .addCase(savePurchaseThunk.fulfilled, (state, action) => {
        state.saving = false;
        state.selectedPurchase = action.payload;
        upsertPurchase(state, action.payload);
      })
      .addCase(submitPurchaseThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchase(state, action.payload);
      })
      .addCase(approvePurchaseThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchase(state, action.payload);
      })
      .addCase(rejectPurchaseThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchase(state, action.payload);
      })
      .addCase(returnPurchaseForChangesThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchase(state, action.payload);
      })
      .addCase(cancelPurchaseThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchase(state, action.payload);
      })
      .addCase(clonePurchaseThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchase(state, action.payload);
      })
      .addCase(uploadPurchaseAttachmentThunk.fulfilled, (state, action) => {
        const { purchaseId, attachment } = action.payload;
        if (state.selectedPurchase?.id === purchaseId) {
          const list = state.selectedPurchase.attachments || [];
          state.selectedPurchase.attachments = [attachment, ...list];
        }
      })
      .addCase(deletePurchaseAttachmentThunk.fulfilled, (state, action) => {
        const { purchaseId, attachmentId } = action.payload;
        if (state.selectedPurchase?.id === purchaseId) {
          state.selectedPurchase.attachments = (state.selectedPurchase.attachments || []).filter(
            (a) => a.id !== attachmentId
          );
        }
      })
      .addCase(fetchPurchaseReturnsThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPurchaseReturnsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.purchaseReturns = action.payload.items || [];
        state.purchaseReturnsMeta = action.payload.meta || state.purchaseReturnsMeta;
      })
      .addCase(fetchPurchaseReturnByIdThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedPurchaseReturn = action.payload;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(savePurchaseReturnThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(submitPurchaseReturnThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(approvePurchaseReturnThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(rejectPurchaseReturnThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(returnPurchaseReturnForChangesThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(cancelPurchaseReturnThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPurchaseReturn(state, action.payload);
      })
      .addCase(fetchVendorPurchaseHistoryThunk.fulfilled, (state, action) => {
        state.vendorHistory = action.payload;
      })
      .addCase(fetchProductPurchaseHistoryThunk.fulfilled, (state, action) => {
        state.productHistory = action.payload;
      })
      .addMatcher(
        (action) => action.type.startsWith('purchases/') && action.type.endsWith('/rejected'),
        (state, action) => {
          state.loading = false;
          state.saving = false;
          state.error = action.payload?.message || action.error?.message || 'Request failed';
        }
      );
  },
});

export const { clearSelectedPurchase, clearPurchasesError } = purchasesSlice.actions;
export default purchasesSlice.reducer;
