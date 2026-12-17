import { lazy } from 'react';

export const purchaseExecutiveRouteConfigs = [
  { path: '/purchase-imports', permissionsAny: ['imports.view', 'imports.purchases.view'], Component: lazy(() => import('@/pages/purchaseExecutive/UploadHistoryPage')) },
  { path: '/purchase-imports/new', permissionsAny: ['imports.create', 'imports.purchases.upload'], Component: lazy(() => import('@/pages/purchaseExecutive/ExcelUploadPage')) },
  { path: '/purchase-imports/:id/mapping', permissionsAny: ['imports.edit', 'imports.purchases.review'], Component: lazy(() => import('@/pages/purchaseExecutive/ColumnMappingPage')) },
  { path: '/purchases', permission: 'purchases.view', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseListPage')) },
  { path: '/purchases/new', permission: 'purchases.create', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseFormPage')) },
  { path: '/purchases/:id', permission: 'purchases.view', Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseDetailPage')) },
  { path: '/purchases/:id/edit', permissionsAny: ['purchases.edit', 'purchases.update'], Component: lazy(() => import('@/pages/purchaseExecutive/PurchaseFormPage')) },
  { path: '/pickups', permissionsAny: ['pickups.view', 'pickups.view.all'], Component: lazy(() => import('@/pages/purchaseExecutive/PickupListPage')) },
  { path: '/pickups/new', permission: 'pickups.create', Component: lazy(() => import('@/pages/purchaseExecutive/PickupDetailPage')) },
  { path: '/pickups/:id', permissionsAny: ['pickups.view', 'pickups.view.all'], Component: lazy(() => import('@/pages/purchaseExecutive/PickupDetailPage')) },
];
