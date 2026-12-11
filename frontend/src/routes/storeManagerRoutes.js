import { lazy } from 'react';

export const storeManagerRouteConfigs = [
  { path: '/inventory/products', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/ProductCatalogPage')) },
  { path: '/inventory/warehouses', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/WarehousesPage')) },
  { path: '/inventory/stock', permission: 'inventory.view', Component: lazy(() => import('@/pages/storeManager/StockOverviewPage')) },
  { path: '/inventory/movements', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/StockMovementsPage')) },
  { path: '/inventory/transfers', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/StockAdjustmentsPage')) },
  { path: '/inventory/adjustments', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/StockAdjustmentsPage')) },
  { path: '/inventory/opening', permission: 'inventory.edit', Component: lazy(() => import('@/pages/storeManager/StockAdjustmentsPage')) },
  { path: '/production', permission: 'production.view', Component: lazy(() => import('@/pages/storeManager/ProductionBatchesPage')) },
];
