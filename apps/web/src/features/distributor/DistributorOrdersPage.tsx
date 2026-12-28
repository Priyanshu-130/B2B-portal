import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  FileText,
  Loader2,
  Truck,
} from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { OrderRecord, PaginationMeta } from '../../types/api';
import { DataTable, FeedbackBanner, Modal, StatusBadge } from '../../components/ui';

interface StockCheckReport {
  orderId: string;
  orderNumber: string;
  canApproveFully: boolean;
  lines: Array<{
    orderItemId: string;
    sku: string;
    productName: string;
    orderedQty: number;
    availableStock: number;
    sufficient: boolean;
  }>;
}

interface OrderTrackingData {
  order: { id: string; order_number: string; status: string; payment_status: string; grand_total: string };
  items: Array<{
    id: string;
    sku_snapshot: string;
    product_name_snapshot: string;
    quantity: string;
    approved_qty: string | null;
    fulfilled_qty: string;
    returned_qty: string;
  }>;
  statusHistory: Array<{
    id: string;
    to_status: string;
    actor_role: string;
    notes: string | null;
    created_at: string;
  }>;
  fulfilments: Array<{
    id: string;
    fulfilment_number: string;
    status: string;
    carrier_name: string | null;
    tracking_number: string | null;
    dispatched_at: string;
  }>;
  invoices: Array<{
    id: string;
    invoice_number: string;
    grand_total: string;
    paid_amount: string;
    payment_status: string;
  }>;
}

