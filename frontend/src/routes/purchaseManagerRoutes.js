import { lazy } from 'react';

export const purchaseManagerRouteConfigs = [
  { path: '/vendors', permission: 'vendors.view', Component: lazy(() => import('@/pages/purchaseManager/VendorListPage')) },
  { path: '/vendors/new', permission: 'vendors.create', Component: lazy(() => import('@/pages/purchaseManager/VendorFormPage')) },
  { path: '/vendors/import', permission: 'vendors.import', Component: lazy(() => import('@/pages/purchaseManager/VendorImportPage')) },
  { path: '/vendors/:id', permission: 'vendors.view', Component: lazy(() => import('@/pages/purchaseManager/VendorDetailPage')) },
  { path: '/vendors/:id/edit', permission: 'vendors.edit', Component: lazy(() => import('@/pages/purchaseManager/VendorFormPage')) },
  { path: '/transporters', permission: 'vendors.view', Component: lazy(() => import('@/pages/purchaseManager/TransporterListPage')) },
  { path: '/purchase-imports/:id/review', permission: 'imports.view', Component: lazy(() => import('@/pages/purchaseManager/ImportReviewPage')) },
  { path: '/purchase-imports/templates', permission: 'imports.approve', Component: lazy(() => import('@/pages/purchaseManager/MappingTemplatesPage')) },
  { path: '/purchase-returns', permission: 'purchases.edit', Component: lazy(() => import('@/pages/purchaseManager/PurchaseReturnsPage')) },
];
