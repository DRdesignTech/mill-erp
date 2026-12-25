import { createAsyncThunk } from '@reduxjs/toolkit';
import * as importService from '@/services/purchaseImportService';
import { extractErrorInfo } from '@/services/apiClient';
import { addActivityLog, pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
    status: err?.status || null,
  });
}

export const fetchImportLimitsThunk = createAsyncThunk(
  'purchaseImports/fetchLimits',
  async (_, { rejectWithValue }) => {
    try {
      return await importService.fetchImportLimits();
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load import limits');
    }
  }
);

export const downloadSampleImportTemplateThunk = createAsyncThunk(
  'purchaseImports/downloadSampleTemplate',
  async (arg = {}, { rejectWithValue }) => {
    try {
      const templateId = arg?.templateId || null;
      const filename = arg?.filename || null;
      await importService.downloadSampleImportTemplate(templateId, filename);
      return true;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to download sample template');
    }
  }
);

export const uploadPurchaseImportBatchThunk = createAsyncThunk(
  'purchaseImports/uploadBatch',
  async ({ files, vendorId, templateId, defaultDate, groupingMode, note, confirmDuplicateFile, idempotencyKey }, { dispatch, rejectWithValue }) => {
    try {
      const batch = await importService.uploadPurchaseImportBatch(
        { files, vendorId, templateId, defaultDate, groupingMode, note, confirmDuplicateFile },
        idempotencyKey
      );
      dispatch(addActivityLog({
        action: 'Excel Batch Uploaded',
        entity: 'purchase_import_batch',
        entityId: batch.id,
        details: `${batch.batchNumber} (${batch.fileCount || files?.length || 1} file(s))`,
      }));
      dispatch(pushToast({
        title: 'Excel batch uploaded',
        message: `${batch.batchNumber} queued for extraction`,
        variant: 'success',
      }));
      return batch;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to upload Excel files');
    }
  }
);

export const fetchImportBatchesThunk = createAsyncThunk(
  'purchaseImports/fetchBatches',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await importService.fetchImportBatches(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load upload history');
    }
  }
);

export const fetchImportBatchByIdThunk = createAsyncThunk(
  'purchaseImports/fetchBatchById',
  async (id, { rejectWithValue }) => {
    try {
      return await importService.fetchImportBatchById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load batch details');
    }
  }
);

export const fetchImportFileByIdThunk = createAsyncThunk(
  'purchaseImports/fetchFileById',
  async (id, { rejectWithValue }) => {
    try {
      return await importService.fetchImportFileById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load import file details');
    }
  }
);

