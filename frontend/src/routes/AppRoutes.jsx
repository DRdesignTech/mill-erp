import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router';
import LoginPage from '@/pages/common/LoginPage';
import AuthLayout from '@/components/layout/AuthLayout';
import AppLayout from '@/components/layout/AppLayout';
import ProtectedRoute from '@/routes/ProtectedRoute';
import { AppShellSkeleton } from '@/components/ui/Skeleton';
import { ownerRouteConfigs } from '@/routes/ownerRoutes';
import { purchaseManagerRouteConfigs } from '@/routes/purchaseManagerRoutes';
import { purchaseExecutiveRouteConfigs } from '@/routes/purchaseExecutiveRoutes';
import { storeManagerRouteConfigs } from '@/routes/storeManagerRoutes';
import { salesExecutiveRouteConfigs } from '@/routes/salesExecutiveRoutes';
import { accountantRouteConfigs } from '@/routes/accountantRoutes';

const SessionExpiredPage = lazy(() => import('@/pages/common/SessionExpiredPage'));
const Error403Page = lazy(() => import('@/pages/common/Error403Page'));
const Error404Page = lazy(() => import('@/pages/common/Error404Page'));
const ProfilePage = lazy(() => import('@/pages/common/ProfilePage'));
const DashboardPage = lazy(() => import('@/pages/common/DashboardPage'));
const ApprovalsInboxPage = lazy(() => import('@/pages/common/ApprovalsInboxPage'));
const ReportsPage = lazy(() => import('@/pages/common/ReportsPage'));
const NotificationsPage = lazy(() => import('@/pages/common/NotificationsPage'));
const DocumentsPage = lazy(() => import('@/pages/common/DocumentsPage'));
const UserGuidePage = lazy(() => import('@/pages/common/UserGuidePage'));

const ROLE_ROUTE_CONFIGS = [
  ...ownerRouteConfigs,
  ...purchaseManagerRouteConfigs,
  ...purchaseExecutiveRouteConfigs,
  ...storeManagerRouteConfigs,
  ...salesExecutiveRouteConfigs,
  ...accountantRouteConfigs,
];

export default function AppRoutes() {
  return (
    <BrowserRouter>
      <Suspense fallback={<AppShellSkeleton />}>
        <Routes>
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<LoginPage key="login" />} />
          <Route path="/forgot-password" element={<LoginPage key="forgot" initialView="forgot" />} />
          <Route path="/reset-password" element={<LoginPage key="reset" initialView="reset" />} />

          <Route element={<AuthLayout />}>
            <Route path="/session-expired" element={<SessionExpiredPage />} />
          </Route>

          <Route path="/guide" element={<UserGuidePage />} />

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route
              path="/approvals"
              element={
                <ProtectedRoute permissionsAny={['purchases.approve', 'purchases.return.approve', 'imports.purchases.approve', 'receipts.approve', 'payments.approve']}>
                  <ApprovalsInboxPage />
                </ProtectedRoute>
              }
            />
            <Route path="/reports" element={<ProtectedRoute permission="reports.view"><ReportsPage /></ProtectedRoute>} />
            <Route path="/reports/:type" element={<ProtectedRoute permission="reports.view"><ReportsPage /></ProtectedRoute>} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/documents" element={<ProtectedRoute permission="documents.view"><DocumentsPage /></ProtectedRoute>} />
            <Route path="/403" element={<Error403Page />} />

            {ROLE_ROUTE_CONFIGS.map((routeCfg) => {
              const RouteComponent = routeCfg.Component;
              return (
                <Route
                  key={routeCfg.path}
                  path={routeCfg.path}
                  element={
                    <ProtectedRoute permission={routeCfg.permission} permissionsAny={routeCfg.permissionsAny}>
                      <RouteComponent />
                    </ProtectedRoute>
                  }
                />
              );
            })}

            <Route path="*" element={<Error404Page />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
