import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { SEED_OPENING_STOCK, SEED_STOCK_MOVEMENTS, SEED_PRODUCTION_BATCHES } from '@/dummyData/inventoryOps';
import { inventoryService } from '@/services/inventoryService';
import { resetDemoAction } from '@/store/actions';

const getInitialState = () => ({
  openingStock: SEED_OPENING_STOCK,
  stockMovements: SEED_STOCK_MOVEMENTS,
  productionBatches: SEED_PRODUCTION_BATCHES,
  nextBatchSeq: 17,
  loading: false,
  error: null,
});

export const saveMovementThunk = createAsyncThunk('inventory/saveMovement', async (mv) =>
  inventoryService.saveMovement(mv)
);

export const saveOpeningStockThunk = createAsyncThunk('inventory/saveOpeningStock', async (entry) =>
  inventoryService.saveOpeningStock(entry)
);

export const saveProductionBatchThunk = createAsyncThunk('inventory/saveProductionBatch', async (batch, { getState }) => {
  const seq = getState().inventory.nextBatchSeq;
  return inventoryService.saveProductionBatch({
    ...batch,
    batchNumber: batch.batchNumber || `MILL/26-27/${String(seq).padStart(4, '0')}`,
  });
});

const inventorySlice = createSlice({
  name: 'inventory',
  initialState: getInitialState(),
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(saveMovementThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveMovementThunk.fulfilled, (state, action) => {
        state.loading = false;
        state.stockMovements.unshift(action.payload);
      })
      .addCase(saveOpeningStockThunk.fulfilled, (state, action) => {
        const idx = state.openingStock.findIndex(
          (o) => o.productId === action.payload.productId && o.warehouseId === action.payload.warehouseId
        );
        if (idx >= 0) state.openingStock[idx] = action.payload;
        else state.openingStock.push(action.payload);
      })
      .addCase(saveProductionBatchThunk.fulfilled, (state, action) => {
        const idx = state.productionBatches.findIndex((b) => b.id === action.payload.id);
        if (idx >= 0) {
          state.productionBatches[idx] = action.payload;
        } else {
          state.productionBatches.unshift(action.payload);
          state.nextBatchSeq += 1;
        }
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export default inventorySlice.reducer;
