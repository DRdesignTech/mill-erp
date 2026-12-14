import { createAsyncThunk } from '@reduxjs/toolkit';
import { getActorMeta } from '@/store/thunks/actorHelper';
import { delay } from '@/services/apiClient';

export const markPickupDeliveredThunk = createAsyncThunk(
  'pickups/markDelivered',
  async ({ id, actualWeightKg, weighbridgeSlip, remarks }, { getState, rejectWithValue }) => {
    try {
      await delay(260);
      const actor = getActorMeta(getState);
      const pickup = getState().pickups.pickups.find((p) => p.id === id);
      const weight = Number(actualWeightKg);
      const formattedWeight = weight.toFixed(3);

      return {
        id,
        status: 'Delivered',
        actualWeightKg: weight,
        deliveredAt: new Date().toISOString(),
        weighbridgeSlip: weighbridgeSlip || pickup?.weighbridgeSlip,
        remarks: remarks ?? pickup?.remarks,
        metaFeedback: {
          activityLog: {
            ...actor,
            module: 'Pickup',
            action: 'Delivered',
            details: `Delivered ${pickup?.pickupNumber || id} (${formattedWeight} KG) to ${pickup?.deliveryLocation || 'godown'}`,
          },
          notification: {
            type: 'Material Received',
            title: 'Material received at mill',
            message: `${pickup?.pickupNumber || 'Pickup'} delivered — ${formattedWeight} KG added to stock.`,
            route: `/pickups/${id}`,
            roles: ['OW', 'PM', 'PE', 'SM'],
          },
          toast: { type: 'success', title: 'Delivery Recorded', message: `Stock increased by ${formattedWeight} KG.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to mark pickup delivered');
    }
  }
);
