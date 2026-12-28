import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Building2, IndianRupee, Package, ShoppingBag, Users } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatNumber } from '../../lib/format';
import type { PlatformAnalyticsResponse } from '../../types/api';
import { EmptyState, ErrorState, LoadingSkeleton, StatCard } from '../../components/ui';

export const SuperAdminAnalyticsPage: React.FC = () => {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['platform-analytics'],
    queryFn: async () => {
      const res = await api.get<PlatformAnalyticsResponse>('/platform/analytics');
      return res.data;
    },
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        message={getErrorMessage(error, 'Failed to load platform analytics.')}
        onRetry={() => refetch()}
      />
    );
  }

  const { kpis, monthlyTrend, tenantBreakdown } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Platform Analytics</h1>
        <p className="mt-1 text-sm text-slate-600">
          Aggregate multi-tenant growth, GMV, and distributor performance metrics
        </p>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          title="Distributors"
          value={`${kpis.activeTenants} / ${kpis.totalTenants}`}
          subtitle="Active tenants"
          icon={<Building2 className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Total Users"
          value={formatNumber(kpis.totalUsers)}
          subtitle={`${formatNumber(kpis.totalDealers)} dealers`}
          icon={<Users className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Catalogue SKUs"
          value={formatNumber(kpis.totalProducts)}
          subtitle="Across all tenants"
          icon={<Package className="h-5 w-5" />}
          tone="slate"
        />
        <StatCard
          title="Total Orders"
          value={formatNumber(kpis.totalOrders)}
          subtitle="Platform-wide"
          icon={<ShoppingBag className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          title="Platform GMV"
          value={formatCurrency(kpis.totalGmv)}
          subtitle="Cumulative net sales"
          icon={<IndianRupee className="h-5 w-5" />}
          tone="emerald"
        />
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Monthly Platform GMV</h2>
          {monthlyTrend.length === 0 ? (
            <EmptyState title="No platform sales trend yet" description="Sales across distributors will aggregate here." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#475569' }}
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip formatter={(val) => formatCurrency(Number(val))} />
                  <Legend />
                  <Area type="monotone" dataKey="revenue" name="Platform GMV (INR)" stroke="#4f46e5" fill="#e0e7ff" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            Top Distributors by Revenue
          </h2>
          {tenantBreakdown.length === 0 ? (
            <EmptyState title="No distributors onboarded" description="Provision a distributor to view breakdown." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={tenantBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#475569' }}
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip formatter={(val) => formatCurrency(Number(val))} />
                  <Legend />
                  <Bar dataKey="revenue" name="Net Revenue (INR)" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
