import { createSlice, createEntityAdapter } from '@reduxjs/toolkit';
import { SEED_VENDORS } from '@/dummyData/vendors';
import { SEED_CUSTOMERS } from '@/dummyData/customers';
import { SEED_TRANSPORTERS } from '@/dummyData/transporters';
import { SEED_PRODUCTS } from '@/dummyData/products';
import { SEED_WAREHOUSES } from '@/dummyData/warehouses';
import { PRODUCT_CATEGORIES } from '@/utils/constants';
import { resetDemoAction } from '@/store/actions';
import {
  fetchPartiesThunk,
  saveVendorThunk,
  saveCustomerThunk,
  saveTransporterThunk,
  togglePartyActiveThunk,
  fetchVendorTypesThunk,
  createVendorTypeThunk,
  updateVendorTypeThunk,
  fetchProductCategoriesThunk,
  createProductCategoryThunk,
  updateProductCategoryThunk,
  fetchProductsThunk,
  saveProductThunk,
  toggleProductActiveThunk,
  fetchWarehousesThunk,
  saveWarehouseThunk,
  makeWarehouseDefaultThunk,
  toggleWarehouseActiveThunk,
} from '@/store/thunks/masterThunks';

export const vendorsAdapter = createEntityAdapter();
export const customersAdapter = createEntityAdapter();
export const transportersAdapter = createEntityAdapter();
export const productsAdapter = createEntityAdapter();
export const warehousesAdapter = createEntityAdapter();

const getInitialState = () => ({
  vendors: vendorsAdapter.setAll(vendorsAdapter.getInitialState(), SEED_VENDORS),
  customers: customersAdapter.setAll(customersAdapter.getInitialState(), SEED_CUSTOMERS),
  transporters: transportersAdapter.setAll(transportersAdapter.getInitialState(), SEED_TRANSPORTERS),
  products: productsAdapter.setAll(productsAdapter.getInitialState(), SEED_PRODUCTS),
  warehouses: warehousesAdapter.setAll(warehousesAdapter.getInitialState(), SEED_WAREHOUSES),
  categories: [...PRODUCT_CATEGORIES],
  categoryItems: [],
  vendorTypes: [],
  loading: false,
  error: null,
});

function upsertPartyByType(state, party) {
  if (!party) return;
  if (party.type === 'CUSTOMER') {
    customersAdapter.upsertOne(state.customers, party);
  } else if (party.type === 'TRANSPORTER') {
    transportersAdapter.upsertOne(state.transporters, party);
  } else {
    vendorsAdapter.upsertOne(state.vendors, party);
  }
}

