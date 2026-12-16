import { createSlice } from '@reduxjs/toolkit';
import { resetDemoAction } from '@/store/actions';
import {
  fetchImportLimitsThunk,
  uploadPurchaseImportBatchThunk,
  fetchImportBatchesThunk,
  fetchImportBatchByIdThunk,
  fetchImportFileByIdThunk,
  fetchImportFilePreviewThunk,
  applyImportFileMappingThunk,
  reprocessImportFileThunk,
  cancelImportFileThunk,
  fetchImportFileGroupsThunk,
  fetchImportGroupByIdThunk,
  editImportRowThunk,
  matchImportRowEntityThunk,
  skipImportGroupThunk,
  unskipImportGroupThunk,
  rejectImportGroupThunk,
  revalidateImportGroupThunk,
  approveImportGroupThunk,
  bulkApproveImportFileThunk,
  fetchImportTemplatesThunk,
  saveImportTemplateThunk,
  deleteImportTemplateThunk,
  fetchVendorAliasesThunk,
  createVendorAliasThunk,
  deleteVendorAliasThunk,
  fetchProductAliasesThunk,
  createProductAliasThunk,
  deleteProductAliasThunk,
  fetchImportSynonymsThunk,
  createImportSynonymThunk,
  deleteImportSynonymThunk,
} from '@/store/thunks/purchaseImportThunks';

const getInitialState = () => ({
  limits: null,
  batches: [],
  batchesMeta: { page: 1, pageSize: 25, total: 0 },
  selectedBatch: null,
  selectedFile: null,
  filePreview: null,
  groups: [],
  groupsMeta: { page: 1, pageSize: 50, total: 0 },
  selectedGroup: null,
  templates: [],
  vendorAliases: [],
  productAliases: [],
  synonyms: [],
  loading: false,
  previewLoading: false,
  uploading: false,
  actionLoading: false,
  error: null,
});

