import { createAsyncThunk } from '@reduxjs/toolkit';
import * as pickupService from '@/services/pickupService';
import { masterService } from '@/services/masterService';
import { extractErrorInfo } from '@/services/apiClient';
import { addActivityLog, pushToast } from '@/store/actions';

function rejectError(rejectWithValue, err, fallback) {
  return rejectWithValue({
    ...extractErrorInfo(err, fallback),
    details: err?.details || null,
    status: err?.status || null,
  });
}

export const fetchPickupsThunk = createAsyncThunk(
  'pickups/fetchList',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await pickupService.fetchPickups(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load pickups');
    }
  }
);

export const fetchPickupByIdThunk = createAsyncThunk(
  'pickups/fetchById',
  async (id, { rejectWithValue }) => {
    try {
      return await pickupService.fetchPickupById(id);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load pickup details');
    }
  }
);

export const savePickupThunk = createAsyncThunk(
  'pickups/save',
  async ({ isEdit, id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const saved = isEdit && id
        ? await pickupService.updatePickup(id, payload)
        : await pickupService.createPickup(payload, idempotencyKey);

      dispatch(addActivityLog({
        action: isEdit ? 'Pickup Updated' : 'Pickup Scheduled',
        entity: 'pickup',
        entityId: saved.id,
        details: `${saved.pickupNumber} (${saved.status})`,
      }));
      dispatch(pushToast({
        title: isEdit ? 'Pickup updated' : 'Pickup scheduled',
        message: saved.pickupNumber,
        variant: 'success',
      }));
      return saved;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to save pickup');
    }
  }
);

export const markPickedUpThunk = createAsyncThunk(
  'pickups/markPickedUp',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await pickupService.markPickedUp(id, payload);
      dispatch(addActivityLog({
        action: 'Pickup Collected',
        entity: 'pickup',
        entityId: updated.id,
        details: `${updated.pickupNumber} marked Picked Up`,
      }));
      dispatch(pushToast({ title: 'Marked Picked Up', message: updated.pickupNumber, variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to mark picked up');
    }
  }
);

export const markInTransitThunk = createAsyncThunk(
  'pickups/markInTransit',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await pickupService.markInTransit(id, payload);
      dispatch(addActivityLog({
        action: 'Pickup In Transit',
        entity: 'pickup',
        entityId: updated.id,
        details: `${updated.pickupNumber} marked In Transit`,
      }));
      dispatch(pushToast({ title: 'Marked In Transit', message: updated.pickupNumber, variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to mark in transit');
    }
  }
);

export const changePickupStatusThunk = createAsyncThunk(
  'pickups/changeStatus',
  async ({ id, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await pickupService.changePickupStatus(id, payload);
      dispatch(pushToast({ title: 'Pickup Status Updated', message: `${updated.pickupNumber} -> ${updated.status}`, variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to update status');
    }
  }
);

export const deliverPickupThunk = createAsyncThunk(
  'pickups/deliver',
  async ({ id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await pickupService.deliverPickup(id, payload, idempotencyKey);
      dispatch(addActivityLog({
        action: 'Pickup Delivered',
        entity: 'pickup',
        entityId: updated.id,
        details: `Delivered ${updated.pickupNumber} (${Number(updated.actualWeightKg).toFixed(3)} KG)`,
      }));
      dispatch(pushToast({
        title: 'Delivery Recorded',
        message: `${updated.pickupNumber}: ${Number(updated.actualWeightKg).toFixed(3)} KG added to stock`,
        variant: 'success',
      }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to record delivery');
    }
  }
);

export const cancelPickupThunk = createAsyncThunk(
  'pickups/cancel',
  async ({ id, reason }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await pickupService.cancelPickup(id, { reason });
      dispatch(addActivityLog({
        action: 'Pickup Cancelled',
        entity: 'pickup',
        entityId: updated.id,
        details: `${updated.pickupNumber} cancelled: ${reason}`,
      }));
      dispatch(pushToast({ title: 'Pickup Cancelled', message: updated.pickupNumber, variant: 'warning' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to cancel pickup');
    }
  }
);

export const correctPickupReceiptThunk = createAsyncThunk(
  'pickups/correctReceipt',
  async ({ id, idempotencyKey, ...payload }, { dispatch, rejectWithValue }) => {
    try {
      const updated = await pickupService.correctDeliveredReceipt(id, payload, idempotencyKey);
      dispatch(addActivityLog({
        action: 'Pickup Receipt Corrected',
        entity: 'pickup',
        entityId: updated.id,
        details: `${updated.pickupNumber} actual weight corrected to ${Number(updated.actualWeightKg).toFixed(3)} KG`,
      }));
      dispatch(pushToast({ title: 'Receipt Corrected', message: updated.pickupNumber, variant: 'success' }));
      return updated;
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to correct receipt');
    }
  }
);

export const uploadPickupAttachmentThunk = createAsyncThunk(
  'pickups/uploadAttachment',
  async ({ pickupId, file, kind = 'weighbridge_slip' }, { dispatch, rejectWithValue }) => {
    try {
      const att = await pickupService.uploadPickupAttachment(pickupId, file, kind);
      dispatch(pushToast({ title: 'Attachment Uploaded', message: att.originalName || file.name, variant: 'success' }));
      return { pickupId, attachment: att };
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to upload attachment');
    }
  }
);

export const deletePickupAttachmentThunk = createAsyncThunk(
  'pickups/deleteAttachment',
  async ({ pickupId, attachmentId }, { dispatch, rejectWithValue }) => {
    try {
      await pickupService.deletePickupAttachment(pickupId, attachmentId);
      dispatch(pushToast({ title: 'Attachment Removed', variant: 'info' }));
      return { pickupId, attachmentId };
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to delete attachment');
    }
  }
);

export const fetchPickupsSummaryThunk = createAsyncThunk(
  'pickups/fetchSummary',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await pickupService.fetchPickupsSummary(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load pickup summary');
    }
  }
);

export const fetchPickupHistoryThunk = createAsyncThunk(
  'pickups/fetchHistory',
  async ({ dimension = 'person', params = {} }, { rejectWithValue }) => {
    try {
      const res = await pickupService.fetchPickupHistory(dimension, params);
      return { dimension, ...res };
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load pickup history');
    }
  }
);

export const fetchPurchaseReceiptSummaryThunk = createAsyncThunk(
  'pickups/fetchPurchaseReceiptSummary',
  async (purchaseId, { rejectWithValue }) => {
    try {
      return await pickupService.fetchPurchaseReceiptSummary(purchaseId);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load purchase receipt summary');
    }
  }
);

export const lookupTransporterVehiclesThunk = createAsyncThunk(
  'pickups/lookupVehicles',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await masterService.lookupVehicles(params);
    } catch (err) {
      return rejectError(rejectWithValue, err, 'Failed to load vehicles');
    }
  }
);
