import { createSlice } from '@reduxjs/toolkit';
import { resetDemoAction } from '@/store/actions';
import {
  fetchPickupsThunk,
  fetchPickupByIdThunk,
  savePickupThunk,
  markPickedUpThunk,
  markInTransitThunk,
  changePickupStatusThunk,
  deliverPickupThunk,
  cancelPickupThunk,
  correctPickupReceiptThunk,
  uploadPickupAttachmentThunk,
  deletePickupAttachmentThunk,
  fetchPickupsSummaryThunk,
  fetchPickupHistoryThunk,
  fetchPurchaseReceiptSummaryThunk,
  lookupTransporterVehiclesThunk,
} from '@/store/thunks/pickupThunks';

const getInitialState = () => ({
  pickups: [],
  pickupsMeta: { page: 1, pageSize: 25, total: 0 },
  selectedPickup: null,
  summary: null,
  historyByDimension: {
    person: [],
    vehicle: [],
    vendor: [],
    product: [],
  },
  purchaseReceiptSummary: null,
  vehiclesLookup: [],
  loading: false,
  saving: false,
  error: null,
});

function upsertPickup(state, pickup) {
  if (!pickup) return;
  const idx = state.pickups.findIndex((p) => p.id === pickup.id);
  if (idx >= 0) {
    state.pickups[idx] = { ...state.pickups[idx], ...pickup };
  } else {
    state.pickups.unshift(pickup);
  }
  if (state.selectedPickup?.id === pickup.id) {
    state.selectedPickup = pickup;
  }
}

const pickupsSlice = createSlice({
  name: 'pickups',
  initialState: getInitialState(),
  reducers: {
    clearSelectedPickup(state) {
      state.selectedPickup = null;
    },
    clearPickupsError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(resetDemoAction, () => getInitialState())
      .addCase(fetchPickupsThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPickupsThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.pickups = action.payload.items || [];
        state.pickupsMeta = action.payload.meta || state.pickupsMeta;
      })
      .addCase(fetchPickupsThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(fetchPickupByIdThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPickupByIdThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedPickup = action.payload;
        upsertPickup(state, action.payload);
      })
      .addCase(fetchPickupByIdThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(savePickupThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
        state.selectedPickup = action.payload;
      })
      .addCase(markPickedUpThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
      })
      .addCase(markInTransitThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
      })
      .addCase(changePickupStatusThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
      })
      .addCase(deliverPickupThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
      })
      .addCase(cancelPickupThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
      })
      .addCase(correctPickupReceiptThunk.fulfilled, (state, action) => {
        state.saving = false;
        upsertPickup(state, action.payload);
      })
      .addCase(uploadPickupAttachmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        const { pickupId, attachment } = action.payload;
        if (state.selectedPickup?.id === pickupId) {
          const prev = Array.isArray(state.selectedPickup.attachments) ? state.selectedPickup.attachments : [];
          state.selectedPickup.attachments = [attachment, ...prev];
        }
      })
      .addCase(deletePickupAttachmentThunk.fulfilled, (state, action) => {
        state.saving = false;
        const { pickupId, attachmentId } = action.payload;
        if (state.selectedPickup?.id === pickupId && Array.isArray(state.selectedPickup.attachments)) {
          state.selectedPickup.attachments = state.selectedPickup.attachments.filter((a) => a.id !== attachmentId);
        }
      })
      .addCase(fetchPickupsSummaryThunk.fulfilled, (state, action) => {
        state.summary = action.payload;
      })
      .addCase(fetchPickupHistoryThunk.fulfilled, (state, action) => {
        const { dimension, items } = action.payload;
        if (state.historyByDimension && dimension) {
          state.historyByDimension[dimension] = items || [];
        }
      })
      .addCase(fetchPurchaseReceiptSummaryThunk.pending, (state) => {
        state.purchaseReceiptSummary = null;
      })
      .addCase(fetchPurchaseReceiptSummaryThunk.fulfilled, (state, action) => {
        state.purchaseReceiptSummary = action.payload;
      })
      .addCase(lookupTransporterVehiclesThunk.fulfilled, (state, action) => {
        state.vehiclesLookup = Array.isArray(action.payload) ? action.payload : [];
      })
      .addMatcher(
        (action) =>
          action.type.startsWith('pickups/') &&
          !action.type.startsWith('pickups/fetch') &&
          !action.type.startsWith('pickups/lookup') &&
          action.type.endsWith('/pending'),
        (state) => {
          state.saving = true;
          state.error = null;
        }
      )
      .addMatcher(
        (action) =>
          action.type.startsWith('pickups/') &&
          !action.type.startsWith('pickups/fetch') &&
          !action.type.startsWith('pickups/lookup') &&
          action.type.endsWith('/rejected'),
        (state, action) => {
          state.saving = false;
          state.error = action.payload?.message || action.error?.message;
        }
      );
  },
});

export const { clearSelectedPickup, clearPickupsError } = pickupsSlice.actions;
export default pickupsSlice.reducer;
