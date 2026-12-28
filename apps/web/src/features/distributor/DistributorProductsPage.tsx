import React, { useState, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Download, Eye, Loader2, Pencil, Plus, Search, Tag, Upload } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatNumber } from '../../lib/format';
import type { PaginationMeta } from '../../types/api';
import { DataTable, FeedbackBanner, Modal, StatusBadge } from '../../components/ui';

interface CatalogProduct {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: string;
  subcategory: string | null;
  brand: string | null;
  description: string | null;
  specifications: Record<string, string | number | boolean>;
  imageUrls: string[];
  unitOfMeasure: string;
  packSize: number;
  packagingType: string;
  basePrice: number;
  mrp: number | null;
  gstRate: number;
  hsnCode: string | null;
  isActive: boolean;
  totalStock: number;
  availableStock: number;
  reservedStock: number;
}

export const DistributorProductsPage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'created_at' | 'base_price' | 'name' | 'sku'>('created_at');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogProduct | null>(null);
  const [viewing, setViewing] = useState<CatalogProduct | null>(null);
  const [pricingProduct, setPricingProduct] = useState<CatalogProduct | null>(null);
  const [dealerPriceForm, setDealerPriceForm] = useState({ dealerId: '', unitPrice: '', minQty: '1' });
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'sku,barcode,name,category,subcategory,brand,unit_of_measure,base_price,gst_rate,initial_stock\n'
  );
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  const [form, setForm] = useState({
    sku: '',
    barcode: '',
    name: '',
    category: '',
    subcategory: '',
    brand: '',
    unitOfMeasure: 'PCS',
    packSize: '1',
    packagingType: 'Box',
    basePrice: '',
    mrp: '',
    gstRate: '18',
    hsnCode: '',
    initialStock: '0',
    reorderThreshold: '10',
  });

  const queryClient = useQueryClient();

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['distributor-products', page, search, category, sortBy, includeArchived],
    queryFn: async () => {
      const res = await api.get<{
        data: CatalogProduct[];
        categories: string[];
        pagination: PaginationMeta;
      }>('/products', {
        params: {
          page,
          limit: 12,
          search: search || undefined,
          category: category !== 'all' ? category : undefined,
          sortBy,
          includeArchived: includeArchived ? 'true' : undefined,
        },
      });
      return res.data;
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      sku: '',
      barcode: '',
      name: '',
      category: '',
      subcategory: '',
      brand: '',
      unitOfMeasure: 'PCS',
      packSize: '1',
      packagingType: 'Box',
      basePrice: '',
      mrp: '',
      gstRate: '18',
      hsnCode: '',
      initialStock: '0',
      reorderThreshold: '10',
    });
    setModalOpen(true);
  };

  const openEdit = (p: CatalogProduct) => {
    setEditing(p);
    setForm({
      sku: p.sku,
      barcode: p.barcode ?? '',
      name: p.name,
      category: p.category,
      subcategory: p.subcategory ?? '',
      brand: p.brand ?? '',
      unitOfMeasure: p.unitOfMeasure,
      packSize: String(p.packSize),
      packagingType: p.packagingType,
      basePrice: String(p.basePrice),
      mrp: p.mrp !== null ? String(p.mrp) : '',
      gstRate: String(p.gstRate),
      hsnCode: p.hsnCode ?? '',
      initialStock: String(p.totalStock),
      reorderThreshold: '10',
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        await api.patch(`/products/${editing.id}`, {
          sku: form.sku,
          barcode: form.barcode || null,
          name: form.name,
          category: form.category,
          subcategory: form.subcategory || null,
          brand: form.brand || null,
          unitOfMeasure: form.unitOfMeasure,
          packSize: Number(form.packSize) || 1,
          packagingType: form.packagingType,
          basePrice: Number(form.basePrice),
          mrp: form.mrp ? Number(form.mrp) : null,
          gstRate: Number(form.gstRate),
          hsnCode: form.hsnCode || null,
        });
      } else {
        await api.post('/products', {
          sku: form.sku,
          barcode: form.barcode || undefined,
          name: form.name,
          category: form.category,
          subcategory: form.subcategory || undefined,
          brand: form.brand || undefined,
          unitOfMeasure: form.unitOfMeasure,
          packSize: Number(form.packSize) || 1,
          packagingType: form.packagingType,
          basePrice: Number(form.basePrice),
          mrp: form.mrp ? Number(form.mrp) : undefined,
          gstRate: Number(form.gstRate),
          hsnCode: form.hsnCode || undefined,
          initialStock: Number(form.initialStock) || 0,
          reorderThreshold: Number(form.reorderThreshold) || 10,
        });
      }
    },
    onSuccess: () => {
      setModalOpen(false);
      setFeedback({
        kind: 'success',
        msg: editing ? 'Product updated successfully.' : 'Product added to catalogue.',
      });
      queryClient.invalidateQueries({ queryKey: ['distributor-products'] });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const dealersQuery = useQuery({
    queryKey: ['distributor-dealers-select'],
    queryFn: async () => {
      const res = await api.get<{ data: Array<{ id: string; business_name: string; dealer_code: string }> }>(
        '/dealers',
        { params: { page: 1, limit: 50 } }
      );
      return res.data.data;
    },
    enabled: Boolean(pricingProduct),
  });

  const dealerPriceMutation = useMutation({
    mutationFn: async () => {
      if (!pricingProduct) return;
      await api.put('/dealer-prices', {
        dealerId: dealerPriceForm.dealerId,
        productId: pricingProduct.id,
        unitPrice: Number(dealerPriceForm.unitPrice),
        minQty: Number(dealerPriceForm.minQty) || 1,
      });
    },
    onSuccess: () => {
      setPricingProduct(null);
      setDealerPriceForm({ dealerId: '', unitPrice: '', minQty: '1' });
      setFeedback({ kind: 'success', msg: 'Dealer-specific contract price saved.' });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const archiveMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/products/${id}/archive`);
    },
    onSuccess: () => {
      setFeedback({ kind: 'success', msg: 'Product archived.' });
      queryClient.invalidateQueries({ queryKey: ['distributor-products'] });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post<{ data: { id: string; status: string } }>('/catalog/imports', {
        fileName: 'bulk-upload.csv',
        csvContent: csvText,
      });
      return res.data.data;
    },
    onSuccess: (job) => {
      setImportModalOpen(false);
      setFeedback({
        kind: 'success',
        msg: `Bulk import job ${job.id.slice(0, 8)} queued (${job.status}). Refresh shortly to view imported SKUs.`,
      });
      window.setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['distributor-products'] });
      }, 1500);
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const handleExport = async () => {
    try {
      const res = await api.get<Blob>('/catalog/export', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'products-export.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ kind: 'error', msg: getErrorMessage(err, 'Export failed.') });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Product Catalogue</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage SKUs, barcodes, categories, packaging, pricing, and bulk CSV import/export
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setImportModalOpen(true)} className="btn-secondary">
            <Upload className="h-4 w-4" /> Bulk Import CSV
          </button>
          <button type="button" onClick={handleExport} className="btn-secondary">
            <Download className="h-4 w-4" /> Export CSV
          </button>
          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="h-4 w-4" /> Add Product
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

      <div className="card space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="Search products"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by SKU, barcode, name, or brand..."
              className="input-field pl-9"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="input-field"
          >
            <option value="all">All Categories</option>
            {(data?.categories ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort products"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="input-field"
          >
            <option value="created_at">Sort: Newest</option>
            <option value="base_price">Sort: Base Price</option>
            <option value="name">Sort: Name</option>
            <option value="sku">Sort: SKU</option>
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => {
              setIncludeArchived(e.target.checked);
              setPage(1);
            }}
          />
          Show archived products
        </label>

        <DataTable
          loading={isLoading}
          error={error ? getErrorMessage(error) : null}
          onRetry={() => refetch()}
          rows={data?.data ?? []}
          pagination={data?.pagination}
          onPageChange={setPage}
          emptyTitle="No products found"
          emptyDescription="Add products individually or upload a bulk CSV file."
          columns={[
            {
              key: 'product',
              header: 'SKU / Product',
              render: (p) => (
                <div>
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <p className="text-xs text-slate-500">
                    {p.sku} {p.barcode ? `· BC:${p.barcode}` : ''} {p.brand ? `· ${p.brand}` : ''}
                  </p>
                </div>
              ),
            },
            {
              key: 'cat',
              header: 'Category',
              render: (p) => (
                <div>
                  <p className="text-slate-800">{p.category}</p>
                  {p.subcategory && <p className="text-xs text-slate-500">{p.subcategory}</p>}
                </div>
              ),
            },
            {
              key: 'pack',
              header: 'Unit / Pack',
              render: (p) => `${p.packSize} ${p.unitOfMeasure} (${p.packagingType})`,
            },
            {
              key: 'price',
              header: 'Base Price',
              align: 'right',
              render: (p) => (
                <div>
                  <p className="font-semibold text-slate-900">{formatCurrency(p.basePrice)}</p>
                  <p className="text-xs text-slate-500">GST {p.gstRate}%</p>
                </div>
              ),
            },
            {
              key: 'stock',
              header: 'Avail / Reserved',
              align: 'right',
              render: (p) => `${formatNumber(p.availableStock)} / ${formatNumber(p.reservedStock)}`,
            },
            {
              key: 'status',
              header: 'Status',
              render: (p) => <StatusBadge status={p.isActive ? 'ACTIVE' : 'ARCHIVED'} />,
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              render: (p) => (
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewing(p)}
                    className="btn-secondary px-2 py-1 text-xs"
                    aria-label={`View ${p.name}`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPricingProduct(p);
                      setDealerPriceForm({ dealerId: '', unitPrice: String(p.basePrice), minQty: '1' });
                    }}
                    className="btn-secondary px-2 py-1 text-xs"
                    aria-label={`Set dealer pricing for ${p.name}`}
                  >
                    <Tag className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="btn-secondary px-2 py-1 text-xs"
                    aria-label={`Edit ${p.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {p.isActive && (
                    <button
                      type="button"
                      onClick={() => archiveMutation.mutate(p.id)}
                      className="btn-secondary px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                      aria-label={`Archive ${p.name}`}
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* Add/Edit Product Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit Product' : 'Add New Product'}
        onClose={() => setModalOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">SKU *</label>
              <input
                required
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Barcode</label>
              <input
                value={form.barcode}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Product Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category *</label>
              <input
                required
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Subcategory</label>
              <input
                value={form.subcategory}
                onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Brand</label>
              <input
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Base Price (INR) *</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.basePrice}
                onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
                className="input-field"
              />
            </div>
            {!editing && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Initial Stock</label>
                  <input
                    type="number"
                    min="0"
                    value={form.initialStock}
                    onChange={(e) => setForm({ ...form, initialStock: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Reorder Threshold</label>
                  <input
                    type="number"
                    min="0"
                    value={form.reorderThreshold}
                    onChange={(e) => setForm({ ...form, reorderThreshold: e.target.value })}
                    className="input-field"
                  />
                </div>
              </>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saveMutation.isPending} className="btn-primary">
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Product Detail View Modal */}
      <Modal
        open={Boolean(viewing)}
        title={viewing ? `${viewing.name} (${viewing.sku})` : 'Product Details'}
        onClose={() => setViewing(null)}
      >
        {viewing && (
          <div className="space-y-4 text-sm">
            {viewing.imageUrls && viewing.imageUrls.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {viewing.imageUrls.map((url, idx) => (
                  <img
                    key={idx}
                    src={url}
                    alt={viewing.name}
                    className="h-24 w-24 rounded-lg border border-slate-200 object-cover"
                  />
                ))}
              </div>
            )}
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Barcode</dt>
                <dd className="font-mono font-medium text-slate-900">{viewing.barcode || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Brand</dt>
                <dd className="font-medium text-slate-900">{viewing.brand || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Category / Subcategory</dt>
                <dd className="font-medium text-slate-900">
                  {viewing.category}
                  {viewing.subcategory ? ` / ${viewing.subcategory}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Unit & Packaging</dt>
                <dd className="font-medium text-slate-900">
                  {viewing.packSize} {viewing.unitOfMeasure} ({viewing.packagingType})
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Base Price / MRP</dt>
                <dd className="font-semibold text-slate-900">
                  {formatCurrency(viewing.basePrice)}{' '}
                  {viewing.mrp ? `/ MRP ${formatCurrency(viewing.mrp)}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">HSN / GST</dt>
                <dd className="font-medium text-slate-900">
                  {viewing.hsnCode || '—'} · {viewing.gstRate}%
                </dd>
              </div>
            </dl>
            {viewing.specifications && Object.keys(viewing.specifications).length > 0 && (
              <div>
                <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">
                  Specifications
                </h3>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  {Object.entries(viewing.specifications).map(([k, v]) => (
                    <div key={k} className="flex justify-between py-0.5">
                      <span className="text-slate-600">{k}</span>
                      <span className="font-medium text-slate-900">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Dealer-Specific Pricing Modal */}
      <Modal
        open={Boolean(pricingProduct)}
        title={`Dealer Pricing — ${pricingProduct?.sku ?? ''}`}
        onClose={() => setPricingProduct(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            dealerPriceMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Dealer *</label>
            <select
              required
              value={dealerPriceForm.dealerId}
              onChange={(e) =>
                setDealerPriceForm({ ...dealerPriceForm, dealerId: e.target.value })
              }
              className="input-field"
            >
              <option value="">Select a dealer...</option>
              {(dealersQuery.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.business_name} ({d.dealer_code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Special Unit Price (INR) *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={dealerPriceForm.unitPrice}
                onChange={(e) =>
                  setDealerPriceForm({ ...dealerPriceForm, unitPrice: e.target.value })
                }
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Min Qty Slab</label>
              <input
                type="number"
                min="1"
                required
                value={dealerPriceForm.minQty}
                onChange={(e) =>
                  setDealerPriceForm({ ...dealerPriceForm, minQty: e.target.value })
                }
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPricingProduct(null)}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={dealerPriceMutation.isPending} className="btn-primary">
              {dealerPriceMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save
              Dealer Price
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importModalOpen}
        title="Asynchronous Bulk CSV Import"
        onClose={() => setImportModalOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            importMutation.mutate();
          }}
          className="space-y-3"
        >
          <p className="text-xs text-slate-600">
            Paste CSV rows with header{' '}
            <code className="rounded bg-slate-100 px-1">
              sku,barcode,name,category,subcategory,brand,unit_of_measure,base_price,gst_rate,initial_stock
            </code>
          </p>
          <textarea
            rows={7}
            required
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="input-field font-mono text-xs"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={importMutation.isPending} className="btn-primary">
              {importMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Queue
              Import
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
