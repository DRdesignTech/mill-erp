import {
  apiRequest,
  apiDownload,
  triggerBlobDownload,
  buildQueryString,
} from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

const UNIT_FROM_API = {
  KG: 'KG',
  QUINTAL: 'Quintal',
  TON: 'Ton',
  BAG: 'Bag',
};

const UNIT_TO_API = {
  KG: 'KG',
  QUINTAL: 'QUINTAL',
  Quintal: 'QUINTAL',
  TON: 'TON',
  Ton: 'TON',
  BAG: 'BAG',
  Bag: 'BAG',
};

function parsePaymentTermsDays(terms, fallback = 0) {
  if (typeof terms === 'number' && Number.isFinite(terms)) return terms;
  const str = String(terms || '').trim().toLowerCase();
  if (!str || str === 'immediate' || str === 'advance' || str === 'not applicable') return 0;
  const match = str.match(/(\d+)/);
  return match ? Number(match[1]) : fallback;
}

function cleanOptional(obj) {
  const out = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined && v !== '') out[k] = v;
  });
  return out;
}

export function normalizeParty(party) {
  if (!party) return null;
  const addressParts = [
    party.addressLine1,
    party.addressLine2,
    party.city,
    party.state,
    party.pincode,
  ].filter(Boolean);
  const openingNum = Number(party.openingBalance || 0);
  const creditNum = Number(party.creditLimit || 0);
  const days = party.paymentTermsDays ?? 0;

  return {
    ...party,
    status: party.isActive === false ? 'Inactive' : 'Active',
    address: party.address || addressParts.join(', ') || party.billingAddress || '',
    vendorType: party.vendorType?.name || party.vendorTypeName || party.vendorType || '',
    paymentTerms:
      party.paymentTermsNote || (days === 0 ? 'Immediate' : `${days} Days`),
    creditLimitPaise:
      party.creditLimitPaise ?? Math.round(creditNum * 100),
    openingBalancePaise:
      party.openingBalancePaise ?? Math.round(openingNum * 100),
    stateCode: party.gstin ? party.gstin.slice(0, 2) : party.stateCode || '27',
    vehicles: Array.isArray(party.vehicles) ? party.vehicles : [],
    bankAccounts: Array.isArray(party.bankAccounts) ? party.bankAccounts : [],
  };
}

export function normalizeProduct(product) {
  if (!product) return null;
  const standardRateRupees =
    product.standardRate !== undefined && product.standardRate !== null && product.standardRate !== ''
      ? Number(product.standardRate)
      : null;
  const defaultRatePerQuintalPaise =
    standardRateRupees !== null && Number.isFinite(standardRateRupees)
      ? Math.round(standardRateRupees * 100)
      : product.defaultRatePerQuintalPaise ?? 0;

  return {
    ...product,
    sku: product.code || product.sku || '',
    category: product.category?.name || product.categoryName || product.category || '',
    hsn: product.hsnCode || product.hsn || '',
    defaultUnit: UNIT_FROM_API[product.unit] || product.defaultUnit || 'Quintal',
    gstRate: Number(product.gstRate ?? 0),
    standardRate: standardRateRupees,
    minStockKg: Number(product.minStock ?? product.minStockKg ?? 0),
    defaultRatePerQuintalPaise,
    status: product.isActive === false ? 'Inactive' : 'Active',
  };
}

export function normalizeWarehouse(wh) {
  if (!wh) return null;
  const capacityNum =
    wh.capacityKg !== undefined && wh.capacityKg !== null && wh.capacityKg !== ''
      ? Number(wh.capacityKg)
      : 200000;
  return {
    ...wh,
    location: wh.address || wh.location || '',
    status: wh.isActive === false ? 'Inactive' : 'Active',
    capacityKg: Number.isFinite(capacityNum) ? capacityNum : 200000,
    managerName: wh.managerName || 'Store In-Charge',
  };
}

