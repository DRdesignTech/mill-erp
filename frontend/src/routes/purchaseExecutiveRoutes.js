import { lazy } from 'react';

export const purchaseExecutiveRouteConfigs = [
  { path: '/purchase-imports', permission: 'imports.view', Component: lazy(() => import('@/pages/purchaseExecutive/UploadHistoryPage')) },
  { path: '/purchase-imports/new', permission: 'imports.create', Component: lazy(() => import('@/pages/purchaseExecutive/ExcelUploadPage')) },
  { path: '/purchase-imports/:id/mapping', permission: 'imports.edit', Component: lazy(() => import('@/pages/purchaseExecutive/ColumnMappingPage')) },
  { path: '/purchases', permission: 'purchases.view', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseListPage')) },
  { path: '/purchases/new', permission: 'purchases.create', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseFormPage')) },
  { path: '/purchases/:id', permission: 'purchases.view', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseDetailPage')) },
  { path: '/purchases/:id/edit', permission: 'purchases.edit', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseFormPage')) },
  { path: '/pickups', permission: 'pickups.view', Component: lazy(() => import('@/pages/purchaseExecutive/PickupListPage')) },
  { path: '/pickups/new', permission: 'pickups.create', Component: lazy(() => import('@/pages/purchaseExecutive/PickupDetailPage')) },
  { path: '/pickups/:id', permission: 'pickups.view', Component: lazy(() => import('@/pages/purchaseExecutive/PickupDetailPage')) },
];
