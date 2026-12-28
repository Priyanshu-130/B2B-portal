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
import { CreditCard, Globe2, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatNumber } from '../../lib/format';
import { EmptyState, ErrorState, LoadingSkeleton, StatCard } from '../../components/ui';

interface BusinessAnalyticsResponse {
  monthlySales: Array<{ month: string; revenue: number; units: number }>;
  yearlySales: Array<{ year: string; revenue: number; units: number }>;
  productSales: Array<{ sku: string; name: string; category: string; unitsSold: number; revenue: number }>;
  bestSellingProducts: Array<{ sku: string; name: string; unitsSold: number; revenue: number }>;
  slowMovingProducts: Array<{ sku: string; name: string; category: string; onHandQty: number; unitsSold90d: number }>;
  dealerSales: Array<{ dealerCode: string; businessName: string; unitsSold: number; revenue: number }>;
  regionSales: Array<{ region: string; revenue: number; units: number }>;
  seasonalPatterns: Array<{ seasonLabel: string; revenue: number; units: number; seasonalIndex: number }>;
  pendingPayments: {
    totalPending: number;
    unpaidInvoicesCount: number;
    aging: { days0To30: number; days31To60: number; days60Plus: number };
  };
  inventoryTurnover: {
    turnoverRatio: number;
    daysInventoryOnHand: number | null;
    annualUnitsSold: number;
    currentOnHandUnits: number;
    currentStockValue: number;
  };
}

export const DistributorAnalyticsPage: React.FC = () => {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['distributor-business-analytics'],
    queryFn: async () => {
      const res = await api.get<BusinessAnalyticsResponse>('/analytics/business');
      return res.data;
    },
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        message={getErrorMessage(error, 'Failed to load business analytics.')}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Business Analytics & Inventory Health
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Monthly & yearly sales, region/dealer/product mix, seasonal patterns, receivables aging,
          and inventory turnover
        </p>
      </div>

      {/* Key Financial & Turnover KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Inventory Turnover"
          value={`${data.inventoryTurnover.turnoverRatio}×`}
          subtitle={
            data.inventoryTurnover.daysInventoryOnHand
              ? `~${data.inventoryTurnover.daysInventoryOnHand} days on hand`
              : 'Annualized stock velocity'
          }
          icon={<RefreshCw className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Stock Valuation"
          value={formatCurrency(data.inventoryTurnover.currentStockValue)}
          subtitle={`${formatNumber(data.inventoryTurnover.currentOnHandUnits)} units on hand`}
          icon={<TrendingUp className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          title="Pending Payments"
          value={formatCurrency(data.pendingPayments.totalPending)}
          subtitle={`${data.pendingPayments.unpaidInvoicesCount} unpaid invoice(s)`}
          icon={<CreditCard className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          title="Overdue (>60 Days)"
          value={formatCurrency(data.pendingPayments.aging.days60Plus)}
          subtitle={`31–60d: ${formatCurrency(data.pendingPayments.aging.days31To60)}`}
          icon={<Globe2 className="h-5 w-5" />}
          tone="amber"
        />
      </section>

      {/* Monthly Sales + Seasonal Patterns */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Monthly Sales Trend</h2>
          {data.monthlySales.length === 0 ? (
            <EmptyState title="No monthly sales" description="Import Tally history or complete orders to see trends." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.monthlySales}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                  <Tooltip formatter={(val) => formatCurrency(Number(val))} />
                  <Legend />
                  <Area type="monotone" dataKey="revenue" name="Monthly Revenue (INR)" stroke="#4f46e5" fill="#e0e7ff" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Seasonal Sales Patterns (Quarterly)</h2>
          {data.seasonalPatterns.length === 0 ? (
            <EmptyState title="No seasonal data yet" description="Multi-quarter history will highlight seasonal peaks." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.seasonalPatterns}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="seasonLabel" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                  <Tooltip formatter={(val) => formatCurrency(Number(val))} />
                  <Legend />
                  <Bar dataKey="revenue" name="Quarter Revenue (INR)" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Yearly Sales + Region-Wise Sales */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Yearly Sales Summary</h2>
          {data.yearlySales.length === 0 ? (
            <EmptyState title="No yearly sales yet" description="Annual totals will appear here." />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Year</th>
                    <th className="px-3 py-2 text-right">Units Sold</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {data.yearlySales.map((y) => (
                    <tr key={y.year}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">{y.year}</td>
                      <td className="px-3 py-2.5 text-right">{formatNumber(y.units)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(y.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Region-Wise Sales</h2>
          {data.regionSales.length === 0 ? (
            <EmptyState title="No regional data yet" description="Sales by region/state will aggregate here." />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Region / State</th>
                    <th className="px-3 py-2 text-right">Units</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {data.regionSales.map((r) => (
                    <tr key={r.region}>
                      <td className="px-3 py-2.5 font-medium text-slate-900">{r.region}</td>
                      <td className="px-3 py-2.5 text-right">{formatNumber(r.units)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(r.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Best-Selling vs Slow-Moving Products */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">Best-Selling Products</h2>
          </div>
          {data.bestSellingProducts.length === 0 ? (
            <EmptyState title="No product sales yet" description="Top products will rank here." />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Units</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {data.bestSellingProducts.map((p) => (
                    <tr key={p.sku}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">{p.sku}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatNumber(p.unitsSold)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(p.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card space-y-3">
          <div className="flex items-center gap-2">
            <TrendingDown className="h-4 w-4 text-amber-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Slow-Moving Products (Last 90 Days)
            </h2>
          </div>
          {data.slowMovingProducts.length === 0 ? (
            <EmptyState title="No slow-moving stock flagged" description="Stocked SKUs with low 90-day velocity appear here." />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">On Hand</th>
                    <th className="px-3 py-2 text-right">90d Sold</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {data.slowMovingProducts.map((p) => (
                    <tr key={p.sku}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">{p.sku} · {p.category}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-amber-700">
                        {formatNumber(p.onHandQty)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {formatNumber(p.unitsSold90d)}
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
