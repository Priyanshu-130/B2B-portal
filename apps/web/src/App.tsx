import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import type { UserRole } from './types/api';

import { LoginPage } from './features/auth/LoginPage';
import { RegisterDealerPage } from './features/auth/RegisterDealerPage';

import { DistributorLayout } from './features/distributor/DistributorLayout';
import { DistributorDashboardPage } from './features/distributor/DistributorDashboardPage';
import { DistributorProductsPage } from './features/distributor/DistributorProductsPage';
import { DistributorInventoryPage } from './features/distributor/DistributorInventoryPage';
import { DistributorOrdersPage } from './features/distributor/DistributorOrdersPage';
import { DistributorTallyImportPage } from './features/distributor/DistributorTallyImportPage';
import { DistributorForecastingPage } from './features/distributor/DistributorForecastingPage';
import { DistributorAnalyticsPage } from './features/distributor/DistributorAnalyticsPage';

import { DealerLayout } from './features/dealer/DealerLayout';
import { DealerCataloguePage } from './features/dealer/DealerCataloguePage';
import { DealerCartPage } from './features/dealer/DealerCartPage';
import { DealerOrdersPage } from './features/dealer/DealerOrdersPage';
import { DealerInvoicesPage } from './features/dealer/DealerInvoicesPage';
import { DealerPaymentsPage } from './features/dealer/DealerPaymentsPage';

import { SuperAdminLayout } from './features/super-admin/SuperAdminLayout';
import { SuperAdminAnalyticsPage } from './features/super-admin/SuperAdminAnalyticsPage';
import { SuperAdminDistributorsPage } from './features/super-admin/SuperAdminDistributorsPage';
import { SuperAdminUsersPage } from './features/super-admin/SuperAdminUsersPage';
import { SuperAdminMonitoringPage } from './features/super-admin/SuperAdminMonitoringPage';

function homeRouteForRole(role: UserRole): string {
  if (role === 'SUPER_ADMIN') return '/super-admin';
  if (role === 'DEALER') return '/dealer';
  return '/distributor';
}

const RequireRole: React.FC<{ allowed: UserRole[]; children: React.ReactNode }> = ({
  allowed,
  children,
}) => {
  const { user, isInitializing } = useAuth();

  if (isInitializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
      </div>
    );
  }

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
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterDealerPage />} />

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
  );
}

export default App;
