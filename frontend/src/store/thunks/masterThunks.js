import { createAsyncThunk } from '@reduxjs/toolkit';
import { masterService } from '@/services/masterService';
import { extractErrorInfo } from '@/services/apiClient';

function rejectError(err, fallback, rejectWithValue) {
  const info = extractErrorInfo(err, fallback);
  return rejectWithValue({
    ...info,
    details: err?.details || null,
  });
}

// ---- Parties (Vendors / Customers / Transporters) ----
export const fetchPartiesThunk = createAsyncThunk(
  'masters/fetchParties',
  async (params = {}, { rejectWithValue }) => {
    try {
      const res = await masterService.listParties({ pageSize: 100, ...params });
      return { type: params.type, items: res.items, meta: res.meta };
    } catch (err) {
      return rejectError(err, 'Failed to load parties', rejectWithValue);
    }
  }
);

export const saveVendorThunk = createAsyncThunk(
  'masters/saveVendor',
  async (vendor, { rejectWithValue }) => {
    try {
      return await masterService.saveVendor(vendor);
    } catch (err) {
      return rejectError(err, 'Failed to save vendor', rejectWithValue);
    }
  }
);

export const saveCustomerThunk = createAsyncThunk(
  'masters/saveCustomer',
  async (customer, { rejectWithValue }) => {
    try {
      return await masterService.saveCustomer(customer);
    } catch (err) {
      return rejectError(err, 'Failed to save customer', rejectWithValue);
    }
  }
);

export const saveTransporterThunk = createAsyncThunk(
  'masters/saveTransporter',
  async (transporter, { rejectWithValue }) => {
    try {
      return await masterService.saveTransporter(transporter);
    } catch (err) {
      return rejectError(err, 'Failed to save transporter', rejectWithValue);
    }
  }
);

export const togglePartyActiveThunk = createAsyncThunk(
  'masters/togglePartyActive',
  async ({ id, activate }, { rejectWithValue }) => {
    try {
      return activate
        ? await masterService.activateParty(id)
        : await masterService.deactivateParty(id);
    } catch (err) {
      return rejectError(err, 'Failed to update party status', rejectWithValue);
    }
  }
);

// ---- Vendor Types ----
export const fetchVendorTypesThunk = createAsyncThunk(
  'masters/fetchVendorTypes',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await masterService.listVendorTypes(params);
    } catch (err) {
      return rejectError(err, 'Failed to load vendor types', rejectWithValue);
    }
  }
);

export const createVendorTypeThunk = createAsyncThunk(
  'masters/createVendorType',
  async (payload, { rejectWithValue }) => {
    try {
      return await masterService.createVendorType(payload);
    } catch (err) {
      return rejectError(err, 'Failed to create vendor type', rejectWithValue);
    }
  }
);

export const updateVendorTypeThunk = createAsyncThunk(
  'masters/updateVendorType',
  async ({ id, ...payload }, { rejectWithValue }) => {
    try {
      return await masterService.updateVendorType(id, payload);
    } catch (err) {
      return rejectError(err, 'Failed to update vendor type', rejectWithValue);
    }
  }
);

// ---- Product Categories & Products ----
export const fetchProductCategoriesThunk = createAsyncThunk(
  'masters/fetchProductCategories',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await masterService.listProductCategories(params);
    } catch (err) {
      return rejectError(err, 'Failed to load product categories', rejectWithValue);
    }
  }
);

export const createProductCategoryThunk = createAsyncThunk(
  'masters/createProductCategory',
  async (payload, { rejectWithValue }) => {
    try {
      return await masterService.createProductCategory(payload);
    } catch (err) {
      return rejectError(err, 'Failed to create category', rejectWithValue);
    }
  }
);

export const updateProductCategoryThunk = createAsyncThunk(
  'masters/updateProductCategory',
  async ({ id, ...payload }, { rejectWithValue }) => {
    try {
      return await masterService.updateProductCategory(id, payload);
    } catch (err) {
      return rejectError(err, 'Failed to update category', rejectWithValue);
    }
  }
);

export const fetchProductsThunk = createAsyncThunk(
  'masters/fetchProducts',
  async (params = {}, { rejectWithValue }) => {
    try {
      const res = await masterService.listProducts({ pageSize: 100, ...params });
      return res.items;
    } catch (err) {
      return rejectError(err, 'Failed to load products', rejectWithValue);
    }
  }
);

export const saveProductThunk = createAsyncThunk(
  'masters/saveProduct',
  async (product, { rejectWithValue }) => {
    try {
      return await masterService.saveProduct(product);
    } catch (err) {
      return rejectError(err, 'Failed to save product', rejectWithValue);
    }
  }
);

export const toggleProductActiveThunk = createAsyncThunk(
  'masters/toggleProductActive',
  async ({ id, activate }, { rejectWithValue }) => {
    try {
      return activate
        ? await masterService.activateProduct(id)
        : await masterService.deactivateProduct(id);
    } catch (err) {
      return rejectError(err, 'Failed to update product status', rejectWithValue);
    }
  }
);

// ---- Warehouses ----
export const fetchWarehousesThunk = createAsyncThunk(
  'masters/fetchWarehouses',
  async (params = {}, { rejectWithValue }) => {
    try {
      return await masterService.listWarehouses(params);
    } catch (err) {
      return rejectError(err, 'Failed to load warehouses', rejectWithValue);
    }
  }
);

export const saveWarehouseThunk = createAsyncThunk(
  'masters/saveWarehouse',
  async (warehouse, { rejectWithValue }) => {
    try {
      return await masterService.saveWarehouse(warehouse);
    } catch (err) {
      return rejectError(err, 'Failed to save warehouse', rejectWithValue);
    }
  }
);

export const makeWarehouseDefaultThunk = createAsyncThunk(
  'masters/makeWarehouseDefault',
  async (id, { rejectWithValue }) => {
    try {
      return await masterService.makeWarehouseDefault(id);
    } catch (err) {
      return rejectError(err, 'Failed to set default warehouse', rejectWithValue);
    }
  }
);

export const toggleWarehouseActiveThunk = createAsyncThunk(
  'masters/toggleWarehouseActive',
  async ({ id, activate }, { rejectWithValue }) => {
    try {
      return activate
        ? await masterService.activateWarehouse(id)
        : await masterService.deactivateWarehouse(id);
    } catch (err) {
      return rejectError(err, 'Failed to update warehouse status', rejectWithValue);
    }
  }
);
