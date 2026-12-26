import { lazy } from 'react';

export const purchaseManagerRouteConfigs = [
  { path: '/vendors', permission: 'vendors.view', Component: lazy(() => import('@/pages/purchaseManager/VendorListPage')) },
  { path: '/vendors/new', permission: 'vendors.create', Component: lazy(() => import('@/pages/purchaseManager/VendorFormPage')) },
  { path: '/vendors/import', permission: 'vendors.import', Component: lazy(() => import('@/pages/purchaseManager/VendorImportPage')) },
  { path: '/vendors/:id', permission: 'vendors.view', Component: lazy(() => import('@/pages/purchaseManager/VendorDetailPage')) },
  { path: '/vendors/:id/edit', permission: 'vendors.edit', Component: lazy(() => import('@/pages/purchaseManager/VendorFormPage')) },
  { path: '/transporters', permission: 'vendors.view', Component: lazy(() => import('@/pages/purchaseManager/TransporterListPage')) },
  { path: '/purchase-imports/:id/review', permissionsAny: ['imports.view', 'imports.purchases.view', 'imports.purchases.review'], Component: lazy(() => import('@/pages/purchaseManager/ImportReviewPage')) },
  { path: '/purchase-imports/templates', permissionsAny: ['imports.approve', 'imports.templates.manage', 'imports.purchases.view'], Component: lazy(() => import('@/pages/purchaseManager/MappingTemplatesPage')) },
  { path: '/purchase-imports/templates/new', permissionsAny: ['imports.approve', 'imports.templates.manage'], Component: lazy(() => import('@/pages/purchaseManager/MappingTemplateFormPage')) },
  { path: '/purchase-imports/templates/:id/edit', permissionsAny: ['imports.approve', 'imports.templates.manage'], Component: lazy(() => import('@/pages/purchaseManager/MappingTemplateFormPage')) },
  { path: '/purchase-returns', permissionsAny: ['purchases.edit', 'purchases.return.view'], Component: lazy(() => import('@/pages/purchaseManager/PurchaseReturnsPage')) },
  { path: '/purchase-returns/new', permissionsAny: ['purchases.edit', 'purchases.return.create'], Component: lazy(() => import('@/pages/purchaseManager/PurchaseReturnFormPage')) },
  { path: '/purchase-returns/:id/edit', permissionsAny: ['purchases.edit', 'purchases.return.create'], Component: lazy(() => import('@/pages/purchaseManager/PurchaseReturnFormPage')) },
];