const purchaseImportsSlice = createSlice({
  name: 'purchaseImports',
  initialState: getInitialState(),
  reducers: {
    clearSelectedImport: (state) => {
      state.selectedFile = null;
      state.filePreview = null;
      state.groups = [];
      state.selectedGroup = null;
    },
    clearPurchaseImportsError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(resetDemoAction, () => getInitialState())
      .addCase(fetchImportLimitsThunk.fulfilled, (state, action) => {
        state.limits = action.payload;
      })
      .addCase(uploadPurchaseImportBatchThunk.pending, (state) => {
        state.uploading = true;
        state.error = null;
      })
      .addCase(uploadPurchaseImportBatchThunk.fulfilled, (state, action) => {
        state.uploading = false;
        if (action.payload) {
          state.selectedBatch = action.payload;
          state.batches.unshift(action.payload);
        }
      })
      .addCase(fetchImportBatchesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchImportBatchesThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.batches = action.payload.items || [];
        state.batchesMeta = action.payload.meta || state.batchesMeta;
      })
      .addCase(fetchImportBatchByIdThunk.fulfilled, (state, action) => {
        state.selectedBatch = action.payload;
      })
      .addCase(fetchImportFileByIdThunk.fulfilled, (state, action) => {
        state.selectedFile = action.payload;
      })
      .addCase(fetchImportFilePreviewThunk.pending, (state) => {
        state.previewLoading = true;
      })
      .addCase(fetchImportFilePreviewThunk.fulfilled, (state, action) => {
        state.previewLoading = false;
        state.filePreview = action.payload;
      })
      .addCase(applyImportFileMappingThunk.pending, (state) => {
        state.actionLoading = true;
      })
      .addCase(applyImportFileMappingThunk.fulfilled, (state, action) => {
        state.actionLoading = false;
        state.selectedFile = action.payload;
      })
      .addCase(reprocessImportFileThunk.fulfilled, (state, action) => {
        state.actionLoading = false;
        state.selectedFile = action.payload;
      })
      .addCase(cancelImportFileThunk.fulfilled, (state, action) => {
        state.actionLoading = false;
        state.selectedFile = action.payload;
      })
      .addCase(fetchImportFileGroupsThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchImportFileGroupsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.groups = action.payload.items || [];
        state.groupsMeta = action.payload.meta || state.groupsMeta;
      })
      .addCase(fetchImportGroupByIdThunk.fulfilled, (state, action) => {
        state.selectedGroup = action.payload;
      })
      .addCase(editImportRowThunk.fulfilled, (state) => {
        state.actionLoading = false;
      })
      .addCase(matchImportRowEntityThunk.fulfilled, (state) => {
        state.actionLoading = false;
      })
      .addCase(skipImportGroupThunk.fulfilled, (state, action) => {
        const idx = state.groups.findIndex((g) => g.id === action.payload.id);
        if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...action.payload };
      })
      .addCase(unskipImportGroupThunk.fulfilled, (state, action) => {
        const idx = state.groups.findIndex((g) => g.id === action.payload.id);
        if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...action.payload };
      })
      .addCase(rejectImportGroupThunk.fulfilled, (state, action) => {
        const idx = state.groups.findIndex((g) => g.id === action.payload.id);
        if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...action.payload };
      })
      .addCase(revalidateImportGroupThunk.fulfilled, (state, action) => {
        const idx = state.groups.findIndex((g) => g.id === action.payload.id);
        if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...action.payload };
      })
      .addCase(approveImportGroupThunk.fulfilled, (state) => {
        state.actionLoading = false;
      })
      .addCase(bulkApproveImportFileThunk.pending, (state) => {
        state.actionLoading = true;
      })
      .addCase(bulkApproveImportFileThunk.fulfilled, (state) => {
        state.actionLoading = false;
      })
      .addCase(fetchImportTemplatesThunk.fulfilled, (state, action) => {
        state.templates = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(saveImportTemplateThunk.fulfilled, (state, action) => {
        const saved = action.payload;
        const idx = state.templates.findIndex((t) => t.id === saved.id);
        if (idx >= 0) state.templates[idx] = saved;
        else state.templates.unshift(saved);
      })
      .addCase(deleteImportTemplateThunk.fulfilled, (state, action) => {
        state.templates = state.templates.filter((t) => t.id !== action.payload);
      })
      .addCase(fetchVendorAliasesThunk.fulfilled, (state, action) => {
        state.vendorAliases = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createVendorAliasThunk.fulfilled, (state, action) => {
        if (action.payload) state.vendorAliases.unshift(action.payload);
      })
      .addCase(deleteVendorAliasThunk.fulfilled, (state, action) => {
        state.vendorAliases = state.vendorAliases.filter((a) => a.id !== action.payload);
      })
      .addCase(fetchProductAliasesThunk.fulfilled, (state, action) => {
        state.productAliases = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createProductAliasThunk.fulfilled, (state, action) => {
        if (action.payload) state.productAliases.unshift(action.payload);
      })
      .addCase(deleteProductAliasThunk.fulfilled, (state, action) => {
        state.productAliases = state.productAliases.filter((a) => a.id !== action.payload);
      })
      .addCase(fetchImportSynonymsThunk.fulfilled, (state, action) => {
        state.synonyms = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createImportSynonymThunk.fulfilled, (state, action) => {
        if (action.payload) state.synonyms.unshift(action.payload);
      })
      .addCase(deleteImportSynonymThunk.fulfilled, (state, action) => {
        state.synonyms = state.synonyms.filter((s) => s.id !== action.payload);
      })
      .addMatcher(
        (action) => action.type.startsWith('purchaseImports/') && action.type.endsWith('/rejected'),
        (state, action) => {
          state.loading = false;
          state.previewLoading = false;
          state.uploading = false;
          state.actionLoading = false;
          state.error = action.payload?.message || action.error?.message || 'Import request failed';
        }
      );
  },
});

export const { clearSelectedImport, clearPurchaseImportsError } = purchaseImportsSlice.actions;
export default purchaseImportsSlice.reducer;
