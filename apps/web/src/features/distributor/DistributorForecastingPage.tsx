import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Info, PackageCheck, RefreshCw, TrendingUp } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatNumber } from '../../lib/format';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/ui';

interface RecommendationItem {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  predictedNextMonthDemand: number;
  demandConfidenceRange: { lower: number; upper: number };
  demandTrend: 'GROWING' | 'STABLE' | 'DECLINING';
  supplierLeadTimeDays: number;
  safetyStock: number;
  totalStock: number;
  reservedStock: number;
  availableStock: number;
  incomingStock: number;
  openPurchaseOrderQty: number;
  recommendedProcurementQty: number;
  daysOfCover: number | null;
  riskStatus: 'SHORTAGE_RISK' | 'HEALTHY' | 'EXCESS_STOCK';
  explanation: string;
}

interface RecommendationsResponse {
  disclaimer: string;
  recommendations: RecommendationItem[];
  shortageRisks: RecommendationItem[];
  excessStock: RecommendationItem[];
  seasonalRecommendations: Array<{
    category: string;
    peakSeason: string;
    historicalUnits: number;
    recommendation: string;
  }>;
  dealerDemandTrends: Array<{
    dealerId: string;
    dealerCode: string;
    businessName: string;
    recent90dUnits: number;
    prior90dUnits: number;
    recent90dRevenue: number;
    changePct: number;
    trend: 'GROWING' | 'STABLE' | 'DECLINING';
  }>;
}

