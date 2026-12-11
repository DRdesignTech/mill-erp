import { lazy } from 'react';

export const ownerRouteConfigs = [
  { path: '/admin/users', permission: 'admin.users', Component: lazy(() => import('@/pages/owner/UsersPage')) },
  { path: '/admin/roles', permission: 'admin.roles', Component: lazy(() => import('@/pages/owner/RolesPage')) },
  { path: '/admin/activity', permission: 'admin.activity', Component: lazy(() => import('@/pages/owner/ActivityLogPage')) },
  { path: '/admin/approvals', permission: 'admin.approvals', Component: lazy(() => import('@/pages/owner/ApprovalSettingsPage')) },
  { path: '/admin/settings', permission: 'admin.settings', Component: lazy(() => import('@/pages/owner/CompanySettingsPage')) },
];