const mastersSlice = createSlice({
  name: 'masters',
  initialState: getInitialState(),
  reducers: {
    addCategory(state, action) {
      const name = String(action.payload || '').trim();
      if (name && !state.categories.includes(name)) {
        state.categories.push(name);
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPartiesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchPartiesThunk.fulfilled, (state, action) => {
        state.loading = false;
        const { type, items } = action.payload;
        if (type === 'VENDOR') {
          vendorsAdapter.setAll(state.vendors, items);
        } else if (type === 'CUSTOMER') {
          customersAdapter.setAll(state.customers, items);
        } else if (type === 'TRANSPORTER') {
          transportersAdapter.setAll(state.transporters, items);
        }
      })
      .addCase(fetchPartiesThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveVendorThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(saveVendorThunk.fulfilled, (state, action) => {
        state.loading = false;
        vendorsAdapter.upsertOne(state.vendors, action.payload);
      })
      .addCase(saveVendorThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveCustomerThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(saveCustomerThunk.fulfilled, (state, action) => {
        state.loading = false;
        customersAdapter.upsertOne(state.customers, action.payload);
      })
      .addCase(saveCustomerThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveTransporterThunk.fulfilled, (state, action) => {
        transportersAdapter.upsertOne(state.transporters, action.payload);
      })
      .addCase(togglePartyActiveThunk.fulfilled, (state, action) => {
        upsertPartyByType(state, action.payload);
      })
      .addCase(fetchVendorTypesThunk.fulfilled, (state, action) => {
        state.vendorTypes = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(createVendorTypeThunk.fulfilled, (state, action) => {
        if (action.payload) state.vendorTypes.push(action.payload);
      })
      .addCase(updateVendorTypeThunk.fulfilled, (state, action) => {
        const updated = action.payload;
        if (updated) {
          const idx = state.vendorTypes.findIndex((t) => t.id === updated.id);
          if (idx >= 0) state.vendorTypes[idx] = updated;
          else state.vendorTypes.push(updated);
        }
      })
      .addCase(fetchProductCategoriesThunk.fulfilled, (state, action) => {
        const items = Array.isArray(action.payload) ? action.payload : [];
        state.categoryItems = items;
        if (items.length) {
          state.categories = items.map((c) => c.name);
        }
      })
      .addCase(createProductCategoryThunk.fulfilled, (state, action) => {
        const created = action.payload;
        if (created) {
          state.categoryItems.push(created);
          if (created.name && !state.categories.includes(created.name)) {
            state.categories.push(created.name);
          }
        }
      })
      .addCase(updateProductCategoryThunk.fulfilled, (state, action) => {
        const updated = action.payload;
        if (updated) {
          const idx = state.categoryItems.findIndex((c) => c.id === updated.id);
          if (idx >= 0) state.categoryItems[idx] = updated;
          state.categories = state.categoryItems.map((c) => c.name);
        }
      })
      .addCase(fetchProductsThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchProductsThunk.fulfilled, (state, action) => {
        state.loading = false;
        productsAdapter.setAll(state.products, action.payload);
      })
      .addCase(fetchProductsThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveProductThunk.fulfilled, (state, action) => {
        productsAdapter.upsertOne(state.products, action.payload);
      })
      .addCase(toggleProductActiveThunk.fulfilled, (state, action) => {
        productsAdapter.upsertOne(state.products, action.payload);
      })
      .addCase(fetchWarehousesThunk.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchWarehousesThunk.fulfilled, (state, action) => {
        state.loading = false;
        warehousesAdapter.setAll(state.warehouses, action.payload);
      })
      .addCase(fetchWarehousesThunk.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.message || action.error?.message;
      })
      .addCase(saveWarehouseThunk.fulfilled, (state, action) => {
        warehousesAdapter.upsertOne(state.warehouses, action.payload);
      })
      .addCase(makeWarehouseDefaultThunk.fulfilled, (state, action) => {
        const updated = action.payload;
        if (updated) {
          const all = warehousesAdapter.getSelectors().selectAll(state.warehouses).map((w) => ({
            ...w,
            isDefault: w.id === updated.id,
          }));
          warehousesAdapter.setAll(state.warehouses, all);
        }
      })
      .addCase(toggleWarehouseActiveThunk.fulfilled, (state, action) => {
        warehousesAdapter.upsertOne(state.warehouses, action.payload);
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export const { addCategory } = mastersSlice.actions;

export {
  fetchPartiesThunk,
  saveVendorThunk,
  saveCustomerThunk,
  saveTransporterThunk,
  togglePartyActiveThunk,
  fetchVendorTypesThunk,
  createVendorTypeThunk,
  updateVendorTypeThunk,
  fetchProductCategoriesThunk,
  createProductCategoryThunk,
  updateProductCategoryThunk,
  fetchProductsThunk,
  saveProductThunk,
  toggleProductActiveThunk,
  fetchWarehousesThunk,
  saveWarehouseThunk,
  makeWarehouseDefaultThunk,
  toggleWarehouseActiveThunk,
};

export const vendorsSelectors = vendorsAdapter.getSelectors((state) => state.masters.vendors);
export const customersSelectors = customersAdapter.getSelectors((state) => state.masters.customers);
export const transportersSelectors = transportersAdapter.getSelectors((state) => state.masters.transporters);
export const productsSelectors = productsAdapter.getSelectors((state) => state.masters.products);
export const warehousesSelectors = warehousesAdapter.getSelectors((state) => state.masters.warehouses);

export default mastersSlice.reducer;
