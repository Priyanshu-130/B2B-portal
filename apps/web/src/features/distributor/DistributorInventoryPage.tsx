import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search, SlidersHorizontal } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import type { PaginationMeta } from '../../types/api';
import { DataTable, FeedbackBanner, Modal, StatusBadge } from '../../components/ui';

interface InventoryBucketRow {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  category: string;
  warehouseCode: string;
  totalStock: number;
  availableStock: number;
  reservedStock: number;
  soldStock: number;
  returnedStock: number;
  damagedStock: number;
  incomingStock: number;
  reorderThreshold: number;
  isLowStock: boolean;
}

interface MovementRow {
  id: string;
  sku: string;
  product_name: string;
  warehouse_code: string;
  movement_type: string;
  qty_delta: string;
  available_after: string;
  reserved_after: string;
  total_after: string;
  reason: string | null;
  created_at: string;
}

export const DistributorInventoryPage: React.FC = () => {
  const [tab, setTab] = useState<'balances' | 'movements'>('balances');
  const [page, setPage] = useState(1);
  const [movPage, setMovPage] = useState(1);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState<InventoryBucketRow | null>(null);
  const [adjustAction, setAdjustAction] = useState<
    'PURCHASE_IN' | 'INCOMING_ADDED' | 'RETURN_IN' | 'DAMAGED_MARK' | 'ADJUSTMENT'
  >('PURCHASE_IN');
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  const queryClient = useQueryClient();

  const balancesQuery = useQuery({
    queryKey: ['distributor-inventory', page, search, lowStockOnly],
    queryFn: async () => {
      const res = await api.get<{ data: InventoryBucketRow[]; pagination: PaginationMeta }>(
        '/inventory',
        {
          params: {
            page,
            limit: 15,
            search: search || undefined,
            lowStock: lowStockOnly ? 'true' : undefined,
          },
        }
      );
      return res.data;
    },
    enabled: tab === 'balances',
  });

  const movementsQuery = useQuery({
    queryKey: ['distributor-stock-movements', movPage],
    queryFn: async () => {
      const res = await api.get<{ data: MovementRow[]; pagination: PaginationMeta }>(
        '/inventory/movements',
        { params: { page: movPage, limit: 20 } }
      );
      return res.data;
    },
    enabled: tab === 'movements',
  });

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (!adjustTarget) return;
      await api.post('/inventory/adjust', {
        productId: adjustTarget.productId,
        warehouseCode: adjustTarget.warehouseCode,
        action: adjustAction,
        quantity: Number(adjustQty),
        reason: adjustReason || undefined,
      });
    },
    onSuccess: () => {
      setAdjustTarget(null);
      setAdjustReason('');
      setFeedback({ kind: 'success', msg: 'Stock updated and movement recorded atomically.' });
      queryClient.invalidateQueries({ queryKey: ['distributor-inventory'] });
      queryClient.invalidateQueries({ queryKey: ['distributor-stock-movements'] });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Inventory & Stock Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track total, available, reserved, sold, returned, damaged, and incoming stock
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('balances')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'balances' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Stock Balances
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'movements' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Movement History
          </button>
        </div>
      </div>

      {feedback && (
        <FeedbackBanner
          kind={feedback.kind}
          message={feedback.msg}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {tab === 'balances' ? (
        <section className="card space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                aria-label="Search inventory"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search SKU or product..."
                className="input-field pl-9"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => {
                  setLowStockOnly(e.target.checked);
                  setPage(1);
                }}
              />
              Low-stock alerts only
            </label>
          </div>

          <DataTable
            loading={balancesQuery.isLoading}
            error={balancesQuery.error ? getErrorMessage(balancesQuery.error) : null}
            onRetry={() => balancesQuery.refetch()}
            rows={balancesQuery.data?.data ?? []}
            pagination={balancesQuery.data?.pagination}
            onPageChange={setPage}
            emptyTitle="No inventory records"
            emptyDescription="Create products with opening stock to begin tracking inventory."
            columns={[
              {
                key: 'product',
                header: 'Product / WH',
                render: (r) => (
                  <div>
                    <p className="font-semibold text-slate-900">{r.productName}</p>
                    <p className="text-xs text-slate-500">
                      {r.sku} · {r.warehouseCode}
                    </p>
                  </div>
                ),
              },
              { key: 'total', header: 'Total', align: 'right', render: (r) => formatNumber(r.totalStock) },
              {
                key: 'avail',
                header: 'Available',
                align: 'right',
                render: (r) => (
                  <span className={r.isLowStock ? 'font-bold text-rose-600' : 'font-semibold text-emerald-700'}>
                    {formatNumber(r.availableStock)}
                  </span>
                ),
              },
              { key: 'res', header: 'Reserved', align: 'right', render: (r) => formatNumber(r.reservedStock) },
              { key: 'sold', header: 'Sold', align: 'right', render: (r) => formatNumber(r.soldStock) },
              { key: 'ret', header: 'Returned', align: 'right', render: (r) => formatNumber(r.returnedStock) },
              { key: 'dmg', header: 'Damaged', align: 'right', render: (r) => formatNumber(r.damagedStock) },
              { key: 'inc', header: 'Incoming', align: 'right', render: (r) => formatNumber(r.incomingStock) },
              {
                key: 'action',
                header: 'Adjust',
                align: 'right',
                render: (r) => (
                  <button
                    type="button"
                    onClick={() => setAdjustTarget(r)}
                    className="btn-secondary px-2.5 py-1 text-xs"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust
                  </button>
                ),
              },
            ]}
          />
        </section>
      ) : (
        <section className="card">
          <DataTable
            loading={movementsQuery.isLoading}
            error={movementsQuery.error ? getErrorMessage(movementsQuery.error) : null}
            onRetry={() => movementsQuery.refetch()}
            rows={movementsQuery.data?.data ?? []}
            pagination={movementsQuery.data?.pagination}
            onPageChange={setMovPage}
            emptyTitle="No stock movements recorded yet"
            emptyDescription="Every restock, reservation, fulfilment, return, and adjustment is logged here."
            columns={[
              {
                key: 'product',
                header: 'Product',
                render: (m) => (
                  <div>
                    <p className="font-medium text-slate-900">{m.product_name}</p>
                    <p className="text-xs text-slate-500">
                      {m.sku} · {m.warehouse_code}
                    </p>
                  </div>
                ),
              },
              {
                key: 'type',
                header: 'Movement',
                render: (m) => <StatusBadge status={m.movement_type} />,
              },
              {
                key: 'delta',
                header: 'Delta',
                align: 'right',
                render: (m) => {
                  const n = Number(m.qty_delta);
                  return (
                    <span className={n >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-600'}>
                      {n >= 0 ? `+${formatNumber(n)}` : formatNumber(n)}
                    </span>
                  );
                },
              },
              {
                key: 'after',
                header: 'Avail / Res / Total',
                align: 'right',
                render: (m) =>
                  `${formatNumber(m.available_after)} / ${formatNumber(m.reserved_after)} / ${formatNumber(m.total_after)}`,
              },
              {
                key: 'reason',
                header: 'Reason',
                render: (m) => <span className="text-xs text-slate-600">{m.reason || '—'}</span>,
              },
              {
                key: 'date',
                header: 'Date',
                render: (m) => formatDate(m.created_at),
              },
            ]}
          />
        </section>
      )}

      <Modal
        open={Boolean(adjustTarget)}
        title={`Adjust Stock — ${adjustTarget?.sku ?? ''}`}
        onClose={() => setAdjustTarget(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            adjustMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Action</label>
            <select
              value={adjustAction}
              onChange={(e) => setAdjustAction(e.target.value as typeof adjustAction)}
              className="input-field"
            >
              <option value="PURCHASE_IN">Restock / Purchase In (+Total)</option>
              <option value="INCOMING_ADDED">Mark Incoming Shipment (+Incoming)</option>
              <option value="RETURN_IN">Dealer Return (+Returned & +Total)</option>
              <option value="DAMAGED_MARK">Mark Damaged (+Damaged, -Available)</option>
              <option value="ADJUSTMENT">Manual Stock Adjustment (+/-)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Quantity</label>
            <input
              type="number"
              required
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Reason / Reference</label>
            <input
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="input-field"
              placeholder="e.g. PO-2026-441 received"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button type="button" onClick={() => setAdjustTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={adjustMutation.isPending} className="btn-primary">
              {adjustMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Apply Stock
              Update
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