export const fetchImportFilePreviewThunk = createAsyncThunk(
  'purchaseImports/fetchFilePreview',
  async ({ id, params = {} }, { rejectWithValue }) => {
    try {
      return await importService.fetchImportFilePreview(id, params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load sheet preview');
    }
  }
);

export const applyImportFileMappingThunk = createAsyncThunk(
  'purchaseImports/applyMapping',
  async ({ id, payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.applyImportFileMapping(id, payload);
      dispatch(pushToast({
        title: 'Mapping applied',
        message: 'Re-extracting staged purchase rows...',
        variant: 'success',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to apply column mapping');
    }
  }
);

export const reprocessImportFileThunk = createAsyncThunk(
  'purchaseImports/reprocessFile',
  async ({ id, payload = {} }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.reprocessImportFile(id, payload);
      dispatch(pushToast({ title: 'Reprocessing queued', variant: 'info' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reprocess file');
    }
  }
);

export const cancelImportFileThunk = createAsyncThunk(
  'purchaseImports/cancelFile',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.cancelImportFile(id);
      dispatch(pushToast({ title: 'Import file cancelled', variant: 'warning' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel import file');
    }
  }
);

export const deleteImportFileThunk = createAsyncThunk(
  'purchaseImports/deleteFile',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      const res = await importService.deleteImportFile(id);
      dispatch(pushToast({ title: 'Cancelled import file deleted', variant: 'success' }));
      return res;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete cancelled import file');
    }
  }
);

export const fetchImportFileGroupsThunk = createAsyncThunk(
  'purchaseImports/fetchFileGroups',
  async ({ id, params = {} }, { rejectWithValue }) => {
    try {
      return await importService.fetchImportFileGroups(id, params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load staged purchase groups');
    }
  }
);

export const fetchImportGroupByIdThunk = createAsyncThunk(
  'purchaseImports/fetchGroupById',
  async (groupId, { rejectWithValue }) => {
    try {
      return await importService.fetchImportGroupById(groupId);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchase group');
    }
  }
);

export const editImportRowThunk = createAsyncThunk(
  'purchaseImports/editRow',
  async ({ rowId, payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.editImportRow(rowId, payload);
      dispatch(pushToast({ title: 'Row updated and revalidated', variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to update row');
    }
  }
);

export const matchImportRowEntityThunk = createAsyncThunk(
  'purchaseImports/matchRowEntity',
  async ({ rowId, payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.matchImportRowEntity(rowId, payload);
      dispatch(pushToast({
        title: 'Matched & revalidated',
        message: payload.remember ? 'Saved alias for future uploads' : undefined,
        variant: 'success',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to match vendor or product');
    }
  }
);

export const skipImportGroupThunk = createAsyncThunk(
  'purchaseImports/skipGroup',
  async (groupId, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.skipImportGroup(groupId);
      dispatch(pushToast({ title: 'Purchase group skipped', variant: 'info' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to skip group');
    }
  }
);

export const unskipImportGroupThunk = createAsyncThunk(
  'purchaseImports/unskipGroup',
  async (groupId, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.unskipImportGroup(groupId);
      dispatch(pushToast({ title: 'Purchase group restored', variant: 'info' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to restore group');
    }
  }
);

export const rejectImportGroupThunk = createAsyncThunk(
  'purchaseImports/rejectGroup',
  async ({ groupId, reason }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.rejectImportGroup(groupId, { reason });
      dispatch(pushToast({ title: 'Purchase group rejected', variant: 'warning' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to reject group');
    }
  }
);

export const revalidateImportGroupThunk = createAsyncThunk(
  'purchaseImports/revalidateGroup',
  async (groupId, { dispatch, rejectWithValue }) => {
    try {
      const updated = await importService.revalidateImportGroup(groupId);
      dispatch(pushToast({ title: 'Group revalidated', variant: 'info' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to revalidate group');
    }
  }
);

export const approveImportGroupThunk = createAsyncThunk(
  'purchaseImports/approveGroup',
  async ({ groupId, payload = {}, idempotencyKey }, { dispatch, rejectWithValue }) => {
    try {
      const result = await importService.approveImportGroup(groupId, payload, idempotencyKey);
      dispatch(pushToast({
        title: 'Purchase created from Excel',
        message: result.purchase?.voucherNumber || 'Staged group imported',
        variant: 'success',
      }));
      return result;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to approve purchase group');
    }
  }
);

export const bulkApproveImportFileThunk = createAsyncThunk(
  'purchaseImports/bulkApproveFile',
  async ({ id, payload = {}, idempotencyKey }, { dispatch, rejectWithValue }) => {
    try {
      const result = await importService.bulkApproveImportFile(id, payload, idempotencyKey);
      if (result.jobQueued) {
        const attempted = result.summary?.attemptedCount ?? 0;
        dispatch(pushToast({
          title: 'Approval started',
          message: `Creating ${attempted} purchase(s) in the background... this page will update automatically.`,
          variant: 'info',
        }));
        return result;
      }
      const importedCount = result.summary?.importedCount ?? result.approvedCount ?? 0;
      const skippedCount = result.summary?.skippedCount ?? 0;
      const failedCount = result.summary?.failedCount ?? result.failedCount ?? 0;
      const firstFailMsg = result.failed?.[0]?.message || '';
      dispatch(addActivityLog({
        action: 'Bulk Import Approved',
        entity: 'purchase_import_file',
        entityId: id,
        details: `${importedCount} purchase(s) created, ${skippedCount} skipped, ${failedCount} failed`,
      }));
      dispatch(pushToast({
        title: failedCount > 0 && importedCount === 0 ? 'Approval requires another user' : 'Bulk approval complete',
        message: firstFailMsg && importedCount === 0
          ? `${failedCount} group(s) blocked: ${firstFailMsg}`
          : `${importedCount} created, ${skippedCount} skipped, ${failedCount} failed`,
        variant: failedCount > 0 ? 'warning' : 'success',
      }));
      return result;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to bulk approve purchases');
    }
  }
);

export const downloadImportFileOriginalThunk = createAsyncThunk(
  'purchaseImports/downloadOriginal',
  async (id, { rejectWithValue }) => {
    try {
      return await importService.getImportFileOriginalDownloadUrl(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to get original file URL');
    }
  }
);

export const downloadImportFileErrorReportThunk = createAsyncThunk(
  'purchaseImports/downloadErrorReport',
  async ({ id, filename }, { rejectWithValue }) => {
    try {
      await importService.downloadImportFileErrorReport(id, filename);
      return true;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to download error report');
    }
  }
);

// Templates, Aliases & Synonyms
export const fetchImportTemplatesThunk = createAsyncThunk(
  'purchaseImports/fetchTemplates',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await importService.fetchImportTemplates(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load mapping templates');
    }
  }
);

export const saveImportTemplateThunk = createAsyncThunk(
  'purchaseImports/saveTemplate',
  async ({ isEdit, id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await importService.updateImportTemplate(id, payload)
        : await importService.createImportTemplate(payload);
      dispatch(pushToast({
        title: isEdit ? 'Template updated' : 'Template saved',
        message: saved.name,
        variant: 'success',
      }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save mapping template');
    }
  }
);

export const deleteImportTemplateThunk = createAsyncThunk(
  'purchaseImports/deleteTemplate',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      await importService.deleteImportTemplate(id);
      dispatch(pushToast({ title: 'Mapping template deleted', variant: 'info' }));
      return id;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete mapping template');
    }
  }
);

export const fetchVendorAliasesThunk = createAsyncThunk(
  'purchaseImports/fetchVendorAliases',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await importService.fetchVendorAliases(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load vendor aliases');
    }
  }
);

export const createVendorAliasThunk = createAsyncThunk(
  'purchaseImports/createVendorAlias',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const saved = await importService.createVendorAlias(payload);
      dispatch(pushToast({ title: 'Vendor alias added', variant: 'success' }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create vendor alias');
    }
  }
);

export const deleteVendorAliasThunk = createAsyncThunk(
  'purchaseImports/deleteVendorAlias',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      await importService.deleteVendorAlias(id);
      dispatch(pushToast({ title: 'Vendor alias removed', variant: 'info' }));
      return id;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete vendor alias');
    }
  }
);

export const fetchProductAliasesThunk = createAsyncThunk(
  'purchaseImports/fetchProductAliases',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await importService.fetchProductAliases(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load product aliases');
    }
  }
);

export const createProductAliasThunk = createAsyncThunk(
  'purchaseImports/createProductAlias',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const saved = await importService.createProductAlias(payload);
      dispatch(pushToast({ title: 'Product alias added', variant: 'success' }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create product alias');
    }
  }
);

export const deleteProductAliasThunk = createAsyncThunk(
  'purchaseImports/deleteProductAlias',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      await importService.deleteProductAlias(id);
      dispatch(pushToast({ title: 'Product alias removed', variant: 'info' }));
      return id;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete product alias');
    }
  }
);

export const fetchImportSynonymsThunk = createAsyncThunk(
  'purchaseImports/fetchSynonyms',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await importService.fetchImportSynonyms(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load header synonyms');
    }
  }
);

export const createImportSynonymThunk = createAsyncThunk(
  'purchaseImports/createSynonym',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const saved = await importService.createImportSynonym(payload);
      dispatch(pushToast({ title: 'Header synonym added', variant: 'success' }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to create header synonym');
    }
  }
);

export const deleteImportSynonymThunk = createAsyncThunk(
  'purchaseImports/deleteSynonym',
  async (id, { dispatch, rejectWithValue }) => {
    try {
      await importService.deleteImportSynonym(id);
      dispatch(pushToast({ title: 'Header synonym removed', variant: 'info' }));
      return id;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete header synonym');
    }
  }
);
