import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, RotateCcw } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { OrderRecord, PaginationMeta } from '../../types/api';
import { useCart } from '../../context/CartContext';
import { DataTable, Modal, StatusBadge } from '../../components/ui';

export const DealerOrdersPage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const { replaceCart } = useCart();
  const navigate = useNavigate();

  const trackingQuery = useQuery({
    queryKey: ['dealer-order-tracking', trackingId],
    queryFn: async () => {
      const res = await api.get<{
        data: {
          order: { order_number: string; status: string; payment_status: string };
          statusHistory: Array<{ id: string; to_status: string; notes: string | null; created_at: string }>;
          fulfilments: Array<{ id: string; fulfilment_number: string; status: string; carrier_name: string | null; tracking_number: string | null }>;
        };
      }>(`/orders/${trackingId!}/tracking`);
      return res.data.data;
    },
    enabled: Boolean(trackingId),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dealer-orders', page, status],
    queryFn: async () => {
      const res = await api.get<{ data: OrderRecord[]; pagination: PaginationMeta }>('/orders', {
        params: { page, limit: 10, status: status !== 'all' ? status : undefined },
      });
      return res.data;
    },
  });

  const handleReorder = (order: OrderRecord) => {
    if (!order.items || order.items.length === 0) return;
    replaceCart(
      order.items.map((item) => ({
        productId: item.productId,
        sku: item.sku,
        name: item.productName,
        unitPrice: item.unitPrice,
        basePrice: item.unitPrice,
        hasDealerPrice: false,
        gstRate: item.gstRate,
        quantity: item.quantity,
        availableStock: 9999,
      }))
    );
    navigate('/dealer/cart');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Order History</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track order status and quickly reorder past wholesale purchases
          </p>
        </div>

        <select
          aria-label="Filter orders by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="input-field w-full sm:w-48"
        >
          <option value="all">All Statuses</option>
          <option value="SUBMITTED">Submitted</option>
          <option value="APPROVED">Approved</option>
          <option value="PARTIALLY_FULFILLED">Partially Fulfilled</option>
          <option value="FULFILLED">Fulfilled</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      <section className="card">
        <DataTable
          loading={isLoading}
          error={error ? getErrorMessage(error) : null}
          onRetry={() => refetch()}
          rows={data?.data ?? []}
          pagination={data?.pagination}
          onPageChange={setPage}
          emptyTitle="No orders found"
          emptyDescription="Orders you place from the catalogue will appear here."
          columns={[
            {
              key: 'orderNumber',
              header: 'Order #',
              render: (o) => (
                <div>
                  <p className="font-semibold text-slate-900">{o.orderNumber}</p>
                  <p className="text-xs text-slate-500">{formatDate(o.createdAt)}</p>
                </div>
              ),
            },
            {
              key: 'items',
              header: 'Items',
              render: (o) =>
                o.items.length > 0
                  ? `${o.items.length} SKU(s) · ${o.items.reduce((s, i) => s + i.quantity, 0)} units`
                  : 'Summary order',
            },
            {
              key: 'total',
              header: 'Grand Total',
              align: 'right',
              render: (o) => <span className="font-semibold text-slate-900">{formatCurrency(o.grandTotal)}</span>,
            },
            {
              key: 'status',
              header: 'Status',
              render: (o) => <StatusBadge status={o.status} />,
            },
            {
              key: 'action',
              header: 'Actions',
              align: 'right',
              render: (o) => (
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTrackingId(o.id)}
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" /> Track
                  </button>
                  <button
                    type="button"
                    disabled={o.items.length === 0}
                    onClick={() => handleReorder(o)}
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reorder
                  </button>
                </div>
              ),
            },
          ]}
        />
      </section>

      <Modal
        open={Boolean(trackingId)}
        title={`Order & Delivery Tracking — ${trackingQuery.data?.order.order_number ?? ''}`}
        onClose={() => setTrackingId(null)}
      >
        {trackingQuery.isLoading || !trackingQuery.data ? (
          <p className="py-6 text-center text-sm text-slate-500">Loading tracking details...</p>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="flex gap-2">
              <StatusBadge status={trackingQuery.data.order.status} />
              <StatusBadge status={trackingQuery.data.order.payment_status} />
            </div>
            <div>
              <h3 className="mb-1 font-semibold uppercase text-slate-500">Deliveries</h3>
              {trackingQuery.data.fulfilments.length === 0 ? (
                <p className="text-slate-500">Awaiting dispatch.</p>
              ) : (
                trackingQuery.data.fulfilments.map((f) => (
                  <div key={f.id} className="mb-1.5 flex items-center justify-between rounded border border-slate-200 p-2">
                    <span>
                      {f.fulfilment_number} ({f.carrier_name || 'Standard'}{' '}
                      {f.tracking_number ? `· ${f.tracking_number}` : ''})
                    </span>
                    <StatusBadge status={f.status} />
                  </div>
                ))
              )}
            </div>
            <div>
              <h3 className="mb-1 font-semibold uppercase text-slate-500">Order Timeline</h3>
              <ol className="space-y-2 border-l-2 border-slate-200 pl-3">
                {trackingQuery.data.statusHistory.map((h) => (
                  <li key={h.id}>
                    <p className="font-semibold text-slate-900">{h.to_status.replace(/_/g, ' ')}</p>
                    {h.notes && <p className="text-slate-600">{h.notes}</p>}
                    <p className="text-[11px] text-slate-400">{formatDate(h.created_at)}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
