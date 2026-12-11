import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_PICKUPS } from '@/dummyData/pickups';
import { pickupService } from '@/services/pickupService';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';

const getInitialState = () => ({
  pickups: SEED_PICKUPS,
  nextPickupSeq: SEED_PICKUPS.length + 1,
  loading: false,
  error: null,
});

export const savePickupThunk = createAsyncThunk('pickups/savePickup', async (pickup, { getState }) => {
  const seq = getState().pickups.nextPickupSeq;
  return pickupService.savePickup({
    ...pickup,
    pickupNumber: pickup.pickupNumber || formatVoucherNumber(VOUCHER_PREFIXES.pickup, seq),
  });
});

const pickupsSlice = createSlice({
  name: 'pickups',
  initialState: getInitialState(),
  reducers: {
    updatePickupRecord(state, action) {
      const idx = state.pickups.findIndex((p) => p.id === action.payload.id);
      if (idx >= 0) {
        state.pickups[idx] = { ...state.pickups[idx], ...action.payload };
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(savePickupThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(savePickupThunk.fulfilled, (state, action) => {
        state.loading = false;
        const idx = state.pickups.findIndex((p) => p.id === action.payload.id);
        if (idx >= 0) {
          state.pickups[idx] = action.payload;
        } else {
          state.pickups.unshift(action.payload);
          state.nextPickupSeq += 1;
        }
      })
      .addCase(savePickupThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message;
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export const { updatePickupRecord } = pickupsSlice.actions;
export default pickupsSlice.reducer;
