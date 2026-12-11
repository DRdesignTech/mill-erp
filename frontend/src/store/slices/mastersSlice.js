import { createSlice, createAsyncThunk, createEntityAdapter } from '@reduxjs/toolkit';
import { SEED_VENDORS } from '@/dummyData/vendors';
import { SEED_CUSTOMERS } from '@/dummyData/customers';
import { SEED_TRANSPORTERS } from '@/dummyData/transporters';
import { SEED_PRODUCTS } from '@/dummyData/products';
import { SEED_WAREHOUSES } from '@/dummyData/warehouses';
import { PRODUCT_CATEGORIES } from '@/utils/constants';
import { masterService } from '@/services/masterService';
import { resetDemoAction } from '@/store/actions';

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
  loading: false,
  error: null,
});

export const saveVendorThunk = createAsyncThunk('masters/saveVendor', async (v) => masterService.saveVendor(v));
export const importVendorsThunk = createAsyncThunk('masters/importVendors', async (list) => masterService.importVendors(list));
export const saveCustomerThunk = createAsyncThunk('masters/saveCustomer', async (c) => masterService.saveCustomer(c));
export const importCustomersThunk = createAsyncThunk('masters/importCustomers', async (list) => masterService.importCustomers(list));
export const saveTransporterThunk = createAsyncThunk('masters/saveTransporter', async (t) => masterService.saveTransporter(t));
export const saveProductThunk = createAsyncThunk('masters/saveProduct', async (p) => masterService.saveProduct(p));
export const saveWarehouseThunk = createAsyncThunk('masters/saveWarehouse', async (w) => masterService.saveWarehouse(w));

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
      .addCase(saveVendorThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveVendorThunk.fulfilled, (state, action) => {
        state.loading = false;
        vendorsAdapter.upsertOne(state.vendors, action.payload);
      })
      .addCase(importVendorsThunk.fulfilled, (state, action) => {
        state.loading = false;
        vendorsAdapter.upsertMany(state.vendors, action.payload);
      })
      .addCase(saveCustomerThunk.pending, (state) => {
        state.loading = true;
      })
      .addCase(saveCustomerThunk.fulfilled, (state, action) => {
        state.loading = false;
        customersAdapter.upsertOne(state.customers, action.payload);
      })
      .addCase(importCustomersThunk.fulfilled, (state, action) => {
        state.loading = false;
        customersAdapter.upsertMany(state.customers, action.payload);
      })
      .addCase(saveTransporterThunk.fulfilled, (state, action) => {
        transportersAdapter.upsertOne(state.transporters, action.payload);
      })
      .addCase(saveProductThunk.fulfilled, (state, action) => {
        productsAdapter.upsertOne(state.products, action.payload);
      })
      .addCase(saveWarehouseThunk.fulfilled, (state, action) => {
        warehousesAdapter.upsertOne(state.warehouses, action.payload);
      })
      .addCase(resetDemoAction, () => getInitialState());
  },
});

export const { addCategory } = mastersSlice.actions;

export const vendorsSelectors = vendorsAdapter.getSelectors((state) => state.masters.vendors);
export const customersSelectors = customersAdapter.getSelectors((state) => state.masters.customers);
export const transportersSelectors = transportersAdapter.getSelectors((state) => state.masters.transporters);
export const productsSelectors = productsAdapter.getSelectors((state) => state.masters.products);
export const warehousesSelectors = warehousesAdapter.getSelectors((state) => state.masters.warehouses);

export default mastersSlice.reducer;
