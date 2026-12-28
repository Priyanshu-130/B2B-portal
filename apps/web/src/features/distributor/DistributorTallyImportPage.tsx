import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, Loader2, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { DataTable, FeedbackBanner, StatusBadge } from '../../components/ui';

interface InspectResponse {
  upload: { id: string; file_name: string; file_format: string };
  detectedColumns: string[];
  previewRows: Array<Record<string, unknown>>;
  suggestedMapping: Partial<Record<string, string>>;
}

interface TallyUploadRow {
  id: string;
  file_name: string;
  file_format: string;
  status: string;
  total_rows: number;
  processed_rows: number;
  imported_rows: number;
  duplicate_rows: number;
  failed_rows: number;
  created_at: string;
}

export const DistributorTallyImportPage: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspected, setInspected] = useState<InspectResponse | null>(null);
  const [mapping, setMapping] = useState({
    sku: '',
    product_name: '',
    transaction_date: '',
    quantity_sold: '',
    selling_price: '',
    region: '',
    dealer_code: '',
  });
  const [templateName, setTemplateName] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);
  const queryClient = useQueryClient();

  const historyQuery = useQuery({
    queryKey: ['tally-uploads-history'],
    queryFn: async () => {
      const res = await api.get<{ data: TallyUploadRow[] }>('/tally/uploads');
      return res.data.data;
    },
    refetchInterval: 5000,
  });

  const templatesQuery = useQuery({
    queryKey: ['tally-column-mappings'],
    queryFn: async () => {
      const res = await api.get<{
        data: Array<{ id: string; template_name: string; column_map: Record<string, string> }>;
      }>('/tally/mappings');
      return res.data.data;
    },
  });

  const inspectMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error('Select a Tally CSV or Excel (.xlsx) file first.');
      const fd = new FormData();
      fd.append('file', selectedFile);
      const res = await api.post<{ data: InspectResponse }>('/tally/uploads/inspect', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      setInspected(data);
      setMapping({
        sku: data.suggestedMapping.sku ?? '',
        product_name: data.suggestedMapping.product_name ?? '',
        transaction_date: data.suggestedMapping.transaction_date ?? '',
        quantity_sold: data.suggestedMapping.quantity_sold ?? '',
        selling_price: data.suggestedMapping.selling_price ?? '',
        region: data.suggestedMapping.region ?? '',
        dealer_code: data.suggestedMapping.dealer_code ?? '',
      });
      setFeedback({
        kind: 'success',
        msg: `Detected ${data.detectedColumns.length} columns in ${data.upload.file_name}. Confirm column mapping below.`,
      });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const startMutation = useMutation({
    mutationFn: async () => {
      if (!inspected) return;
      const cleanMap: Record<string, string> = {
        product_name: mapping.product_name,
        transaction_date: mapping.transaction_date,
        quantity_sold: mapping.quantity_sold,
        selling_price: mapping.selling_price,
      };
      if (mapping.sku) cleanMap.sku = mapping.sku;
      if (mapping.region) cleanMap.region = mapping.region;
      if (mapping.dealer_code) cleanMap.dealer_code = mapping.dealer_code;

      await api.post(`/tally/uploads/${inspected.upload.id}/start`, {
        columnMapping: cleanMap,
        saveTemplateName: templateName.trim() || undefined,
      });
    },
    onSuccess: () => {
      setInspected(null);
      setSelectedFile(null);
      setTemplateName('');
      setFeedback({
        kind: 'success',
        msg: 'Tally background import queued! Duplicates will be skipped and invalid rows reported.',
      });
      queryClient.invalidateQueries({ queryKey: ['tally-uploads-history'] });
      queryClient.invalidateQueries({ queryKey: ['tally-column-mappings'] });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  const retryMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/tally/uploads/${id}/retry`);
    },
    onSuccess: () => {
      setFeedback({ kind: 'success', msg: 'Import job re-queued for retry.' });
      queryClient.invalidateQueries({ queryKey: ['tally-uploads-history'] });
    },
    onError: (err) => setFeedback({ kind: 'error', msg: getErrorMessage(err) }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Tally Data Import</h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload Tally CSV or Excel (.xlsx) sales exports, map your custom columns, deduplicate, and
          feed your distributor-specific demand forecasting model
        </p>
      </div>

      {feedback && (
        <FeedbackBanner
          kind={feedback.kind}
          message={feedback.msg}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Step 1: Upload & Detect Columns */}
      <section className="card space-y-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">
            1. Upload Tally Export (CSV or Excel .xlsx)
          </h2>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="file"
            accept=".csv,.xlsx"
            aria-label="Choose Tally CSV or Excel file"
            onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            className="input-field flex-1"
          />
          <button
            type="button"
            disabled={!selectedFile || inspectMutation.isPending}
            onClick={() => inspectMutation.mutate()}
            className="btn-primary"
          >
            {inspectMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Inspect Columns
          </button>
        </div>
      </section>

      {/* Step 2: Reusable Column Mapping */}
      {inspected && (
        <section className="card space-y-4">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <h2 className="text-base font-semibold text-slate-900">
              2. Map Tally Columns to Standardized System Fields
            </h2>
            {(templatesQuery.data?.length ?? 0) > 0 && (
              <select
                aria-label="Apply saved mapping template"
                defaultValue=""
                onChange={(e) => {
                  const tpl = templatesQuery.data?.find((t) => t.id === e.target.value);
                  if (tpl) {
                    setMapping({
                      sku: tpl.column_map.sku ?? '',
                      product_name: tpl.column_map.product_name ?? '',
                      transaction_date: tpl.column_map.transaction_date ?? '',
                      quantity_sold: tpl.column_map.quantity_sold ?? '',
                      selling_price: tpl.column_map.selling_price ?? '',
                      region: tpl.column_map.region ?? '',
                      dealer_code: tpl.column_map.dealer_code ?? '',
                    });
                  }
                }}
                className="input-field w-full sm:w-56 text-xs"
              >
                <option value="">Apply saved template...</option>
                {templatesQuery.data!.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.template_name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ['product_name', 'Product Name *', true],
                ['transaction_date', 'Transaction Date *', true],
                ['quantity_sold', 'Quantity Sold *', true],
                ['selling_price', 'Selling Price *', true],
                ['sku', 'Product ID / SKU', false],
                ['region', 'Region', false],
                ['dealer_code', 'Dealer ID / Party', false],
              ] as const
            ).map(([field, label, required]) => (
              <div key={field}>
                <label className="mb-1 block text-xs font-medium text-slate-700">{label}</label>
                <select
                  required={required}
                  value={mapping[field]}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [field]: e.target.value }))}
                  className="input-field text-xs"
                >
                  <option value="">-- Select column --</option>
                  {inspected.detectedColumns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Save Mapping Template (optional)
              </label>
              <input
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="e.g. TallyPrime Sales Register"
                className="input-field text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setInspected(null)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              disabled={
                startMutation.isPending ||
                !mapping.product_name ||
                !mapping.transaction_date ||
                !mapping.quantity_sold ||
                !mapping.selling_price
              }
              onClick={() => startMutation.mutate()}
              className="btn-primary"
            >
              {startMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Start
              Background Import
            </button>
          </div>
        </section>
      )}

      {/* Step 3: Import History & Progress */}
      <section className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Import History & Progress</h2>
          <button
            type="button"
            onClick={() => historyQuery.refetch()}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        <DataTable
          loading={historyQuery.isLoading}
          error={historyQuery.error ? getErrorMessage(historyQuery.error) : null}
          onRetry={() => historyQuery.refetch()}
          rows={historyQuery.data ?? []}
          emptyTitle="No Tally imports yet"
          emptyDescription="Upload a Tally CSV or Excel file above to import historical sales."
          columns={[
            {
              key: 'file',
              header: 'File',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.file_name}</p>
                  <p className="text-xs text-slate-500">
                    {r.file_format} · {formatDate(r.created_at)}
                  </p>
                </div>
              ),
            },
            {
              key: 'progress',
              header: 'Imported / Dupes / Failed',
              render: (r) =>
                `${formatNumber(r.imported_rows)} imported · ${formatNumber(r.duplicate_rows)} dupes · ${formatNumber(r.failed_rows)} errors`,
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) => <StatusBadge status={r.status} />,
            },
            {
              key: 'retry',
              header: 'Action',
              align: 'right',
              render: (r) =>
                ['FAILED', 'COMPLETED_WITH_ERRORS'].includes(r.status) ? (
                  <button
                    type="button"
                    onClick={() => retryMutation.mutate(r.id)}
                    className="btn-secondary px-2.5 py-1 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Retry
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                ),
            },
          ]}
        />
      </section>
    </div>
  );
};
