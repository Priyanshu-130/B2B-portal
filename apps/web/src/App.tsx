import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import type { UserRole } from './types/api';

// Code-split route chunks for fast initial bundle load
const LoginPage = lazy(() =>
  import('./features/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterDealerPage = lazy(() =>
  import('./features/auth/RegisterDealerPage').then((m) => ({ default: m.RegisterDealerPage }))
);
const PasswordResetPage = lazy(() =>
  import('./features/auth/PasswordResetPage').then((m) => ({ default: m.PasswordResetPage }))
);
const AcceptInvitePage = lazy(() =>
  import('./features/auth/AcceptInvitePage').then((m) => ({ default: m.AcceptInvitePage }))
);

const DistributorLayout = lazy(() =>
  import('./features/distributor/DistributorLayout').then((m) => ({ default: m.DistributorLayout }))
);
const DistributorDashboardPage = lazy(() =>
  import('./features/distributor/DistributorDashboardPage').then((m) => ({
    default: m.DistributorDashboardPage,
  }))
);
const DistributorProductsPage = lazy(() =>
  import('./features/distributor/DistributorProductsPage').then((m) => ({
    default: m.DistributorProductsPage,
  }))
);
const DistributorInventoryPage = lazy(() =>
  import('./features/distributor/DistributorInventoryPage').then((m) => ({
    default: m.DistributorInventoryPage,
  }))
);
const DistributorOrdersPage = lazy(() =>
  import('./features/distributor/DistributorOrdersPage').then((m) => ({
    default: m.DistributorOrdersPage,
  }))
);
const DistributorDealersPage = lazy(() =>
  import('./features/distributor/DistributorDealersPage').then((m) => ({
    default: m.DistributorDealersPage,
  }))
);
const DistributorPurchaseOrdersPage = lazy(() =>
  import('./features/distributor/DistributorPurchaseOrdersPage').then((m) => ({
    default: m.DistributorPurchaseOrdersPage,
  }))
);
const DistributorTallyImportPage = lazy(() =>
  import('./features/distributor/DistributorTallyImportPage').then((m) => ({
    default: m.DistributorTallyImportPage,
  }))
);
const DistributorForecastingPage = lazy(() =>
  import('./features/distributor/DistributorForecastingPage').then((m) => ({
    default: m.DistributorForecastingPage,
  }))
);
const DistributorAnalyticsPage = lazy(() =>
  import('./features/distributor/DistributorAnalyticsPage').then((m) => ({
    default: m.DistributorAnalyticsPage,
  }))
);

const DealerLayout = lazy(() =>
  import('./features/dealer/DealerLayout').then((m) => ({ default: m.DealerLayout }))
);
const DealerCataloguePage = lazy(() =>
  import('./features/dealer/DealerCataloguePage').then((m) => ({ default: m.DealerCataloguePage }))
);
const DealerCartPage = lazy(() =>
  import('./features/dealer/DealerCartPage').then((m) => ({ default: m.DealerCartPage }))
);
const DealerOrdersPage = lazy(() =>
  import('./features/dealer/DealerOrdersPage').then((m) => ({ default: m.DealerOrdersPage }))
);
const DealerInvoicesPage = lazy(() =>
  import('./features/dealer/DealerInvoicesPage').then((m) => ({ default: m.DealerInvoicesPage }))
);
const DealerPaymentsPage = lazy(() =>
  import('./features/dealer/DealerPaymentsPage').then((m) => ({ default: m.DealerPaymentsPage }))
);

const SuperAdminLayout = lazy(() =>
  import('./features/super-admin/SuperAdminLayout').then((m) => ({ default: m.SuperAdminLayout }))
);
const SuperAdminAnalyticsPage = lazy(() =>
  import('./features/super-admin/SuperAdminAnalyticsPage').then((m) => ({
    default: m.SuperAdminAnalyticsPage,
  }))
);
const SuperAdminDistributorsPage = lazy(() =>
  import('./features/super-admin/SuperAdminDistributorsPage').then((m) => ({
    default: m.SuperAdminDistributorsPage,
  }))
);
const SuperAdminUsersPage = lazy(() =>
  import('./features/super-admin/SuperAdminUsersPage').then((m) => ({
    default: m.SuperAdminUsersPage,
  }))
);
const SuperAdminMonitoringPage = lazy(() =>
  import('./features/super-admin/SuperAdminMonitoringPage').then((m) => ({
    default: m.SuperAdminMonitoringPage,
  }))
);

function homeRouteForRole(role: UserRole): string {
  if (role === 'SUPER_ADMIN') return '/super-admin';
  if (role === 'DEALER') return '/dealer';
  return '/distributor';
}

const PageLoader: React.FC = () => (
  <div className="flex min-h-screen items-center justify-center bg-slate-50">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
  </div>
);

const RequireRole: React.FC<{ allowed: UserRole[]; children: React.ReactNode }> = ({
  allowed,
  children,
}) => {
  const { user, isInitializing } = useAuth();

  if (isInitializing) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (!allowed.includes(user.role)) return <Navigate to={homeRouteForRole(user.role)} replace />;
  return <>{children}</>;
};

const RootRedirect: React.FC = () => {
  const { user, isInitializing } = useAuth();
  if (isInitializing) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={homeRouteForRole(user.role)} replace />;
};

export function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterDealerPage />} />
        <Route path="/forgot-password" element={<PasswordResetPage />} />
        <Route path="/reset-password" element={<PasswordResetPage />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />

        {/* DISTRIBUTOR & DISTRIBUTOR STAFF */}
        <Route
          path="/distributor"
          element={
            <RequireRole allowed={['DISTRIBUTOR', 'DISTRIBUTOR_STAFF']}>
              <DistributorLayout />
            </RequireRole>
          }
        >
          <Route index element={<DistributorDashboardPage />} />
          <Route path="products" element={<DistributorProductsPage />} />
          <Route path="inventory" element={<DistributorInventoryPage />} />
          <Route path="orders" element={<DistributorOrdersPage />} />
          <Route path="dealers" element={<DistributorDealersPage />} />
          <Route path="purchase-orders" element={<DistributorPurchaseOrdersPage />} />
          <Route path="tally-import" element={<DistributorTallyImportPage />} />
          <Route path="forecasting" element={<DistributorForecastingPage />} />
          <Route path="analytics" element={<DistributorAnalyticsPage />} />
        </Route>

        {/* DEALER */}
        <Route
          path="/dealer"
          element={
            <RequireRole allowed={['DEALER']}>
              <DealerLayout />
            </RequireRole>
          }
        >
          <Route index element={<DealerCataloguePage />} />
          <Route path="cart" element={<DealerCartPage />} />
          <Route path="orders" element={<DealerOrdersPage />} />
          <Route path="invoices" element={<DealerInvoicesPage />} />
          <Route path="payments" element={<DealerPaymentsPage />} />
        </Route>

        {/* SUPER ADMIN */}
        <Route
          path="/super-admin"
          element={
            <RequireRole allowed={['SUPER_ADMIN']}>
              <SuperAdminLayout />
            </RequireRole>
          }
        >
          <Route index element={<SuperAdminAnalyticsPage />} />
          <Route path="distributors" element={<SuperAdminDistributorsPage />} />
          <Route path="users" element={<SuperAdminUsersPage />} />
          <Route path="monitoring" element={<SuperAdminMonitoringPage />} />
        </Route>

        <Route path="*" element={<RootRedirect />} />
      </Routes>
    </Suspense>
  );
}

export default App;