function buildPartyPayload(party, type) {
  const openingRupees =
    party.openingBalance !== undefined
      ? Number(party.openingBalance)
      : Number((party.openingBalancePaise || 0) / 100);
  const creditRupees =
    party.creditLimit !== undefined
      ? Number(party.creditLimit)
      : party.creditLimitPaise !== undefined
        ? Number(party.creditLimitPaise / 100)
        : undefined;

  const defaultSide = type === 'CUSTOMER' ? 'DR' : 'CR';
  const payload = cleanOptional({
    name: party.name?.trim(),
    contactPerson: party.contactPerson?.trim(),
    mobile: party.mobile?.trim(),
    email: party.email?.trim(),
    addressLine1: (party.addressLine1 ?? party.address)?.trim(),
    addressLine2: party.addressLine2?.trim(),
    city: party.city?.trim(),
    state: party.state?.trim(),
    pincode: party.pincode?.trim(),
    gstin: party.gstin ? party.gstin.trim().toUpperCase() : undefined,
    pan: party.pan ? party.pan.trim().toUpperCase() : undefined,
    vendorTypeId: type === 'VENDOR' ? party.vendorTypeId : undefined,
    billingAddress: party.billingAddress?.trim(),
    shippingAddress: party.shippingAddress?.trim(),
    paymentTermsDays: parsePaymentTermsDays(
      party.paymentTerms ?? party.paymentTermsDays,
      0
    ),
    paymentTermsNote: party.paymentTerms?.trim() || party.paymentTermsNote?.trim(),
    openingBalance: openingRupees,
    openingBalanceSide:
      openingRupees > 0 ? party.openingBalanceSide || defaultSide : undefined,
    notes: party.notes?.trim(),
    allowDuplicate: party.allowDuplicate === true ? true : undefined,
  });

  if (type === 'CUSTOMER' && creditRupees !== undefined) {
    payload.creditLimit = creditRupees;
  }
  if (!party.id) {
    payload.type = type;
  } else if (party.version !== undefined) {
    payload.version = party.version;
  }
  return payload;
}

