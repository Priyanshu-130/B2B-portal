import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Boxes,
  Clock,
  CreditCard,
  IndianRupee,
  Package,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatDate, formatNumber } from '../../lib/format';
import type { DistributorDashboardResponse } from '../../types/api';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatCard,
  StatusBadge,
} from '../../components/ui';

export const DistributorDashboardPage: React.FC = () => {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['distributor-dashboard'],
    queryFn: async () => {
      const res = await api.get<DistributorDashboardResponse>('/dashboard/distributor');
      return res.data;
    },
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        message={getErrorMessage(error, 'Failed to load distributor dashboard.')}
        onRetry={() => refetch()}
      />
    );
  }

  const { kpis, lowStockAlerts, recentOrders } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Distributor Operations Overview
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Real-time inventory health, order pipeline, receivables, and low-stock alerts
        </p>
      </div>

      {/* 7 Core KPI Cards */}
      <section aria-label="Key performance indicators" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Products"
          value={formatNumber(kpis.totalProducts)}
          subtitle="Active catalogue SKUs"
          icon={<Package className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Total Dealers"
          value={formatNumber(kpis.totalDealers)}
          subtitle="Registered dealer accounts"
          icon={<Users className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Available Stock"
          value={formatNumber(kpis.availableStock)}
          subtitle="Units ready to allocate"
          icon={<Boxes className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          title="Reserved Stock"
          value={formatNumber(kpis.reservedStock)}
          subtitle="Committed to open orders"
          icon={<Clock className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          title="Incoming Orders"
          value={formatNumber(kpis.incomingOrders)}
          subtitle="Submitted & in-progress"
          icon={<ShoppingBag className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Pending Payments"
          value={formatCurrency(kpis.pendingPayments)}
          subtitle="Unpaid & overdue receivables"
          icon={<CreditCard className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          title="Monthly Sales"
          value={formatCurrency(kpis.monthlySales)}
          subtitle="Current month net revenue"
          icon={<IndianRupee className="h-5 w-5" />}
          tone="emerald"
        />
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Low-Stock Alerts */}
        <section className="card space-y-4" aria-labelledby="low-stock-heading">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-600" aria-hidden="true" />
              <h2 id="low-stock-heading" className="text-base font-semibold text-slate-900">
                Low-Stock Alerts
              </h2>
            </div>
            <span className="text-xs font-medium text-slate-500">
              {lowStockAlerts.length} flagged
            </span>
          </div>

          {lowStockAlerts.length === 0 ? (
            <EmptyState
              title="All stock levels healthy"
              description="No SKUs are currently at or below their reorder threshold."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">SKU / Product</th>
                    <th className="px-3 py-2.5 text-right">Available</th>
                    <th className="px-3 py-2.5 text-right">Threshold</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {lowStockAlerts.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900">{item.productName}</p>
                        <p className="text-xs text-slate-500">
                          {item.sku} · {item.warehouseCode}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-rose-600">
                        {formatNumber(item.availableQty)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {formatNumber(item.reorderThreshold)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Incoming / Recent Orders */}
        <section className="card space-y-4" aria-labelledby="recent-orders-heading">
          <h2 id="recent-orders-heading" className="text-base font-semibold text-slate-900">
            Recent Incoming Orders
          </h2>

          {recentOrders.length === 0 ? (
            <EmptyState
              title="No incoming orders yet"
              description="Orders placed by your dealers will appear here automatically."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Order</th>
                    <th className="px-3 py-2.5">Dealer</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900">{order.orderNumber}</p>
                        <p className="text-xs text-slate-500">{formatDate(order.createdAt)}</p>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{order.dealerName}</td>
                      <td className="px-3 py-2.5 text-right font-medium text-slate-900">
                        {formatCurrency(order.grandTotal)}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={order.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
