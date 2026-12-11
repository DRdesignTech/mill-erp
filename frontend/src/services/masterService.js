import { simulateApi, generateId } from '@/services/apiClient';

export const masterService = {
  saveVendor: (vendor) =>
    simulateApi(() => ({
      ...vendor,
      id: vendor.id || generateId('vnd'),
      status: vendor.status || 'Active',
    })),

  importVendors: (list) =>
    simulateApi(() =>
      list.map((v, idx) => ({
        ...v,
        id: v.id || generateId(`vnd-${idx}`),
        status: 'Active',
      }))
    ),

  saveCustomer: (customer) =>
    simulateApi(() => ({
      ...customer,
      id: customer.id || generateId('cust'),
      status: customer.status || 'Active',
    })),

  importCustomers: (list) =>
    simulateApi(() =>
      list.map((c, idx) => ({
        ...c,
        id: c.id || generateId(`cust-${idx}`),
        status: 'Active',
      }))
    ),

  saveTransporter: (transporter) =>
    simulateApi(() => ({
      ...transporter,
      id: transporter.id || generateId('trn'),
      status: transporter.status || 'Active',
    })),

  saveProduct: (product) =>
    simulateApi(() => ({
      ...product,
      id: product.id || generateId('prd'),
    })),

  saveWarehouse: (warehouse) =>
    simulateApi(() => ({
      ...warehouse,
      id: warehouse.id || generateId('wh'),
      status: warehouse.status || 'Active',
    })),
};