export const masterService = {
  // ---- Vendor Types ----
  listVendorTypes: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.VENDOR_TYPES}${buildQueryString(params)}`, { method: 'GET' }),

  createVendorType: (payload) =>
    apiRequest(API_ENDPOINTS.VENDOR_TYPES, { method: 'POST', body: payload }),

  updateVendorType: (id, payload) =>
    apiRequest(`${API_ENDPOINTS.VENDOR_TYPES}/${id}`, { method: 'PATCH', body: payload }),

  // ---- Product Categories ----
  listProductCategories: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.PRODUCT_CATEGORIES}${buildQueryString(params)}`, { method: 'GET' }),

  createProductCategory: (payload) =>
    apiRequest(API_ENDPOINTS.PRODUCT_CATEGORIES, { method: 'POST', body: payload }),

  updateProductCategory: (id, payload) =>
    apiRequest(`${API_ENDPOINTS.PRODUCT_CATEGORIES}/${id}`, { method: 'PATCH', body: payload }),

  // ---- Products ----
  async listProducts(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.PRODUCTS}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return {
      items: (res.data || []).map(normalizeProduct),
      meta: res.meta,
    };
  },

  async getProduct(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PRODUCTS}/${id}`, { method: 'GET' });
    return normalizeProduct(data);
  },

  async saveProduct(product) {
    const rawCode = (product.code ?? product.sku)?.trim();
    const hasRateRupees =
      product.rateRupees !== undefined && product.rateRupees !== null && String(product.rateRupees).trim() !== '';
    const standardRateValue =
      product.standardRate !== undefined
        ? product.standardRate
        : hasRateRupees
        ? Number(product.rateRupees)
        : product.defaultRatePerQuintalPaise !== undefined && product.defaultRatePerQuintalPaise !== null
        ? Number((Number(product.defaultRatePerQuintalPaise) / 100).toFixed(2))
        : undefined;

    const body = cleanOptional({
      code: rawCode ? rawCode.toUpperCase() : undefined,
      categoryId: product.categoryId,
      name: product.name?.trim(),
      unit: UNIT_TO_API[product.unit || product.defaultUnit] || 'QUINTAL',
      bagWeightKg: product.bagWeightKg ? Number(product.bagWeightKg) : undefined,
      hsnCode: (product.hsnCode ?? product.hsn)?.trim(),
      gstRate: product.gstRate !== undefined ? Number(product.gstRate) : 0,
      standardRate:
        standardRateValue !== undefined && standardRateValue !== null && Number.isFinite(Number(standardRateValue))
          ? Number(standardRateValue)
          : null,
      minStock: Number(product.minStock ?? product.minStockKg ?? 0),
    });

    if (product.id) {
      if (product.version !== undefined) body.version = product.version;
      const updated = await apiRequest(`${API_ENDPOINTS.PRODUCTS}/${product.id}`, {
        method: 'PATCH',
        body,
      });
      return normalizeProduct(updated);
    }

    const created = await apiRequest(API_ENDPOINTS.PRODUCTS, {
      method: 'POST',
      body,
    });
    return normalizeProduct(created);
  },

  async activateProduct(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PRODUCTS}/${id}/activate`, { method: 'POST' });
    return normalizeProduct(data);
  },

  async deactivateProduct(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PRODUCTS}/${id}/deactivate`, { method: 'POST' });
    return normalizeProduct(data);
  },

  // ---- Warehouses ----
  async listWarehouses(params = {}) {
    const data = await apiRequest(
      `${API_ENDPOINTS.WAREHOUSES}${buildQueryString(params)}`,
      { method: 'GET' }
    );
    return (data || []).map(normalizeWarehouse);
  },

  async saveWarehouse(warehouse) {
    const rawCode = warehouse.code?.trim();
    const body = cleanOptional({
      code: rawCode ? rawCode.toUpperCase() : undefined,
      name: warehouse.name?.trim(),
      address: (warehouse.address ?? warehouse.location)?.trim(),
      capacityKg:
        warehouse.capacityKg !== undefined && warehouse.capacityKg !== null && warehouse.capacityKg !== ''
          ? Number(warehouse.capacityKg)
          : undefined,
      managerName: warehouse.managerName?.trim(),
      isDefault: warehouse.isDefault,
    });
    if (warehouse.id) {
      if (warehouse.version !== undefined) body.version = warehouse.version;
      const updated = await apiRequest(`${API_ENDPOINTS.WAREHOUSES}/${warehouse.id}`, {
        method: 'PATCH',
        body,
      });
      return normalizeWarehouse(updated);
    }
    const created = await apiRequest(API_ENDPOINTS.WAREHOUSES, {
      method: 'POST',
      body,
    });
    return normalizeWarehouse(created);
  },

  async makeWarehouseDefault(id) {
    const data = await apiRequest(`${API_ENDPOINTS.WAREHOUSES}/${id}/make-default`, { method: 'POST' });
    return normalizeWarehouse(data);
  },

  async activateWarehouse(id) {
    const data = await apiRequest(`${API_ENDPOINTS.WAREHOUSES}/${id}/activate`, { method: 'POST' });
    return normalizeWarehouse(data);
  },

  async deactivateWarehouse(id) {
    const data = await apiRequest(`${API_ENDPOINTS.WAREHOUSES}/${id}/deactivate`, { method: 'POST' });
    return normalizeWarehouse(data);
  },

  // ---- Company Bank Accounts ----
  listCompanyBankAccounts: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.COMPANY_BANKS}${buildQueryString(params)}`, { method: 'GET' }),

  createCompanyBankAccount: (payload) =>
    apiRequest(API_ENDPOINTS.COMPANY_BANKS, { method: 'POST', body: payload }),

  updateCompanyBankAccount: (id, payload) =>
    apiRequest(`${API_ENDPOINTS.COMPANY_BANKS}/${id}`, { method: 'PATCH', body: payload }),

  makeCompanyBankDefault: (id) =>
    apiRequest(`${API_ENDPOINTS.COMPANY_BANKS}/${id}/make-default`, { method: 'POST' }),

  deactivateCompanyBankAccount: (id) =>
    apiRequest(`${API_ENDPOINTS.COMPANY_BANKS}/${id}/deactivate`, { method: 'POST' }),

  activateCompanyBankAccount: (id) =>
    apiRequest(`${API_ENDPOINTS.COMPANY_BANKS}/${id}/activate`, { method: 'POST' }),

  deleteCompanyBankAccount: (id) =>
    apiRequest(`${API_ENDPOINTS.COMPANY_BANKS}/${id}`, { method: 'DELETE' }),

  // ---- Parties (Vendors / Customers / Transporters) ----
  async listParties(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.PARTIES}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return {
      items: (res.data || []).map(normalizeParty),
      meta: res.meta,
    };
  },

  async getParty(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PARTIES}/${id}`, { method: 'GET' });
    return normalizeParty(data);
  },

  async getPartySummary(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PARTIES}/${id}/summary`, { method: 'GET' });
    return {
      ...data,
      party: normalizeParty(data?.party),
    };
  },

  async saveParty(party, type) {
    const body = buildPartyPayload(party, type);
    if (party.id) {
      const updated = await apiRequest(`${API_ENDPOINTS.PARTIES}/${party.id}`, {
        method: 'PATCH',
        body,
      });
      return normalizeParty(updated);
    }
    const partyType = body.type || type;
    const createEndpoint =
      partyType === 'VENDOR'
        ? `${API_ENDPOINTS.PARTIES}/vendor`
        : partyType === 'CUSTOMER'
          ? `${API_ENDPOINTS.PARTIES}/customer`
          : partyType === 'TRANSPORTER'
            ? `${API_ENDPOINTS.PARTIES}/transporter`
            : API_ENDPOINTS.PARTIES;
    const created = await apiRequest(createEndpoint, {
      method: 'POST',
      body,
    });
    return normalizeParty(created);
  },

  saveVendor(vendor) {
    return masterService.saveParty(vendor, 'VENDOR');
  },

  saveCustomer(customer) {
    return masterService.saveParty(customer, 'CUSTOMER');
  },

  saveTransporter(transporter) {
    return masterService.saveParty(transporter, 'TRANSPORTER');
  },

  async activateParty(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PARTIES}/${id}/activate`, { method: 'POST' });
    return normalizeParty(data);
  },

  async deactivateParty(id) {
    const data = await apiRequest(`${API_ENDPOINTS.PARTIES}/${id}/deactivate`, { method: 'POST' });
    return normalizeParty(data);
  },

  // ---- Party Bank Accounts ----
  listPartyBankAccounts: (partyId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts`, { method: 'GET' }),

  createPartyBankAccount: (partyId, payload) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts`, { method: 'POST', body: payload }),

  updatePartyBankAccount: (partyId, bankId, payload) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts/${bankId}`, { method: 'PATCH', body: payload }),

  makePartyBankPrimary: (partyId, bankId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts/${bankId}/make-primary`, { method: 'POST' }),

  activatePartyBankAccount: (partyId, bankId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts/${bankId}/activate`, { method: 'POST' }),

  deactivatePartyBankAccount: (partyId, bankId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts/${bankId}/deactivate`, { method: 'POST' }),

  activatePartyBankAccount: (partyId, bankId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/bank-accounts/${bankId}/activate`, { method: 'POST' }),

  // ---- Party Vehicles (Transporters) ----
  listPartyVehicles: (partyId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/vehicles`, { method: 'GET' }),

  createPartyVehicle: (partyId, payload) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/vehicles`, { method: 'POST', body: payload }),

  updatePartyVehicle: (partyId, vehicleId, payload) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/vehicles/${vehicleId}`, { method: 'PATCH', body: payload }),

  deactivatePartyVehicle: (partyId, vehicleId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/vehicles/${vehicleId}/deactivate`, { method: 'POST' }),

  activatePartyVehicle: (partyId, vehicleId) =>
    apiRequest(`${API_ENDPOINTS.PARTIES}/${partyId}/vehicles/${vehicleId}/activate`, { method: 'POST' }),

  // ---- Lookups ----
  lookupParties: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.LOOKUPS.PARTIES}${buildQueryString(params)}`, { method: 'GET' }),

  lookupProducts: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.LOOKUPS.PRODUCTS}${buildQueryString(params)}`, { method: 'GET' }),

  lookupWarehouses: () =>
    apiRequest(API_ENDPOINTS.LOOKUPS.WAREHOUSES, { method: 'GET' }),

  lookupVendorTypes: () =>
    apiRequest(API_ENDPOINTS.LOOKUPS.VENDOR_TYPES, { method: 'GET' }),

  // ---- Party Bulk Import ----
  async downloadPartyImportTemplate(type) {
    const { blob, filename } = await apiDownload(
      `${API_ENDPOINTS.PARTY_IMPORT}/template${buildQueryString({ type })}`,
      `${String(type || 'party').toLowerCase()}_import_template.xlsx`
    );
    triggerBlobDownload(blob, filename);
  },

  uploadPartyImport(file, type) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', type);
    return apiRequest(API_ENDPOINTS.PARTY_IMPORT, {
      method: 'POST',
      body: formData,
    });
  },

  getPartyImportBatch: (batchId) =>
    apiRequest(`${API_ENDPOINTS.PARTY_IMPORT}/${batchId}`, { method: 'GET' }),

  getPartyImportRows: (batchId, params = {}) =>
    apiRequest(
      `${API_ENDPOINTS.PARTY_IMPORT}/${batchId}/rows${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    ),

  async downloadPartyImportErrors(batchId) {
    const { blob, filename } = await apiDownload(
      `${API_ENDPOINTS.PARTY_IMPORT}/${batchId}/errors.csv`,
      `import_errors_${batchId}.csv`
    );
    triggerBlobDownload(blob, filename);
  },

  commitPartyImport: (batchId) =>
    apiRequest(`${API_ENDPOINTS.PARTY_IMPORT}/${batchId}/commit`, { method: 'POST' }),

  lookupVehicles: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.LOOKUPS.VEHICLES}${buildQueryString(params)}`, {
      method: 'GET',
    }),
};
