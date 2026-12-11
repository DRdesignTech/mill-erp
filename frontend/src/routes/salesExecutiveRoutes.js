import { lazy } from 'react';

export const salesExecutiveRouteConfigs = [
  { path: '/customers', permission: 'customers.view', Component: lazy(() => import('@/pages/salesExecutive/CustomerListPage')) },
  { path: '/customers/new', permission: 'customers.create', Component: lazy(() => import('@/pages/salesExecutive/CustomerFormPage')) },
  { path: '/customers/import', permission: 'customers.import', Component: lazy(() => import('@/pages/salesExecutive/CustomerImportPage')) },
  { path: '/customers/:id', permission: 'customers.view', Component: lazy(() => import('@/pages/salesExecutive/CustomerDetailPage')) },
  { path: '/customers/:id/edit', permission: 'customers.edit', Component: lazy(() => import('@/pages/salesExecutive/CustomerFormPage')) },
  { path: '/sales/invoices', permission: 'sales.view', Component: lazy(() => import('@/pages/salesExecutive/InvoiceListPage')) },
  { path: '/sales/invoices/new', permission: 'sales.create', Component: lazy(() => import('@/pages/salesExecutive/InvoiceFormPage')) },
  { path: '/sales/invoices/:id', permission: 'sales.view', Component: lazy(() => import('@/pages/salesExecutive/InvoiceDetailPage')) },
  { path: '/sales/invoices/:id/edit', permission: 'sales.edit', Component: lazy(() => import('@/pages/salesExecutive/InvoiceFormPage')) },
];
