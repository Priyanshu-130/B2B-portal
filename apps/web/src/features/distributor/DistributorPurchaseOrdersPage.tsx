import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Truck } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/ui';

interface PurchaseOrderRow {
  id: string;
  po_number: string;
  supplier_name: string;
  warehouse_code: string;
  status: string;
  expected_delivery_date: string | null;
  created_at: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
}

export const DistributorPurchaseOrdersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [supplierName, setSupplierName] = useState('');
  const [warehouseCode, setWarehouseCode] = useState('MAIN');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [productId, setProductId] = useState('');
  const [orderedQty, setOrderedQty] = useState('50');
  const [unitCost, setUnitCost] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const poQuery = useQuery({
    queryKey: ['distributor-purchase-orders'],
    queryFn: async () => {
      const res = await api.get<{ data: PurchaseOrderRow[] }>('/purchase-orders');
      return res.data.data;
    },
  });

  const productsQuery = useQuery({
    queryKey: ['distributor-products-for-po'],
    queryFn: async () => {
      const res = await api.get<{ data: ProductOption[] }>('/products?limit=100');
      return res.data.data;
    },
  });

  const createPoMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/purchase-orders', {
        supplierName,
        warehouseCode,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        items: [
          {
            productId,
            orderedQty: Number(orderedQty),
            unitCost: unitCost ? Number(unitCost) : undefined,
          },
        ],
      });
      return res.data;
    },
    onSuccess: () => {
      setSupplierName('');
      setExpectedDeliveryDate('');
      setOrderedQty('50');
      setUnitCost('');
      setErrorMsg(null);
      setSuccessMsg('Purchase order created and factored into procurement coverage.');
      queryClient.invalidateQueries({ queryKey: ['distributor-purchase-orders'] });
      queryClient.invalidateQueries({ queryKey: ['distributor-inventory-recommendations'] });
    },
    onError: (err) => setErrorMsg(getErrorMessage(err, 'Failed to create purchase order.')),
  });

  if (poQuery.isLoading) return <LoadingSkeleton rows={6} />;
  if (poQuery.error) {
    return (
      <ErrorState
        message={getErrorMessage(poQuery.error, 'Failed to load purchase orders.')}
        onRetry={() => poQuery.refetch()}
      />
    );
  }

  const pos = poQuery.data ?? [];
  const products = productsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Supplier Purchase Orders
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Track inbound restock orders. Open PO quantities are automatically subtracted from ML reorder recommendations to prevent double-ordering.
        </p>
      </div>

      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          createPoMutation.mutate();
        }}
        className="card space-y-4 p-5"
      >
        <div className="flex items-center gap-2">
          <Truck className="h-5 w-5 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Create Purchase Order</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <input
            required
            placeholder="Supplier Name"
            value={supplierName}
            onChange={(e) => setSupplierName(e.target.value)}
            className="input-field"
          />
          <input
            required
            placeholder="Warehouse Code (e.g. MAIN)"
            value={warehouseCode}
            onChange={(e) => setWarehouseCode(e.target.value)}
            className="input-field"
          />
          <input
            type="date"
            value={expectedDeliveryDate}
            onChange={(e) => setExpectedDeliveryDate(e.target.value)}
            className="input-field"
          />
          <select
            required
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="input-field"
          >
            <option value="">Select Product SKU...</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} — {p.name}
              </option>
            ))}
          </select>
          <input
            required
            type="number"
            min="1"
            placeholder="Order Quantity"
            value={orderedQty}
            onChange={(e) => setOrderedQty(e.target.value)}
            className="input-field"
          />
          <input
            type="number"
            min="0"
            step="0.01"
            placeholder="Unit Cost (optional)"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            className="input-field"
          />
        </div>
        <button
          type="submit"
          disabled={createPoMutation.isPending}
          className="btn-primary inline-flex items-center gap-2"
        >
          <Plus className="h-4 w-4" />
          {createPoMutation.isPending ? 'Creating PO...' : 'Create Purchase Order'}
        </button>
      </form>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent Purchase Orders ({pos.length})
          </h2>
        </div>
        {pos.length === 0 ? (
          <EmptyState
            title="No purchase orders yet"
            description="Create a supplier PO above to track incoming replenishment inventory."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">PO Number</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Warehouse</th>
                  <th className="px-4 py-3">Expected Delivery</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {pos.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                      {po.po_number}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{po.supplier_name}</td>
                    <td className="px-4 py-3 text-slate-600">{po.warehouse_code}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {po.expected_delivery_date ? formatDate(po.expected_delivery_date) : 'TBD'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={po.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
