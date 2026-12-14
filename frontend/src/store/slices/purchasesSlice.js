import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_PURCHASES, SEED_PURCHASE_RETURNS } from '@/dummyData/purchases';
import { SEED_PURCHASE_IMPORTS, SEED_MAPPING_TEMPLATES } from '@/dummyData/excelImports';
import { purchaseService } from '@/services/purchaseService';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';
import {
  approveImportRowsThunk,
  approvePurchaseThunk,
  rejectPurchaseThunk,
  cancelPurchaseThunk,
} from '@/store/thunks/purchaseThunks';

const getInitialState = () => ({
  purchases: SEED_PURCHASES,
  purchaseReturns: SEED_PURCHASE_RETURNS,
  excelImports: SEED_PURCHASE_IMPORTS,
  mappingTemplates: SEED_MAPPING_TEMPLATES,
  nextPurchaseSeq: SEED_PURCHASES.length + 1,
  nextReturnSeq: SEED_PURCHASE_RETURNS.length + 1,
  loading: false,
  error: null,
});

export const savePurchaseThunk = createAsyncThunk('purchases/savePurchase', async (purchase, { getState }) => {
  const seq = getState().purchases.nextPurchaseSeq;
  const payload = {
    ...purchase,
    voucherNumber: purchase.voucherNumber || formatVoucherNumber(VOUCHER_PREFIXES.purchase, seq),
  };
  return purchaseService.savePurchase(payload);
});

export const savePurchaseReturnThunk = createAsyncThunk('purchases/savePurchaseReturn', async (ret, { getState }) => {
  const seq = getState().purchases.nextReturnSeq;
  const payload = {
    ...ret,
    returnNumber: ret.returnNumber || formatVoucherNumber(VOUCHER_PREFIXES.purchaseReturn, seq),
  };
  return purchaseService.savePurchaseReturn(payload);
});

export const processExcelUploadThunk = createAsyncThunk('purchases/processExcelUpload', async (payload, { getState }) => {
  const state = getState();
  return purchaseService.processExcelUpload({
    ...payload,
    vendors: Object.values(state.masters.vendors.entities),
    products: Object.values(state.masters.products.entities),
    templates: state.purchases.mappingTemplates,
    existingPurchases: state.purchases.purchases,
  });
});

export const saveMappingTemplateThunk = createAsyncThunk('purchases/saveTemplate', async (tpl) =>
  purchaseService.saveMappingTemplate(tpl)
);

const purchasesSlice = createSlice({
  name: 'purchases',
  initialState: getInitialState(),
  reducers: {
    updatePurchaseStatus(state, action) {
      const { id, status, approvedBy, approvedAt, rejectReason, cancelReason } = action.payload;
      const p = state.purchases.find((item) => item.id === id);
      if (p) {
        p.status = status;
        if (approvedBy) p.approvedBy = approvedBy;
        if (approvedAt) p.approvedAt = approvedAt;
        if (rejectReason !== undefined) p.rejectReason = rejectReason;
        if (cancelReason !== undefined) p.cancelReason = cancelReason;
      }
    },
    updateExcelImport(state, action) {
      const idx = state.excelImports.findIndex((imp) => imp.id === action.payload.id);
      if (idx >= 0) {
        state.excelImports[idx] = { ...state.excelImports[idx], ...action.payload };
      }
    },
    addApprovedPurchasesBatch(state, action) {
      const newPurchases = action.payload;
      newPurchases.forEach((p) => {
        const voucherNumber = p.voucherNumber || formatVoucherNumber(VOUCHER_PREFIXES.purchase, state.nextPurchaseSeq);
        state.nextPurchaseSeq += 1;
        state.purchases.unshift({ ...p, voucherNumber });
      });
    },
    deleteMappingTemplate(state, action) {
      state.mappingTemplates = state.mappingTemplates.filter((t) => t.id !== action.payload);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(savePurchaseThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(savePurchaseThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.purchases.findIndex((p) => p.id === action.payload.id);
        if (idx >= 0) {
          state.purchases[idx] = action.payload;
        } else {
          state.purchases.unshift(action.payload);
          state.nextPurchaseSeq += 1;
        }
      })
      .addCase(savePurchaseThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message;
      })
      .addCase(savePurchaseReturnThunk.fulfilled, (state, action) => {
        state.purchaseReturns.unshift(action.payload);
        state.nextReturnSeq += 1;
        const p = state.purchases.find((item) => item.id === action.payload.purchaseId);
        if (p && action.payload.status === 'Approved') {
          p.status = 'Returned';
        }
      })
      .addCase(processExcelUploadThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(processExcelUploadThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.excelImports.unshift(action.payload);
      })
      .addCase(processExcelUploadThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message;
      })
      .addCase(saveMappingTemplateThunk.fulfilled, (state, action) => {
        const idx = state.mappingTemplates.findIndex((t) => t.id === action.payload.id);
        if (idx >= 0) state.mappingTemplates[idx] = action.payload;
        else state.mappingTemplates.unshift(action.payload);
      })
      .addCase(approveImportRowsThunk.fulfilled, (state, action) => {
        const { importId, updatedRows, importStatus, approvedPurchases } = action.payload;
        const impIdx = state.excelImports.findIndex((imp) => imp.id === importId);
        if (impIdx >= 0) {
          state.excelImports[impIdx] = {
            ...state.excelImports[impIdx],
            rows: updatedRows,
            approvalStatus: importStatus,
          };
        }
        approvedPurchases.forEach((p) => {
          const voucherNumber = p.voucherNumber || formatVoucherNumber(VOUCHER_PREFIXES.purchase, state.nextPurchaseSeq);
          state.nextPurchaseSeq += 1;
          state.purchases.unshift({ ...p, voucherNumber });
        });
      })
      .addCase(approvePurchaseThunk.fulfilled, (state, action) => {
        const { id, status, approvedBy, approvedAt } = action.payload;
        const p = state.purchases.find((item) => item.id === id);
        if (p) {
          p.status = status;
          p.approvedBy = approvedBy;
          p.approvedAt = approvedAt;
        }
      })
      .addCase(rejectPurchaseThunk.fulfilled, (state, action) => {
        const { id, status, rejectReason } = action.payload;
        const p = state.purchases.find((item) => item.id === id);
        if (p) {
          p.status = status;
          p.rejectReason = rejectReason;
        }
      })
      .addCase(cancelPurchaseThunk.fulfilled, (state, action) => {
        const { id, status, cancelReason } = action.payload;
        const p = state.purchases.find((item) => item.id === id);
        if (p) {
          p.status = status;
          p.cancelReason = cancelReason;
        }
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export const { updatePurchaseStatus, updateExcelImport, addApprovedPurchasesBatch, deleteMappingTemplate } =
  purchasesSlice.actions;

export default purchasesSlice.reducer;