export const DistributorForecastingPage: React.FC = () => {
  const [filter, setFilter] = useState<'all' | 'shortage' | 'excess'>('all');
  const [retrainStatus, setRetrainStatus] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['distributor-inventory-recommendations'],
    queryFn: async () => {
      const res = await api.get<RecommendationsResponse>('/recommendations/inventory');
      return res.data;
    },
  });

  const retrainMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/forecasts/train');
      return res.data;
    },
    onSuccess: () => {
      setRetrainStatus('Distributor ML model retrained and forecasts refreshed.');
      refetch();
    },
    onError: (err) => {
      setRetrainStatus(getErrorMessage(err, 'Failed to trigger ML retraining.'));
    },
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        message={getErrorMessage(error, 'Failed to load ML inventory recommendations.')}
        onRetry={() => refetch()}
      />
    );
  }

  const visibleItems =
    filter === 'shortage'
      ? data.shortageRisks
      : filter === 'excess'
        ? data.excessStock
        : data.recommendations;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Demand Forecasting & Procurement Recommendations
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Distributor-isolated ML demand estimates separated from actionable procurement quantities
          </p>
        </div>
        <button
          type="button"
          onClick={() => retrainMutation.mutate()}
          disabled={retrainMutation.isPending}
          className="btn-primary inline-flex items-center gap-2 text-xs"
        >
          <RefreshCw className={`h-4 w-4 ${retrainMutation.isPending ? 'animate-spin' : ''}`} />
          {retrainMutation.isPending ? 'Retraining Model...' : 'Retrain Distributor ML Model'}
        </button>
      </div>

      {retrainStatus && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700">
          {retrainStatus}
        </div>
      )}

      {/* Explicit non-promissory forecast disclaimer */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
        <p>{data.disclaimer}</p>
      </div>

      {/* Predicted Demand vs Recommended Purchase Chart */}
      {data.recommendations.length > 0 && (
        <section className="card">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            Estimated Next-Month Demand vs. Recommended Purchase Quantity
          </h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.recommendations.slice(0, 8)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="sku" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="predictedNextMonthDemand" name="Predicted Demand (Estimate)" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="availableStock" name="Available Stock" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="recommendedProcurementQty" name="Recommended Purchase Qty" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Filter Tabs: All / Shortage Risks / Excess Stock */}
      <section className="card space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold text-slate-900">
            Explainable Procurement Recommendations
          </h2>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded-md px-3 py-1 font-medium ${filter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              All ({data.recommendations.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('shortage')}
              className={`rounded-md px-3 py-1 font-medium ${filter === 'shortage' ? 'bg-rose-600 text-white' : 'text-slate-600'}`}
            >
              Shortage Risks ({data.shortageRisks.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('excess')}
              className={`rounded-md px-3 py-1 font-medium ${filter === 'excess' ? 'bg-amber-600 text-white' : 'text-slate-600'}`}
            >
              Excess Stock ({data.excessStock.length})
            </button>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <EmptyState
            title="No items in this category"
            description="Upload Tally history and run monthly forecasting to populate recommendations."
          />
        ) : (
          <div className="space-y-3">
            {visibleItems.map((item) => (
              <article
                key={item.productId}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900">{item.productName}</h3>
                      <span className="font-mono text-xs text-slate-500">{item.sku}</span>
                      <StatusBadge
                        status={
                          item.riskStatus === 'SHORTAGE_RISK'
                            ? 'OVERDUE'
                            : item.riskStatus === 'EXCESS_STOCK'
                              ? 'PENDING'
                              : 'HEALTHY'
                        }
                      />
                    </div>
                    <p className="text-xs text-slate-500">
                      {item.category} · Lead Time: {item.supplierLeadTimeDays}d · Safety Stock:{' '}
                      {formatNumber(item.safetyStock)} · Trend: {item.demandTrend}
                    </p>
                  </div>

                  {/* Clearly separated Predicted Demand vs Recommended Purchase */}
                  <div className="flex gap-4 text-right">
                    <div className="rounded-lg bg-slate-50 px-3 py-1.5">
                      <p className="text-[11px] font-medium uppercase text-slate-500">
                        Predicted Demand (Est.)
                      </p>
                      <p className="text-base font-bold text-indigo-700">
                        {formatNumber(item.predictedNextMonthDemand)} units
                      </p>
                    </div>
                    <div className="rounded-lg bg-amber-50 px-3 py-1.5">
                      <p className="text-[11px] font-medium uppercase text-amber-800">
                        Recommended Purchase
                      </p>
                      <p className="text-base font-bold text-amber-900">
                        {formatNumber(item.recommendedProcurementQty)} units
                      </p>
                    </div>
                  </div>
                </div>

                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                  {item.explanation}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Seasonal Recommendations & Dealer-Wise Demand Trends */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card space-y-3">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Seasonal Inventory Recommendations
            </h2>
          </div>
          {data.seasonalRecommendations.length === 0 ? (
            <EmptyState title="No seasonal insights yet" description="Seasonal recommendations will appear once quarterly sales history is available." />
          ) : (
            <div className="space-y-2.5">
              {data.seasonalRecommendations.map((s) => (
                <div key={`${s.category}-${s.peakSeason}`} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-slate-900">
                    <span>{s.category}</span>
                    <span className="text-indigo-700">Peak: {s.peakSeason}</span>
                  </div>
                  <p className="mt-1 text-slate-600">{s.recommendation}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">Dealer-Wise Demand Trends</h2>
          </div>
          {data.dealerDemandTrends.length === 0 ? (
            <EmptyState title="No dealer trends yet" description="Dealer demand velocity comparisons will appear here." />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Dealer</th>
                    <th className="px-3 py-2 text-right">Recent 90d</th>
                    <th className="px-3 py-2 text-right">Change</th>
                    <th className="px-3 py-2">Trend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {data.dealerDemandTrends.map((d) => (
                    <tr key={d.dealerId}>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900">{d.businessName}</p>
                        <p className="text-slate-500">{formatCurrency(d.recent90dRevenue)}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatNumber(d.recent90dUnits)} u</td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {d.changePct >= 0 ? `+${d.changePct}%` : `${d.changePct}%`}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge
                          status={
                            d.trend === 'GROWING'
                              ? 'ACTIVE'
                              : d.trend === 'DECLINING'
                                ? 'OVERDUE'
                                : 'PENDING'
                          }
                        />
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
