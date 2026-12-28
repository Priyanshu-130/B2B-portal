import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, Tag } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatNumber } from '../../lib/format';
import type { PaginationMeta, ProductItem } from '../../types/api';
import { useCart } from '../../context/CartContext';
import {
  EmptyState,
  ErrorState,
  FeedbackBanner,
  LoadingSkeleton,
  PaginationBar,
} from '../../components/ui';

interface ProductsResponse {
  data: ProductItem[];
  categories: string[];
  pagination: PaginationMeta;
}

export const DealerCataloguePage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const { addItem } = useCart();

  // Debounce server-side search query so we never flood the API
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dealer-catalogue', page, debouncedSearch, category],
    queryFn: async () => {
      const res = await api.get<ProductsResponse>('/products', {
        params: {
          page,
          limit: 12,
          search: debouncedSearch || undefined,
          category: category !== 'all' ? category : undefined,
        },
      });
      return res.data;
    },
  });

  const handleAdd = (product: ProductItem) => {
    const qty = Math.max(1, qtyMap[product.id] ?? 1);
    addItem(
      {
        productId: product.id,
        sku: product.sku,
        name: product.name,
        unitPrice: product.effectivePrice,
        basePrice: product.basePrice,
        hasDealerPrice: product.hasDealerPrice,
        gstRate: product.gstRate,
        availableStock: product.availableStock,
      },
      qty
    );
    setFeedback(`Added ${qty} × ${product.name} to your bulk order cart.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Product Catalogue</h1>
        <p className="mt-1 text-sm text-slate-600">
          Browse live distributor stock with your dealer-specific contract pricing
        </p>
      </div>

      {feedback && (
        <FeedbackBanner kind="success" message={feedback} onDismiss={() => setFeedback(null)} />
      )}

      {/* Server-side Search & Category Filter */}
      <div className="card flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search products by name, SKU, or category"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by product name or SKU..."
            className="input-field pl-9"
          />
        </div>

        <div className="w-full sm:w-56">
          <label htmlFor="category-filter" className="sr-only">
            Filter by category
          </label>
          <select
            id="category-filter"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="input-field"
          >
            <option value="all">All Categories</option>
            {(data?.categories ?? []).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState
          message={getErrorMessage(error, 'Unable to load product catalogue.')}
          onRetry={() => refetch()}
        />
      ) : !data || data.data.length === 0 ? (
        <EmptyState
          title="No matching products"
          description="Try clearing your search terms or selecting a different category."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {data.data.map((product) => (
              <article key={product.id} className="card flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      {product.category}
                    </span>
                    <span className="text-xs font-mono text-slate-500">{product.sku}</span>
                  </div>

                  <h2 className="text-base font-semibold text-slate-900">{product.name}</h2>

                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="text-xl font-bold text-slate-900">
                      {formatCurrency(product.effectivePrice)}
                    </span>
                    {product.hasDealerPrice && product.effectivePrice < product.basePrice && (
                      <>
                        <span className="text-xs text-slate-400 line-through">
                          {formatCurrency(product.basePrice)}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          <Tag className="h-3 w-3" /> Dealer Price
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-xs text-slate-500">
                    GST {product.gstRate}% · Available stock:{' '}
                    <span
                      className={
                        product.availableStock > 0
                          ? 'font-medium text-emerald-700'
                          : 'font-medium text-rose-600'
                      }
                    >
                      {formatNumber(product.availableStock)} units
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
                  <label htmlFor={`qty-${product.id}`} className="sr-only">
                    Quantity for {product.name}
                  </label>
                  <input
                    id={`qty-${product.id}`}
                    type="number"
                    min={1}
                    max={Math.max(1, product.availableStock || 9999)}
                    value={qtyMap[product.id] ?? 1}
                    onChange={(e) =>
                      setQtyMap((prev) => ({
                        ...prev,
                        [product.id]: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                      }))
                    }
                    className="input-field w-24 text-center"
                  />
                  <button
                    type="button"
                    onClick={() => handleAdd(product)}
                    className="btn-primary flex-1"
                  >
                    <Plus className="h-4 w-4" /> Add to Cart
                  </button>
                </div>
              </article>
            ))}
          </div>

          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
};