export const DistributorOrdersPage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  const [reviewOrder, setReviewOrder] = useState<OrderRecord | null>(null);
  const [approvedQtys, setApprovedQtys] = useState<Record<string, number>>({});
  const [reviewReason, setReviewReason] = useState('');

  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [dispatchOrderId, setDispatchOrderId] = useState<string | null>(null);
  const [dispatchForm, setDispatchForm] = useState({ carrierName: '', trackingNumber: '' });
  const [dispatchQtys, setDispatchQtys] = useState<Record<string, number>>({});

  const [paymentModal, setPaymentModal] = useState<{
    dealerId: string;
    invoiceId: string;
    invoiceNumber: string;
    balanceDue: number;
  } | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    paymentMode: 'BANK_TRANSFER' as 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CREDIT' | 'CHEQUE',
    referenceNumber: '',
  });

  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ['distributor-orders', page, statusFilter],
    queryFn: async () => {
      const res = await api.get<{
        data: Array<OrderRecord & { paymentStatus?: string }>;
        pagination: PaginationMeta;
      }>('/orders', {
        params: { page, limit: 10, status: statusFilter !== 'all' ? statusFilter : undefined },
      });
      return res.data;
    },
  });

  const stockCheckQuery = useQuery({
    queryKey: ['order-stock-check', reviewOrder?.id],
    queryFn: async () => {
      const res = await api.get<{ data: StockCheckReport }>(
        `/orders/${reviewOrder!.id}/stock-check`
      );
      const map: Record<string, number> = {};
      for (const l of res.data.data.lines) {
        map[l.orderItemId] = Math.min(l.orderedQty, l.availableStock);
      }
      setApprovedQtys(map);
      return res.data.data;
    },
    enabled: Boolean(reviewOrder),
  });

  const trackingQuery = useQuery({
    queryKey: ['order-tracking', trackingOrderId || dispatchOrderId],
    queryFn: async () => {
      const id = trackingOrderId || dispatchOrderId!;
      const res = await api.get<{ data: OrderTrackingData }>(`/orders/${id}/tracking`);
      if (dispatchOrderId) {
        const qMap: Record<string, number> = {};
        for (const it of res.data.data.items) {
          const base = it.approved_qty !== null ? Number(it.approved_qty) : Number(it.quantity);
          qMap[it.id] = Math.max(0, base - Number(it.fulfilled_qty));
        }
        setDispatchQtys(qMap);
      }
      return res.data.data;
    },
    enabled: Boolean(trackingOrderId || dispatchOrderId),
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['distributor-orders'] });
    queryClient.invalidateQueries({ queryKey: ['order-tracking'] });
    queryClient.invalidateQueries({ queryKey: ['distributor-dashboard'] });
  };

  const reviewMutation = useMutation({
    mutationFn: async (decision: 'APPROVE' | 'PARTIALLY_APPROVE' | 'REJECT') => {
      await api.post(`/orders/${reviewOrder!.id}/review`, {
        decision,
        reason: reviewReason || undefined,
        approvedItems:
          decision === 'PARTIALLY_APPROVE'
            ? Object.entries(approvedQtys).map(([orderItemId, approvedQty]) => ({
                orderItemId,
                approvedQty,
              }))
            : undefined,
      });
    },
    onSuccess: () => {
      setReviewOrder(null);
      setReviewReason('');
      setFeedback({ kind: 'success', msg: 'Order reviewed and inventory updated atomically.' });
      refreshAll();
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const invoiceMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const res = await api.post<{ data: { invoice_number: string } }>(
        `/orders/${orderId}/invoices`,
        { dueDays: 30 }
      );
      return res.data.data;
    },
    onSuccess: (inv) => {
      setFeedback({
        kind: 'success',
        msg: `GST Invoice ${inv.invoice_number} generated (status: UNPAID until payment is recorded).`,
      });
      refreshAll();
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!paymentModal) return;
      await api.post('/payments', {
        dealerId: paymentModal.dealerId,
        invoiceId: paymentModal.invoiceId,
        amount: Number(paymentForm.amount),
        paymentMode: paymentForm.paymentMode,
        referenceNumber: paymentForm.referenceNumber || undefined,
      });
    },
    onSuccess: () => {
      setPaymentModal(null);
      setPaymentForm({ amount: '', paymentMode: 'BANK_TRANSFER', referenceNumber: '' });
      setFeedback({ kind: 'success', msg: 'Payment recorded and balances updated.' });
      refreshAll();
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      const items = Object.entries(dispatchQtys)
        .filter(([, qty]) => qty > 0)
        .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
      await api.post(`/orders/${dispatchOrderId!}/fulfilments`, {
        carrierName: dispatchForm.carrierName || undefined,
        trackingNumber: dispatchForm.trackingNumber || undefined,
        items,
      });
    },
    onSuccess: () => {
      setDispatchOrderId(null);
      setDispatchForm({ carrierName: '', trackingNumber: '' });
      setFeedback({ kind: 'success', msg: 'Shipment dispatched and stock updated.' });
      refreshAll();
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const markDeliveredMutation = useMutation({
    mutationFn: async (fulfilmentId: string) => {
      await api.patch(`/fulfilments/${fulfilmentId}/status`, { status: 'DELIVERED' });
    },
    onSuccess: () => {
      setFeedback({ kind: 'success', msg: 'Shipment marked DELIVERED.' });
      refreshAll();
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const downloadPdf = async (invoiceId: string, invoiceNumber: string) => {
    try {
      const res = await api.get<Blob>(`/invoices/${invoiceId}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${invoiceNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ kind: 'error', msg: getErrorMessage(err, 'Unable to download PDF.') });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Orders, Billing & Fulfilment
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Check stock, approve/partially approve orders, generate GST PDF invoices, record
            payments, and dispatch shipments
          </p>
        </div>

        <select
          aria-label="Filter orders by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="input-field w-full sm:w-48"
        >
          <option value="all">All Statuses</option>
          <option value="SUBMITTED">Submitted</option>
          <option value="APPROVED">Approved</option>
          <option value="PARTIALLY_APPROVED">Partially Approved</option>
          <option value="PARTIALLY_FULFILLED">Partially Fulfilled</option>
          <option value="FULFILLED">Fulfilled</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {feedback && (
        <FeedbackBanner
          kind={feedback.kind}
          message={feedback.msg}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <section className="card">
        <DataTable
          loading={ordersQuery.isLoading}
          error={ordersQuery.error ? getErrorMessage(ordersQuery.error) : null}
          onRetry={() => ordersQuery.refetch()}
          rows={ordersQuery.data?.data ?? []}
          pagination={ordersQuery.data?.pagination}
          onPageChange={setPage}
          emptyTitle="No orders found"
          emptyDescription="Incoming dealer orders will appear here."
          columns={[
            {
              key: 'order',
              header: 'Order / Dealer',
              render: (o) => (
                <div>
                  <p className="font-semibold text-slate-900">{o.orderNumber}</p>
                  <p className="text-xs text-slate-500">
                    {o.dealerName} · {formatDate(o.createdAt)}
                  </p>
                </div>
              ),
            },
            {
              key: 'total',
              header: 'Grand Total',
              align: 'right',
              render: (o) => (
                <span className="font-semibold text-slate-900">{formatCurrency(o.grandTotal)}</span>
              ),
            },
            {
              key: 'status',
              header: 'Order Status',
              render: (o) => <StatusBadge status={o.status} />,
            },
            {
              key: 'payment',
              header: 'Payment',
              render: (o) => <StatusBadge status={o.paymentStatus ?? 'UNPAID'} />,
            },
            {
              key: 'actions',
              header: 'Workflow Actions',
              align: 'right',
              render: (o) => (
                <div className="flex flex-wrap justify-end gap-1.5">
                  {o.status === 'SUBMITTED' && (
                    <button
                      type="button"
                      onClick={() => setReviewOrder(o)}
                      className="btn-primary px-2.5 py-1 text-xs"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" /> Check & Review
                    </button>
                  )}
                  {['APPROVED', 'PARTIALLY_APPROVED', 'PARTIALLY_FULFILLED'].includes(o.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => invoiceMutation.mutate(o.id)}
                        disabled={invoiceMutation.isPending}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        <FileText className="h-3.5 w-3.5" /> Invoice
                      </button>
                      <button
                        type="button"
                        onClick={() => setDispatchOrderId(o.id)}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        <Truck className="h-3.5 w-3.5" /> Dispatch
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setTrackingOrderId(o.id)}
                    className="btn-secondary px-2.5 py-1 text-xs"
                  >
                    Track / Billing
                  </button>
                </div>
              ),
            },
          ]}
        />
      </section>

      {/* Check Stock & Approve / Partially Approve / Reject Modal */}
      <Modal
        open={Boolean(reviewOrder)}
        title={`Review Order ${reviewOrder?.orderNumber ?? ''}`}
        onClose={() => setReviewOrder(null)}
      >
        {stockCheckQuery.isLoading ? (
          <p className="py-6 text-center text-sm text-slate-500">Checking live stock...</p>
        ) : (
          <div className="space-y-4">
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {(stockCheckQuery.data?.lines ?? []).map((line) => (
                <div key={line.orderItemId} className="flex items-center justify-between gap-3 p-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{line.productName}</p>
                    <p className="text-slate-500">
                      {line.sku} · Ordered: {line.orderedQty} · Available:{' '}
                      <span className={line.sufficient ? 'text-emerald-700' : 'font-bold text-rose-600'}>
                        {line.availableStock}
                      </span>
                    </p>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={line.orderedQty}
                    value={approvedQtys[line.orderItemId] ?? line.orderedQty}
                    onChange={(e) =>
                      setApprovedQtys((prev) => ({
                        ...prev,
                        [line.orderItemId]: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    aria-label={`Approved quantity for ${line.sku}`}
                    className="input-field w-20 text-center text-xs"
                  />
                </div>
              ))}
            </div>
            <input
              value={reviewReason}
              onChange={(e) => setReviewReason(e.target.value)}
              placeholder="Optional approval / rejection note..."
              className="input-field text-xs"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={reviewMutation.isPending}
                onClick={() => reviewMutation.mutate('REJECT')}
                className="btn-danger text-xs"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={reviewMutation.isPending}
                onClick={() => reviewMutation.mutate('PARTIALLY_APPROVE')}
                className="btn-secondary text-xs"
              >
                Partially Approve
              </button>
              <button
                type="button"
                disabled={reviewMutation.isPending || !stockCheckQuery.data?.canApproveFully}
                onClick={() => reviewMutation.mutate('APPROVE')}
                className="btn-primary text-xs"
              >
                {reviewMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Approve Full & Reserve
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Partial / Full Dispatch Modal */}
      <Modal
        open={Boolean(dispatchOrderId)}
        title="Dispatch Products (Partial or Full Fulfilment)"
        onClose={() => setDispatchOrderId(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            dispatchMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {(trackingQuery.data?.items ?? []).map((it) => {
              const base = it.approved_qty !== null ? Number(it.approved_qty) : Number(it.quantity);
              const rem = Math.max(0, base - Number(it.fulfilled_qty));
              return (
                <div key={it.id} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{it.product_name_snapshot}</p>
                    <p className="text-slate-500">Remaining to dispatch: {rem}</p>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={rem}
                    value={dispatchQtys[it.id] ?? 0}
                    onChange={(e) =>
                      setDispatchQtys((prev) => ({
                        ...prev,
                        [it.id]: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="input-field w-20 text-center text-xs"
                  />
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              placeholder="Carrier name"
              value={dispatchForm.carrierName}
              onChange={(e) => setDispatchForm({ ...dispatchForm, carrierName: e.target.value })}
              className="input-field text-xs"
            />
            <input
              placeholder="Tracking / LR #"
              value={dispatchForm.trackingNumber}
              onChange={(e) => setDispatchForm({ ...dispatchForm, trackingNumber: e.target.value })}
              className="input-field text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDispatchOrderId(null)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={dispatchMutation.isPending} className="btn-primary text-xs">
              Confirm Dispatch
            </button>
          </div>
        </form>
      </Modal>

      {/* Order Tracking, Invoices, Payments & Delivery Timeline Modal */}
      <Modal
        open={Boolean(trackingOrderId)}
        title={`Order Tracking — ${trackingQuery.data?.order.order_number ?? ''}`}
        onClose={() => setTrackingOrderId(null)}
      >
        {trackingQuery.isLoading || !trackingQuery.data ? (
          <p className="py-6 text-center text-sm text-slate-500">Loading timeline...</p>
        ) : (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1 text-xs">
            {/* Invoices & Record Payment */}
            <div className="space-y-2">
              <h3 className="font-semibold uppercase text-slate-500">Invoices</h3>
              {trackingQuery.data.invoices.length === 0 ? (
                <p className="text-slate-500">No invoice generated yet.</p>
              ) : (
                trackingQuery.data.invoices.map((inv) => {
                  const due = Math.max(0, Number(inv.grand_total) - Number(inv.paid_amount));
                  return (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">{inv.invoice_number}</p>
                        <p className="text-slate-500">
                          Total {formatCurrency(inv.grand_total)} · Due {formatCurrency(due)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={inv.payment_status} />
                        <button
                          type="button"
                          onClick={() => downloadPdf(inv.id, inv.invoice_number)}
                          className="btn-secondary px-2 py-1 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> PDF
                        </button>
                        {due > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const ord = ordersQuery.data?.data.find(
                                (x) => x.id === trackingOrderId
                              );
                              setPaymentModal({
                                dealerId: ord?.dealerId ?? '',
                                invoiceId: inv.id,
                                invoiceNumber: inv.invoice_number,
                                balanceDue: due,
                              });
                              setPaymentForm({
                                amount: String(due),
                                paymentMode: 'BANK_TRANSFER',
                                referenceNumber: '',
                              });
                            }}
                            className="btn-primary px-2 py-1 text-xs"
                          >
                            <CreditCard className="h-3.5 w-3.5" /> Pay
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Shipments */}
            <div className="space-y-2">
              <h3 className="font-semibold uppercase text-slate-500">Shipments</h3>
              {trackingQuery.data.fulfilments.length === 0 ? (
                <p className="text-slate-500">Not dispatched yet.</p>
              ) : (
                trackingQuery.data.fulfilments.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">{f.fulfilment_number}</p>
                      <p className="text-slate-500">
                        {f.carrier_name || 'Standard'} {f.tracking_number ? `· ${f.tracking_number}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={f.status} />
                      {f.status !== 'DELIVERED' && (
                        <button
                          type="button"
                          onClick={() => markDeliveredMutation.mutate(f.id)}
                          className="btn-secondary px-2 py-1 text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Deliver
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Status History Timeline */}
            <div className="space-y-2">
              <h3 className="font-semibold uppercase text-slate-500">Status History</h3>
              <ol className="space-y-2 border-l-2 border-slate-200 pl-3">
                {trackingQuery.data.statusHistory.map((h) => (
                  <li key={h.id}>
                    <p className="font-semibold text-slate-900">{h.to_status.replace(/_/g, ' ')}</p>
                    {h.notes && <p className="text-slate-600">{h.notes}</p>}
                    <p className="text-[11px] text-slate-400">
                      {h.actor_role} · {formatDate(h.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Modal>

      {/* Record Payment Modal (Cash, Bank Transfer, UPI, Credit, Cheque — NEVER card details) */}
      <Modal
        open={Boolean(paymentModal)}
        title={`Record Payment — ${paymentModal?.invoiceNumber ?? ''}`}
        onClose={() => setPaymentModal(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            paymentMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Payment Mode</label>
            <select
              value={paymentForm.paymentMode}
              onChange={(e) =>
                setPaymentForm({
                  ...paymentForm,
                  paymentMode: e.target.value as typeof paymentForm.paymentMode,
                })
              }
              className="input-field"
            >
              <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS/IMPS)</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CREDIT">Credit Terms (Pending Settlement)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Amount (INR)</label>
            <input
              type="number"
              step="0.01"
              required
              value={paymentForm.amount}
              onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              UTR / Transaction Reference
            </label>
            <input
              value={paymentForm.referenceNumber}
              onChange={(e) => setPaymentForm({ ...paymentForm, referenceNumber: e.target.value })}
              className="input-field"
              placeholder="e.g. UTR123456789"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPaymentModal(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={paymentMutation.isPending} className="btn-primary">
              Record Payment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
