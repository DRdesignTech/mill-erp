import { lazy } from 'react';

export const storeManagerRouteConfigs = [
  { path: '/inventory/products', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/ProductCatalogPage')) },
  { path: '/inventory/warehouses', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/WarehousesPage')) },
  { path: '/inventory/stock', permission: 'inventory.view', Component: lazy(() => import('@/pages/storeManager/StockOverviewPage')) },
  { path: '/inventory/movements', permissionsAny: ['inventory.edit', 'inventory.ledger.view', 'inventory.dispatch'], Component: lazy(() => import('@/pages/storeManager/StockMovementsPage')) },
  { path: '/inventory/transfers', permissionsAny: ['inventory.edit', 'inventory.transfer'], Component: lazy(() => import('@/pages/storeManager/StockAdjustmentsPage')) },
  { path: '/inventory/adjustments', permissionsAny: ['inventory.edit', 'inventory.adjustment.create'], Component: lazy(() => import('@/pages/storeManager/StockAdjustmentsPage')) },
  { path: '/inventory/opening', permissionsAny: ['inventory.edit', 'inventory.openingstock.post'], Component: lazy(() => import('@/pages/storeManager/StockAdjustmentsPage')) },
  // Hidden from UI (outside initial SOW scope) — backend kept intact
  // { path: '/production', permission: 'production.view', Component: lazy(() => import('@/pages/storeManager/ProductionBatchesPage')) },
];
