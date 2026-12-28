import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, ShoppingBag, Trash2 } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import { EmptyState, FeedbackBanner } from '../../components/ui';

export const DealerCartPage: React.FC = () => {
  const { items, subtotal, estimatedTax, estimatedTotal, updateQuantity, removeItem, clearCart } =
    useCart();
  const [error, setError] = useState<string | null>(null);
  const [successOrder, setSuccessOrder] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const placeOrderMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      };
      const res = await api.post<{ data: { order_number?: string; orderNumber?: string } }>(
        '/orders',
        payload
      );
      return res.data.data;
    },
    onSuccess: (created) => {
      const orderNum = created.order_number || created.orderNumber || 'Created';
      setSuccessOrder(`Bulk order ${orderNum} submitted for distributor approval.`);
      setError(null);
      clearCart();
      queryClient.invalidateQueries({ queryKey: ['dealer-orders'] });
    },
    onError: (err) => {
      setError(getErrorMessage(err, 'Failed to place bulk order.'));
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Cart & Bulk Order</h1>
        <p className="mt-1 text-sm text-slate-600">
          Review quantities and submit your wholesale order (final dealer prices verified server-side)
        </p>
      </div>

      {error && <FeedbackBanner kind="error" message={error} onDismiss={() => setError(null)} />}
      {successOrder && (
        <FeedbackBanner
          kind="success"
          message={successOrder}
          onDismiss={() => setSuccessOrder(null)}
        />
      )}

      {items.length === 0 ? (
        <EmptyState
          title="Your bulk order cart is empty"
          description="Add products from the catalogue or use 1-click Reorder from your order history."
          action={
            <div className="flex gap-3">
              <Link to="/dealer" className="btn-primary">
                Browse Catalogue
              </Link>
              <button
                type="button"
                onClick={() => navigate('/dealer/orders')}
                className="btn-secondary"
              >
                View Order History
              </button>
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="card space-y-4 lg:col-span-2">
            <h2 className="text-base font-semibold text-slate-900">
              Line Items ({items.length})
            </h2>
            <div className="divide-y divide-slate-200">
              {items.map((item) => (
                <div
                  key={item.productId}
                  className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="font-medium text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-500">
                      SKU: {item.sku} · {formatCurrency(item.unitPrice)} / unit · GST {item.gstRate}%
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label htmlFor={`cart-qty-${item.productId}`} className="sr-only">
                      Quantity for {item.name}
                    </label>
                    <input
                      id={`cart-qty-${item.productId}`}
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(e) =>
                        updateQuantity(
                          item.productId,
                          Math.max(1, Number.parseInt(e.target.value, 10) || 1)
                        )
                      }
                      className="input-field w-24 text-center"
                    />
                    <span className="w-28 text-right text-sm font-semibold text-slate-900">
                      {formatCurrency(item.unitPrice * item.quantity)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeItem(item.productId)}
                      aria-label={`Remove ${item.name}`}
                      className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <aside className="card h-fit space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Order Summary</h2>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd className="font-medium text-slate-900">{formatCurrency(subtotal)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Estimated GST</dt>
                <dd className="font-medium text-slate-900">{formatCurrency(estimatedTax)}</dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                <dt>Estimated Total</dt>
                <dd>{formatCurrency(estimatedTotal)}</dd>
              </div>
            </dl>
            <button
              type="button"
              disabled={placeOrderMutation.isPending}
              onClick={() => placeOrderMutation.mutate()}
              className="btn-primary w-full py-2.5"
            >
              {placeOrderMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Submitting Order...
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" /> Place Bulk Order
                </>
              )}
            </button>
          </aside>
        </div>
      )}
    </div>
  );
};
